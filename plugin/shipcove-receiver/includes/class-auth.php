<?php
/**
 * HMAC request authentication, replay protection and rate limiting.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Nonces and rate-limit counters live in the plugin's own tables (see
// Shipcove_DB::install()), which WordPress has no API for. They must never be
// cached: a cached nonce or counter would let a replayed request through.
// Table names come from Shipcove_DB::table(); every value goes through prepare().
// phpcs:disable WordPress.DB.DirectDatabaseQuery

/**
 * Checks signed API requests, blocks replays and limits failed attempts.
 */
class Shipcove_Auth {

	const SKEW           = 300;
	const FAIL_WINDOW    = 300;
	const FAIL_LIMIT     = 30;
	const FAIL_BLOCK     = 900;
	const KEY_WINDOW     = 60;
	const KEY_LIMIT      = 1200;
	const EMPTY_BODY_SHA = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

	/**
	 * Key id of the request that passed authentication.
	 *
	 * @var string|null
	 */
	public static $key_id = null;

	/**
	 * The text that a request signature covers.
	 *
	 * @param string $method    HTTP method.
	 * @param string $path      Request path.
	 * @param string $timestamp Unix time sent with the request.
	 * @param string $nonce     Nonce sent with the request.
	 * @param string $body      Request body.
	 * @return string
	 */
	public static function string_to_sign( $method, $path, $timestamp, $nonce, $body ) {
		return strtoupper( $method ) . "\n" . $path . "\n" . $timestamp . "\n" . $nonce . "\n" . hash( 'sha256', (string) $body );
	}

	/**
	 * The HMAC-SHA256 signature of a request, in hex.
	 *
	 * @param string $secret    The key's secret.
	 * @param string $method    HTTP method.
	 * @param string $path      Request path.
	 * @param string $timestamp Unix time sent with the request.
	 * @param string $nonce     Nonce sent with the request.
	 * @param string $body      Request body.
	 * @return string
	 */
	public static function sign( $secret, $method, $path, $timestamp, $nonce, $body ) {
		return hash_hmac( 'sha256', self::string_to_sign( $method, $path, $timestamp, $nonce, $body ), $secret );
	}

	/**
	 * Whether the request came over HTTPS, directly or through a proxy that says
	 * so.
	 *
	 * @return bool
	 */
	public static function is_https() {
		if ( Shipcove_Util::config( 'ALLOW_INSECURE' ) ) {
			return true;
		}
		if ( is_ssl() ) {
			return true;
		}
		if ( Shipcove_Util::config( 'TRUST_FORWARDED_PROTO' )
			&& isset( $_SERVER['HTTP_X_FORWARDED_PROTO'] ) && 'https' === strtolower( trim( sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_FORWARDED_PROTO'] ) ) ) ) ) {
			return true;
		}
		return false;
	}

	/**
	 * The address the request came from.
	 *
	 * @return string
	 */
	public static function client_ip() {
		if ( ! isset( $_SERVER['REMOTE_ADDR'] ) ) {
			return '';
		}
		$ip = sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) );
		return substr( preg_replace( '/[^0-9a-fA-F:.]/', '', $ip ), 0, 45 );
	}

	/**
	 * An authentication error for the REST API.
	 *
	 * @param string $code    Error code.
	 * @param string $message Error message.
	 * @param int    $status  HTTP status.
	 * @param array  $data    More error data.
	 * @return WP_Error
	 */
	private static function err( $code, $message, $status, $data = array() ) {
		return new WP_Error( $code, $message, array_merge( array( 'status' => $status ), $data ) );
	}

	/**
	 * The permission_callback for every route.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return true|WP_Error
	 */
	public static function check( $request ) {
		// WordPress calls the permission callback again for every handler of the
		// matched route when it builds the Allow header (rest_send_allow_header).
		// Checking again would see our own nonce as a replay, so answer the
		// repeat calls for the same request object from the first result.
		if ( null !== self::$checked_request && self::$checked_request === $request ) {
			return self::$checked_result;
		}
		$result                = self::verify( $request );
		self::$checked_request = $request;
		self::$checked_result  = $result;
		return $result;
	}

	/**
	 * The last request that check() looked at.
	 *
	 * @var WP_REST_Request|null
	 */
	private static $checked_request = null;

	/**
	 * What check() answered for that request.
	 *
	 * @var true|WP_Error
	 */
	private static $checked_result = null;

	/**
	 * Checks the HTTPS connection, signature, time, nonce and rate limits of a request.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return true|WP_Error
	 */
	private static function verify( $request ) {
		self::$key_id = null;
		if ( ! self::is_https() ) {
			return self::err( 'shipcove_https_required', 'Shipcove only accepts HTTPS requests.', 403 );
		}
		$ip      = self::client_ip();
		$ip_hash = hash( 'sha256', 'fail|' . $ip );
		$blocked = self::blocked_until( $ip_hash );
		if ( $blocked > time() ) {
			return self::rate_error( $blocked - time() );
		}

		list( $key_id, $ts, $nonce, $sig ) = self::auth_headers( $request );
		$sig                               = strtolower( $sig );

		if ( '' === $key_id || '' === $ts || '' === $nonce || '' === $sig ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_unauthorized', 'Missing Shipcove authentication headers.', 401 );
		}
		if ( ! preg_match( '/^\d{1,12}$/', $ts ) ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_bad_timestamp', 'Invalid timestamp.', 401 );
		}
		if ( abs( time() - (int) $ts ) > self::SKEW ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_clock_skew', 'Request timestamp is too far from server time. Check the computer clock.', 401, array( 'serverTime' => time() ) );
		}
		if ( ! preg_match( '/^[A-Za-z0-9_-]{16,64}$/', $nonce ) ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_bad_nonce', 'Invalid nonce.', 401 );
		}
		if ( ! preg_match( '/^[0-9a-f]{64}$/', $sig ) ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_bad_signature', 'Invalid signature.', 401 );
		}
		$secret = Shipcove_Keys::secret( $key_id );
		if ( null === $secret ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_bad_key', 'Unknown or revoked access key.', 401 );
		}
		$expected = self::sign( $secret, $request->get_method(), $request->get_route(), $ts, $nonce, $request->get_body() );
		if ( ! hash_equals( $expected, $sig ) ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_bad_signature', 'Signature does not match.', 401 );
		}
		if ( ! self::remember_nonce( $key_id, $nonce ) ) {
			self::fail( $ip_hash );
			return self::err( 'shipcove_replay', 'This request was already used (nonce replay).', 401 );
		}
		$until = self::hit( hash( 'sha256', 'key|' . $key_id ), self::KEY_WINDOW, self::KEY_LIMIT, self::KEY_WINDOW );
		if ( $until > time() ) {
			return self::rate_error( $until - time() );
		}
		self::$key_id = $key_id;
		Shipcove_Keys::touch( $key_id, $ip );
		return true;
	}

