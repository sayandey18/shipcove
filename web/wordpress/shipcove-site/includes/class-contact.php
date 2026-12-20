<?php
/**
 * Contact Form 7 behind the Next.js site.
 *
 * Messages reach CF7 from the website's server, so CF7 would see a Vercel IP
 * for every message. When a request carries the shared forward secret, the
 * visitor's address from X-Shipcove-Visitor-IP is used instead; without the
 * secret that header is ignored, so nobody can fake an address.
 *
 * The Privacy page's [shipcove_storage_cards] marker is deliberately not a
 * registered shortcode: it must reach the website as text, where the three
 * storage cards are drawn in its place.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Contact {

	public static function init(): void {
		add_filter( 'wpcf7_remote_ip_addr', array( __CLASS__, 'visitor_ip' ) );
		// The website validates on its side too; keep CF7's own front-end scripts off WordPress.
		add_filter( 'wpcf7_load_js', '__return_false' );
		add_filter( 'wpcf7_load_css', '__return_false' );
		add_action( 'phpmailer_init', array( __CLASS__, 'local_smtp' ) );
		add_filter( 'wp_mail_from', array( __CLASS__, 'local_from' ) );
	}

	/** Local Docker only: "wordpress@localhost" isn't a valid address, so mail would fail. */
	public static function local_from( $from ) {
		if ( 'local' === wp_get_environment_type() && ! is_email( $from ) ) {
			return 'wordpress@shipcove.test';
		}
		return $from;
	}

	/** Local Docker only: send mail to the Mailpit catcher instead of the internet. */
	public static function local_smtp( $mailer ): void {
		if ( 'local' !== wp_get_environment_type() || ! defined( 'SHIPCOVE_SITE_LOCAL_SMTP' ) ) {
			return;
		}
		[ $host, $port ] = array_pad( explode( ':', (string) SHIPCOVE_SITE_LOCAL_SMTP ), 2, '25' );
		$mailer->isSMTP();
		$mailer->Host     = $host; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase
		$mailer->Port     = (int) $port; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase
		$mailer->SMTPAuth = false; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase
	}

	public static function visitor_ip( $ip ) {
		$secret = Shipcove_Site_Config::forward_secret();
		$given  = isset( $_SERVER['HTTP_X_SHIPCOVE_FORWARD_SECRET'] ) ? (string) wp_unslash( $_SERVER['HTTP_X_SHIPCOVE_FORWARD_SECRET'] ) : ''; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput.InputNotSanitized -- compared, never stored or shown.
		$header = isset( $_SERVER['HTTP_X_SHIPCOVE_VISITOR_IP'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_X_SHIPCOVE_VISITOR_IP'] ) ) : '';
		if ( '' === $secret || '' === $given || '' === $header || ! hash_equals( $secret, $given ) ) {
			return $ip;
		}
		$visitor = filter_var( $header, FILTER_VALIDATE_IP );
		return false === $visitor ? $ip : $visitor;
	}

	/** The CF7 form template: field names and rules match web/src/lib/contact-shared.ts. */
	public static function form_template( array $topics ): string {
		$options = implode( ' ', array_map( static fn( $t ) => '"' . str_replace( '"', '', $t ) . '"', $topics ) );
		return "<label> Your name\n    [text* your-name maxlength:100 autocomplete:name] </label>\n\n"
			. "<label> Email\n    [email* your-email maxlength:254 autocomplete:email] </label>\n\n"
			. "<label> Topic\n    [select* your-topic $options] </label>\n\n"
			. "<label> Message\n    [textarea* your-message minlength:10 maxlength:5000] </label>\n\n"
			. '[submit "Send message"]';
	}
}
