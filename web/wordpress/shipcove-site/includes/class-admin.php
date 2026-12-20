<?php
/**
 * Settings → Shipcove Site: shows whether the connection to the website is
 * set up (never the secrets themselves), the recent change notifications,
 * and a button to send a test notification.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_Admin {

	public static function init(): void {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_post_shipcove_site_test', array( __CLASS__, 'send_test' ) );
	}

	public static function menu(): void {
		add_options_page( 'Shipcove Site', 'Shipcove Site', 'manage_options', 'shipcove-site', array( __CLASS__, 'render' ) );
	}

	public static function send_test(): void {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( 'Not allowed.', 403 );
		}
		check_admin_referer( 'shipcove_site_test' );
		Shipcove_Site_Revalidate::queue( array( 'type' => 'settings' ) );
		Shipcove_Site_Revalidate::flush();
		Shipcove_Site_Revalidate::deliver();
		wp_safe_redirect( admin_url( 'options-general.php?page=shipcove-site' ) );
		exit;
	}

	private static function yes_no( bool $ok, string $missing ): string {
		return $ok ? '<span style="color:#067647">Set</span>' : '<span style="color:#b42318">Not set</span> — ' . esc_html( $missing );
	}

	public static function render(): void {
		$log = get_option( Shipcove_Site_Revalidate::LOG, array() );
		echo '<div class="wrap"><h1>Shipcove Site</h1>';
		echo '<p>This WordPress is the content store for the Shipcove website. Visitors to WordPress pages are sent to the website.</p>';
		echo '<table class="widefat striped" style="max-width:820px"><tbody>';
		echo '<tr><th>Website address</th><td>' . ( Shipcove_Site_Config::frontend_url() ? esc_html( Shipcove_Site_Config::frontend_url() ) : self::yes_no( false, 'define SHIPCOVE_SITE_FRONTEND_URL in wp-config.php' ) ) . '</td></tr>';
		echo '<tr><th>Change notifications go to</th><td>' . esc_html( Shipcove_Site_Config::webhook_url() ) . '</td></tr>';
		echo '<tr><th>Notification secret</th><td>' . self::yes_no( '' !== Shipcove_Site_Config::revalidate_secret(), 'define SHIPCOVE_SITE_REVALIDATE_SECRET' ) . '</td></tr>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built from fixed markup and esc_html.
		echo '<tr><th>Preview secret</th><td>' . self::yes_no( '' !== Shipcove_Site_Config::preview_secret(), 'define SHIPCOVE_SITE_PREVIEW_SECRET' ) . '</td></tr>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		echo '<tr><th>Contact form forward secret</th><td>' . self::yes_no( '' !== Shipcove_Site_Config::forward_secret(), 'define SHIPCOVE_SITE_FORWARD_SECRET' ) . '</td></tr>'; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		echo '</tbody></table>';
		echo '<form method="post" action="' . esc_url( admin_url( 'admin-post.php' ) ) . '" style="margin:16px 0">';
		wp_nonce_field( 'shipcove_site_test' );
		echo '<input type="hidden" name="action" value="shipcove_site_test"><button class="button">Send a test notification</button></form>';
		echo '<h2>Recent notifications</h2>';
		if ( ! is_array( $log ) || ! $log ) {
			echo '<p>None yet. Saving a page, card, question, person, menu or the site settings sends one.</p></div>';
			return;
		}
		echo '<table class="widefat striped" style="max-width:1100px"><thead><tr><th>When</th><th>What changed</th><th>Result</th></tr></thead><tbody>';
		foreach ( $log as $row ) {
			$what = array();
			foreach ( (array) ( $row['events'] ?? array() ) as $event ) {
				$what[] = trim( ( $event['type'] ?? '' ) . ' ' . ( $event['slug'] ?? '' ) . ' ' . implode( ', ', (array) ( $event['placements'] ?? array() ) ) );
			}
			$result = ! empty( $row['ok'] ) ? 'Delivered (' . (int) $row['status'] . ')' : 'Failed, try ' . (int) ( $row['attempt'] ?? 1 ) . ': ' . ( ! empty( $row['status'] ) ? (int) $row['status'] . ' ' : '' ) . ( $row['message'] ?? '' );
			echo '<tr><td>' . esc_html( wp_date( 'Y-m-d H:i:s', (int) ( $row['time'] ?? 0 ) ) ) . '</td><td>' . esc_html( implode( '; ', $what ) ) . '</td><td>' . esc_html( $result ) . '</td></tr>';
		}
		echo '</tbody></table></div>';
	}
}