	/**
	 * The four authentication headers: X-Shipcove-*, or else X-WPShip-*, the
	 * names WPShip apps up to 0.5.0 send. All four come from the same family.
	 * The signature covers the route as requested, so an old app that signs
	 * /wpship/v1/... verifies against that same path.
	 *
	 * @param WP_REST_Request $request Request.
	 * @return string[] array( key id, timestamp, nonce, signature )
	 */
	public static function auth_headers( $request ) {
		foreach ( array( 'shipcove', 'wpship' ) as $family ) {
			$values = array();
			foreach ( array( 'key', 'timestamp', 'nonce', 'signature' ) as $part ) {
				$values[] = (string) $request->get_header( 'x_' . $family . '_' . $part );
			}
			if ( '' !== implode( '', $values ) ) {
				return $values;
			}
		}
		return array( '', '', '', '' );
	}

	/**
	 * A 429 error that also sends a Retry-After header.
	 *
	 * @param int $retry Seconds until the client may try again.
	 * @return WP_Error
	 */
	private static function rate_error( $retry ) {
		$retry = max( 1, (int) $retry );
		add_filter(
			'rest_post_dispatch',
			function ( $response ) use ( $retry ) {
				if ( $response instanceof WP_REST_Response ) {
					$response->header( 'Retry-After', (string) $retry );
				}
				return $response;
			}
		);
		return self::err( 'shipcove_rate_limited', 'Too many requests. Try again later.', 429, array( 'retryAfter' => $retry ) );
	}

	/**
	 * Stores a nonce until it expires.
	 *
	 * @param string $key_id The key id.
	 * @param string $nonce  The nonce.
	 * @return bool False when the nonce was already used.
	 */
	private static function remember_nonce( $key_id, $nonce ) {
		global $wpdb;
		$table = esc_sql( Shipcove_DB::table( 'nonces' ) );
		if ( 1 === wp_rand( 1, 50 ) ) {
			$wpdb->query( $wpdb->prepare( "DELETE FROM {$table} WHERE expires_at < %d", time() ) ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		}
		$res = $wpdb->query(
			$wpdb->prepare( "INSERT IGNORE INTO {$table} (nonce_hash, expires_at) VALUES (%s, %d)", hash( 'sha256', $key_id . '|' . $nonce ), time() + 2 * self::SKEW + 60 ) // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		);
		return 1 === (int) $res;
	}

	/**
	 * Until when a rate limit bucket is blocked (Unix time), or 0.
	 *
	 * @param string $bucket The bucket.
	 * @return int
	 */
	private static function blocked_until( $bucket ) {
		global $wpdb;
		return (int) $wpdb->get_var( $wpdb->prepare( 'SELECT blocked_until FROM ' . esc_sql( Shipcove_DB::table( 'hits' ) ) . ' WHERE bucket = %s', $bucket ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	}

	/**
	 * Counts a failed attempt for a bucket.
	 *
	 * @param string $bucket The bucket.
	 */
	private static function fail( $bucket ) {
		self::hit( $bucket, self::FAIL_WINDOW, self::FAIL_LIMIT, self::FAIL_BLOCK );
	}

	/**
	 * Count a hit in a fixed window. Returns the blocked-until timestamp (0 when not blocked).
	 *
	 * @param string $bucket The bucket.
	 * @param int    $window Window length in seconds.
	 * @param int    $limit  Hits allowed in a window.
	 * @param int    $block  Seconds to block for once the limit is passed.
	 */
	private static function hit( $bucket, $window, $limit, $block ) {
		global $wpdb;
		$table = esc_sql( Shipcove_DB::table( 'hits' ) );
		$now   = time();
		$wpdb->query(
			$wpdb->prepare(
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared -- The plugin's own table name.
				"INSERT INTO {$table} (bucket, window_start, hits, blocked_until) VALUES (%s, %d, 1, 0)
				ON DUPLICATE KEY UPDATE
				hits = IF(window_start < %d, 1, hits + 1),
				window_start = IF(window_start < %d, %d, window_start)",
				$bucket,
				$now,
				$now - $window,
				$now - $window,
				$now
			)
		);
		$row = $wpdb->get_row( $wpdb->prepare( "SELECT hits, blocked_until FROM {$table} WHERE bucket = %s", $bucket ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		if ( $row && (int) $row['hits'] > $limit ) {
			$until = max( (int) $row['blocked_until'], $now + $block );
			$wpdb->update( $table, array( 'blocked_until' => $until ), array( 'bucket' => $bucket ) );
			return $until;
		}
		return $row ? (int) $row['blocked_until'] : 0;
	}
}
