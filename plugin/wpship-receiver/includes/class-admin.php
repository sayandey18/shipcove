<?php
/**
 * Settings → WPShip: access keys, server checks and deployment history.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WPShip_Admin {

	const SLUG = 'wpship-receiver';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_notices', array( __CLASS__, 'maintenance_notice' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( WPSHIP_RECEIVER_FILE ), array( __CLASS__, 'links' ) );
	}

	/**
	 * On every wp-admin screen while maintenance mode is on: administrators can
	 * still use the site, so tell them visitors can't, and where to turn it off.
	 */
	public static function maintenance_notice() {
		if ( ! current_user_can( 'manage_options' ) || ! WPShip_Maintenance::is_on() ) {
			return;
		}
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		if ( $screen && 'settings_page_' . self::SLUG === $screen->id ) {
			return; // The settings page shows its own message and button.
		}
		echo '<div class="notice notice-warning"><p><strong>' . esc_html__( 'WPShip maintenance mode is on.', 'wpship-receiver' ) . '</strong> '
			. esc_html__( 'Visitors see the maintenance page. As an administrator you can still use the site.', 'wpship-receiver' ) . ' '
			. '<a href="' . esc_url( admin_url( 'options-general.php?page=' . self::SLUG ) ) . '">' . esc_html__( 'Turn it off under Settings › WPShip', 'wpship-receiver' ) . '</a></p></div>';
	}

	public static function links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( admin_url( 'options-general.php?page=' . self::SLUG ) ) . '">' . esc_html__( 'Settings', 'wpship-receiver' ) . '</a>' );
		return $links;
	}

	public static function menu() {
		add_options_page( 'WPShip', 'WPShip', 'manage_options', self::SLUG, array( __CLASS__, 'page' ) );
	}

	private static function checks() {
		$out   = array();
		$https = 0 === strpos( home_url(), 'https://' );
		$out[] = array( $https, $https ? 'The site address uses HTTPS.' : 'The site address is not HTTPS. WPShip refuses API calls without HTTPS (unless WPSHIP_ALLOW_INSECURE is defined for testing).' );
		$out[] = array( class_exists( 'ZipArchive' ), class_exists( 'ZipArchive' ) ? 'PHP zip extension is available.' : 'PHP zip extension (ZipArchive) is missing. Ask your host to enable it.' );
		$out[] = array( ! is_multisite(), is_multisite() ? 'Multisite is not supported.' : 'Single site.' );
		try {
			$dir   = WPShip_Storage::data_dir();
			$out[] = array( true, 'Data folder: ' . $dir );
		} catch ( Throwable $e ) {
			$out[] = array( false, $e->getMessage() );
		}
		$out[] = array( is_writable( WP_CONTENT_DIR ), is_writable( WP_CONTENT_DIR ) ? 'wp-content is writable.' : 'wp-content is not writable by PHP.' );
		$guard = is_file( WPMU_PLUGIN_DIR . '/' . WPShip_Maintenance::GUARD );
		$out[] = array( $guard, $guard ? 'Maintenance guard (must-use plugin) is installed.' : 'The maintenance guard could not be installed in wp-content/mu-plugins; maintenance mode will be less reliable.' );
		$free  = WPShip_Storage::disk_free();
		$out[] = array( true, 'Free disk space: ' . ( null === $free ? 'unknown' : WPShip_Util::human_bytes( $free ) ) );
		$l     = WPShip_REST::limits();
		$out[] = array( true, 'Upload chunk size ' . WPShip_Util::human_bytes( $l['chunkSize'] ) . ', step time ' . $l['stepSeconds'] . ' s, post_max_size ' . $l['php']['post_max_size'] . ', memory_limit ' . $l['php']['memory_limit'] . '.' );
		return $out;
	}

	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Not allowed.', 'wpship-receiver' ) );
		}
		$new_key = null;
		$notice  = '';
		if ( isset( $_POST['wpship_action'] ) ) {
			check_admin_referer( 'wpship_admin' );
			$action = sanitize_key( wp_unslash( $_POST['wpship_action'] ) );
			if ( 'create_key' === $action ) {
				$label   = isset( $_POST['wpship_label'] ) ? sanitize_text_field( wp_unslash( $_POST['wpship_label'] ) ) : '';
				$new_key = WPShip_Keys::create( '' !== $label ? $label : 'WPShip app' );
			} elseif ( 'revoke_key' === $action && isset( $_POST['wpship_key'] ) ) {
				WPShip_Keys::revoke( sanitize_text_field( wp_unslash( $_POST['wpship_key'] ) ) );
				$notice = __( 'Key revoked.', 'wpship-receiver' );
			} elseif ( 'maintenance_off' === $action ) {
				WPShip_Maintenance::disable();
				$notice = __( 'Maintenance mode turned off.', 'wpship-receiver' );
			}
		}
		$site = WPShip_Util::normalize_url( home_url() );
		?>
		<div class="wrap">
			<h1>WPShip Receiver</h1>
			<p>This plugin lets the WPShip desktop app publish a WordPress Studio site to this server over HTTPS. Each deployment backs up this site first and can be rolled back from the app.</p>
			<?php if ( $notice ) : ?>
				<div class="notice notice-success"><p><?php echo esc_html( $notice ); ?></p></div>
			<?php endif; ?>

			<?php if ( $new_key ) : ?>
				<div class="notice notice-warning" style="padding:12px">
					<h2 style="margin-top:0">New access key – copy it now</h2>
					<p><strong>The secret is shown only once.</strong> Paste the connection string into the WPShip app (or the three values separately).</p>
					<table class="form-table" role="presentation">
						<tr><th>Connection string</th><td><textarea readonly rows="3" class="large-text code" onclick="this.select()"><?php echo esc_textarea( WPShip_Keys::connection_string( $site, $new_key[0], $new_key[1] ) ); ?></textarea></td></tr>
						<tr><th>Site URL</th><td><input readonly class="regular-text code" value="<?php echo esc_attr( $site ); ?>" onclick="this.select()"></td></tr>
						<tr><th>Key ID</th><td><input readonly class="regular-text code" value="<?php echo esc_attr( $new_key[0] ); ?>" onclick="this.select()"></td></tr>
						<tr><th>Secret</th><td><input readonly class="large-text code" value="<?php echo esc_attr( $new_key[1] ); ?>" onclick="this.select()"></td></tr>
					</table>
				</div>
			<?php endif; ?>

			<h2>Server checks</h2>
			<ul>
				<?php foreach ( self::checks() as $c ) : ?>
					<li><span class="dashicons <?php echo $c[0] ? 'dashicons-yes' : 'dashicons-warning'; ?>" style="color:<?php echo $c[0] ? '#00a32a' : '#d63638'; ?>"></span> <?php echo esc_html( $c[1] ); ?></li>
				<?php endforeach; ?>
				<li>API: <code><?php echo esc_html( rest_url( 'wpship/v1/status' ) ); ?></code></li>
			</ul>
			<?php if ( WPShip_Maintenance::is_on() ) : ?>
				<form method="post">
					<?php wp_nonce_field( 'wpship_admin' ); ?>
					<input type="hidden" name="wpship_action" value="maintenance_off">
					<p><strong>Maintenance mode is on.</strong> Visitors see the maintenance page; administrators can still use the site. It turns off by itself when a deployment finishes or after 30 minutes. <?php submit_button( 'Turn off maintenance mode now', 'secondary', 'submit', false ); ?></p>
				</form>
			<?php endif; ?>

			<h2>Access keys</h2>
			<?php $keys = WPShip_Keys::all(); ?>
			<?php if ( $keys ) : ?>
				<table class="widefat striped" style="max-width:900px">
					<thead><tr><th>Label</th><th>Key ID</th><th>Created</th><th>Last used</th><th></th></tr></thead>
					<tbody>
					<?php foreach ( $keys as $kid => $k ) : ?>
						<tr>
							<td><?php echo esc_html( $k['label'] ); ?></td>
							<td><code><?php echo esc_html( $kid ); ?></code></td>
							<td><?php echo esc_html( wp_date( 'Y-m-d H:i', $k['created'] ) ); ?></td>
							<td><?php echo $k['last_used'] ? esc_html( wp_date( 'Y-m-d H:i', $k['last_used'] ) . ' (' . $k['last_ip'] . ')' ) : '—'; ?></td>
							<td>
								<form method="post" onsubmit="return confirm('Revoke this key? The app using it will stop working.');">
									<?php wp_nonce_field( 'wpship_admin' ); ?>
									<input type="hidden" name="wpship_action" value="revoke_key">
									<input type="hidden" name="wpship_key" value="<?php echo esc_attr( $kid ); ?>">
									<?php submit_button( 'Revoke', 'delete small', 'submit', false ); ?>
								</form>
							</td>
						</tr>
					<?php endforeach; ?>
					</tbody>
				</table>
			<?php else : ?>
				<p>No keys yet.</p>
			<?php endif; ?>
			<form method="post" style="margin-top:12px">
				<?php wp_nonce_field( 'wpship_admin' ); ?>
				<input type="hidden" name="wpship_action" value="create_key">
				<label>Label <input type="text" name="wpship_label" class="regular-text" placeholder="e.g. Arun's laptop"></label>
				<?php submit_button( 'Create access key', 'primary', 'submit', false ); ?>
			</form>

			<h2>Recent deployments</h2>
			<?php list( $jobs ) = WPShip_Jobs::page( 1, 20 ); ?>
			<?php if ( $jobs ) : ?>
				<table class="widefat striped" style="max-width:1100px">
					<thead><tr><th>Started</th><th>Type</th><th>Status</th><th>Message</th><th>Backup</th></tr></thead>
					<tbody>
					<?php foreach ( $jobs as $j ) : ?>
						<tr>
							<td><?php echo esc_html( wp_date( 'Y-m-d H:i', $j['created_at'] ) ); ?></td>
							<td><?php echo esc_html( $j['kind'] ); ?></td>
							<td><?php echo esc_html( $j['status'] ); ?></td>
							<td><?php echo esc_html( $j['error'] ? $j['error'] : $j['message'] ); ?></td>
							<td><?php echo ! empty( $j['state']['backup']['available'] ) ? ( ! empty( $j['state']['backup']['filesAvailable'] ) ? 'Yes' : 'Database only' ) : '—'; ?></td>
						</tr>
					<?php endforeach; ?>
					</tbody>
				</table>
				<p class="description">Roll back from the WPShip app. The 3 most recent backups are kept.</p>
			<?php else : ?>
				<p>No deployments yet.</p>
			<?php endif; ?>
		</div>
		<?php
	}
}
