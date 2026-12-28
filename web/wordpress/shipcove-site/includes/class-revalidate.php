<?php
/**
 * Change notifications for the Next.js site, after next-wp's next-revalidate
 * plugin, with two fixes: changes are queued and sent together in the
 * background (no "cooldown" that drops edits, and Save never waits for the
 * website), and every message is signed (HMAC-SHA256 with a timestamp).
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Revalidate {

	const QUEUE      = 'shipcove_site_queue';
	const LOG        = 'shipcove_site_log';
	const HOOK       = 'shipcove_site_deliver';
	const MAX_LOG    = 50;
	const MAX_TRIES  = 4;

	/** Events collected during this request, sent once at the end. */
	private static array $pending = array();

	public static function init(): void {
		add_action( 'save_post', array( __CLASS__, 'on_post' ), 20, 2 );
		add_action( 'before_delete_post', array( __CLASS__, 'on_delete' ), 10, 2 );
		add_action( 'transition_post_status', array( __CLASS__, 'on_status' ), 10, 3 );
		add_action( 'wp_update_nav_menu', array( __CLASS__, 'on_menu' ) );
		add_action( 'acf/save_post', array( __CLASS__, 'on_acf_save' ), 20 );
		add_action( 'shutdown', array( __CLASS__, 'flush' ) );
		add_action( self::HOOK, array( __CLASS__, 'deliver' ) );
	}

	public static function on_post( int $post_id, WP_Post $post ): void {
		if ( wp_is_post_revision( $post_id ) || wp_is_post_autosave( $post_id ) || 'auto-draft' === $post->post_status ) {
			return;
		}
		self::queue_post( $post );
	}

	public static function on_status( string $new_status, string $old_status, WP_Post $post ): void {
		if ( $new_status !== $old_status && ( 'publish' === $new_status || 'publish' === $old_status ) ) {
			self::queue_post( $post );
		}
	}

	public static function on_delete( int $post_id, $post = null ): void {
		$post = $post instanceof WP_Post ? $post : get_post( $post_id );
		if ( $post ) {
			self::queue_post( $post );
		}
	}

	/** Queues the change notification for a post, if its type is one the site shows. */
	private static function queue_post( WP_Post $post ): void {
		$event = self::event_for( $post );
		if ( $event ) {
			self::queue( $event );
		}
	}

	public static function on_menu(): void {
		self::queue( array( 'type' => 'menus' ) );
	}

	/** SCF saves field values after save_post; options pages only come through here. */
	public static function on_acf_save( $post_id ): void {
		if ( 'options' === $post_id || 'option' === $post_id || ( is_string( $post_id ) && str_starts_with( $post_id, 'options' ) ) ) {
			self::queue( array( 'type' => 'settings' ) );
		} elseif ( is_numeric( $post_id ) ) {
			$post = get_post( (int) $post_id );
			$event = $post ? self::event_for( $post ) : null;
			if ( $event ) {
				self::queue( $event );
			}
		}
	}

	/** The change message for a post, or null when the website doesn't show it. */
	public static function event_for( WP_Post $post ): ?array {
		switch ( $post->post_type ) {
			case 'page':
				return null !== Shipcove_Site_Config::path_for_slug( $post->post_name ) ? array( 'type' => 'page', 'slug' => $post->post_name ) : null;
			case 'sc_faq':
				return array( 'type' => 'faq' );
			case 'sc_person':
				return array( 'type' => 'person' );
		}
		return null;
	}

	public static function queue( array $event ): void {
		self::$pending[ md5( (string) wp_json_encode( $event ) ) ] = $event;
	}

	/** At the end of the request: add this request's events to the stored queue and schedule one delivery. */
	public static function flush(): void {
		if ( ! self::$pending || '' === Shipcove_Site_Config::webhook_url() || '' === Shipcove_Site_Config::revalidate_secret() ) {
			return;
		}
		$queue = get_option( self::QUEUE, array() );
		$queue = is_array( $queue ) ? $queue : array();
		foreach ( self::$pending as $key => $event ) {
			$queue[ $key ] = $event;
		}
		self::$pending = array();
		update_option( self::QUEUE, $queue, false );

		// Send now if the editor's response can be finished first (PHP-FPM, LiteSpeed),
		// or on a local install. Otherwise WP-Cron sends it on the next request.
		if ( function_exists( 'fastcgi_finish_request' ) && ! ( defined( 'WP_CLI' ) && WP_CLI ) ) {
			fastcgi_finish_request();
			self::deliver();
		} elseif ( function_exists( 'litespeed_finish_request' ) ) {
			litespeed_finish_request();
			self::deliver();
		} elseif ( 'local' === wp_get_environment_type() ) {
			self::deliver();
		} elseif ( ! wp_next_scheduled( self::HOOK, array( 1 ) ) ) {
			wp_schedule_single_event( time(), self::HOOK, array( 1 ) );
		}
	}

	/**
	 * Saves this request's queued events and delivers them immediately, without
	 * ending the HTTP response. The admin "Send a test notification" button uses
	 * this so the redirect that follows still reaches the browser on PHP-FPM and
	 * LiteSpeed hosts, where flush() ends the response first. $pending is always
	 * cleared so the shutdown flush() cannot send the same events again.
	 */
	public static function deliver_now(): void {
		if ( ! self::$pending ) {
			return;
		}
		$queue = get_option( self::QUEUE, array() );
		$queue = is_array( $queue ) ? $queue : array();
		foreach ( self::$pending as $key => $event ) {
			$queue[ $key ] = $event;
		}
		self::$pending = array();
		update_option( self::QUEUE, $queue, false );
		self::deliver();
	}

	/** Sends everything queued so far in one signed message. Retries with growing waits. */
	public static function deliver( int $attempt = 1 ): void {
		$queue = get_option( self::QUEUE, array() );
		if ( ! is_array( $queue ) || ! $queue ) {
			return;
		}
		delete_option( self::QUEUE );
		$events = array_values( $queue );
		$result = self::send( array( 'type' => 'batch', 'events' => $events ) );
		self::log( $events, $result, $attempt );
		if ( ! $result['ok'] ) {
			// Put the events back so later changes join them, and try again.
			$again = get_option( self::QUEUE, array() );
			update_option( self::QUEUE, array_merge( is_array( $again ) ? $again : array(), $queue ), false );
			if ( $attempt < self::MAX_TRIES && ! wp_next_scheduled( self::HOOK, array( $attempt + 1 ) ) ) {
				wp_schedule_single_event( time() + 30 * ( 2 ** ( $attempt - 1 ) ), self::HOOK, array( $attempt + 1 ) );
			}
		}
	}

	/** @return array{ok: bool, status: int, message: string} */
	public static function send( array $payload ): array {
		$url    = Shipcove_Site_Config::webhook_url();
		$secret = Shipcove_Site_Config::revalidate_secret();
		if ( '' === $url || '' === $secret ) {
			return array( 'ok' => false, 'status' => 0, 'message' => 'Not set up: SHIPCOVE_SITE_FRONTEND_URL and SHIPCOVE_SITE_REVALIDATE_SECRET are needed in wp-config.php.' );
		}
		$body      = (string) wp_json_encode( $payload );
		$timestamp = (string) time();
		$response  = wp_remote_post(
			$url,
			array(
				'timeout'     => 10,
				'redirection' => 0,
				'headers'     => array(
					'Content-Type'         => 'application/json',
					'X-Shipcove-Timestamp' => $timestamp,
					'X-Shipcove-Signature' => Shipcove_Site_Config::sign( $secret, $timestamp, $body ),
				),
				'body'        => $body,
			)
		);
		if ( is_wp_error( $response ) ) {
			return array( 'ok' => false, 'status' => 0, 'message' => $response->get_error_message() );
		}
		$status = (int) wp_remote_retrieve_response_code( $response );
		return array(
			'ok'      => $status >= 200 && $status < 300,
			'status'  => $status,
			'message' => substr( wp_strip_all_tags( (string) wp_remote_retrieve_body( $response ) ), 0, 200 ),
		);
	}

	private static function log( array $events, array $result, int $attempt ): void {
		$log = get_option( self::LOG, array() );
		$log = is_array( $log ) ? $log : array();
		array_unshift(
			$log,
			array(
				'time'    => time(),
				'events'  => $events,
				'ok'      => $result['ok'],
				'status'  => $result['status'],
				'message' => $result['message'],
				'attempt' => $attempt,
			)
		);
		update_option( self::LOG, array_slice( $log, 0, self::MAX_LOG ), false );
	}
}
