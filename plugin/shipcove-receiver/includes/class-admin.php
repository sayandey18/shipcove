<?php
/**
 * Settings → Shipcove: server checks, how to connect the app, maintenance mode,
 * access keys and recent deployments, on four tabs under a centred header
 * like WordPress's own Site Health screen (the Studio frame redesign,
 * concept A). The tabs are plain links, so the page works without
 * JavaScript. Styles and behaviour live in assets/admin.css and
 * assets/admin.js, loaded on this screen only.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The Settings > Shipcove screen in wp-admin.
 */
class Shipcove_Admin {

	const SLUG = 'shipcove-receiver';

	/**
	 * Hooks the settings screen, its notice and its assets into wp-admin.
	 */
	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_notices', array( __CLASS__, 'maintenance_notice' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( SHIPCOVE_RECEIVER_FILE ), array( __CLASS__, 'links' ) );
	}

	/**
	 * The address of the settings screen.
	 *
	 * @return string
	 */
	public static function page_url() {
		return admin_url( 'options-general.php?page=' . self::SLUG );
	}

	/**
	 * On every wp-admin screen while maintenance mode is on: administrators can
	 * still use the site, so tell them visitors can't, and where to turn it off.
	 */
	public static function maintenance_notice() {
		if ( ! current_user_can( 'manage_options' ) || ! Shipcove_Maintenance::is_on() ) {
			return;
		}
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		if ( $screen && 'settings_page_' . self::SLUG === $screen->id ) {
			return; // The settings page shows its own banner and button.
		}
		echo '<div class="notice notice-warning"><p><strong>' . esc_html__( 'Shipcove maintenance mode is on.', 'shipcove-receiver' ) . '</strong> '
			. esc_html__( 'Visitors see the maintenance page. As an administrator you can still use the site.', 'shipcove-receiver' ) . ' '
			. '<a href="' . esc_url( self::page_url() ) . '">' . esc_html__( 'Turn it off under Settings › Shipcove', 'shipcove-receiver' ) . '</a></p></div>';
	}

	/**
	 * Adds a Settings link to the plugin's row on the Plugins screen.
	 *
	 * @param string[] $links The row's links.
	 * @return string[]
	 */
	public static function links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( self::page_url() ) . '">' . esc_html__( 'Settings', 'shipcove-receiver' ) . '</a>' );
		return $links;
	}

	/**
	 * Adds the screen under Settings.
	 */
	public static function menu() {
		add_options_page( 'Shipcove', 'Shipcove', 'manage_options', self::SLUG, array( __CLASS__, 'page' ) );
	}

	/**
	 * Loads the screen's styles and script on that screen only.
	 *
	 * @param string $hook The current admin screen.
	 */
	public static function assets( $hook ) {
		if ( 'settings_page_' . self::SLUG !== $hook ) {
			return;
		}
		$base = plugins_url( 'assets/', SHIPCOVE_RECEIVER_FILE );
		wp_enqueue_style( 'shipcove-admin', $base . 'admin.css', array(), SHIPCOVE_RECEIVER_VERSION );
		wp_enqueue_script( 'shipcove-admin', $base . 'admin.js', array(), SHIPCOVE_RECEIVER_VERSION, true );
		wp_localize_script(
			'shipcove-admin',
			'shipcoveAdmin',
			array(
				'copied'      => __( 'Copied', 'shipcove-receiver' ),
				'copyFailed'  => __( 'Could not copy. Select the text and press Ctrl+C.', 'shipcove-receiver' ),
				'show'        => __( 'Show secret', 'shipcove-receiver' ),
				'hide'        => __( 'Hide secret', 'shipcove-receiver' ),
				/* translators: %s: the access key's label. */
				'revokeTitle' => __( 'Revoke %s?', 'shipcove-receiver' ),
				// Where the address bar goes after a new key is shown, so a reload doesn't post again.
				'pageUrl'     => self::tab_url( 'keys' ),
			)
		);
	}

	/** How many backups are kept (the runner deletes older ones). */
	private static function keep_backups() {
		return max( 1, (int) Shipcove_Util::config( 'KEEP_BACKUPS', 3 ) );
	}

	/**
	 * The Shipcove logo (brand/shipcove-logo.svg in the repository) as inline SVG,
	 * so the page needs no image file.
	 *
	 * @param int $size Width and height in pixels.
	 */
	public static function logo( $size = 36 ) {
		$size = (int) $size;
		return '<svg class="shipcove-logo__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="' . $size . '" height="' . $size . '" aria-hidden="true" focusable="false">'
			. '<defs><linearGradient id="shipcove-logo-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#4338ca"/></linearGradient></defs>'
			. '<rect width="512" height="512" rx="116" fill="url(#shipcove-logo-bg)"/>'
			. '<path d="M242 84Q156 170 132 292H242Z" fill="#fff" fill-opacity=".78"/>'
			. '<path d="M270 84Q356 170 380 292H270Z" fill="#fff"/>'
			. '<path d="M96 322H416L380 398Q372 414 354 414H158Q140 414 132 398Z" fill="#fff"/>'
			. '</svg>';
	}

	/**
	 * The Shipcove boat mark (brand/shipcove-mark.svg) in the accent colour, the
	 * same drawing the maintenance page uses.
	 *
	 * @param int $size Width and height in pixels.
	 */
	public static function mark( $size = 36 ) {
		$size = (int) $size;
		return '<svg class="shipcove-mark" viewBox="80 70 352 360" width="' . $size . '" height="' . $size . '" aria-hidden="true" focusable="false">'
			. '<path fill="currentColor" opacity=".78" d="M242 84Q156 170 132 292H242Z"/>'
			. '<path fill="currentColor" d="M270 84Q356 170 380 292H270Z"/>'
			. '<path fill="currentColor" d="M96 322H416L380 398Q372 414 354 414H158Q140 414 132 398Z"/>'
			. '</svg>';
	}

	/**
	 * A Lucide icon (ISC licence, lucide.dev) as inline SVG. Only the shapes
	 * this page uses.
	 *
	 * @param string $name The icon.
	 * @param int    $size Width and height in pixels.
	 */
	public static function icon( $name, $size = 16 ) {
		$shapes = array(
			'check'   => '<path d="M20 6 9 17l-5-5"/>',
			'alert'   => '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
			'copy'    => '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
			'plus'    => '<path d="M5 12h14"/><path d="M12 5v14"/>',
			'key'     => '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
			'upload'  => '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
			'undo'    => '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
			'info'    => '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
			'eye'     => '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
			'eye-off' => '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
			'wrench'  => '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
		);
		if ( ! isset( $shapes[ $name ] ) ) {
			return '';
		}
		return '<svg class="shipcove-icon" width="' . (int) $size . '" height="' . (int) $size . '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' . $shapes[ $name ] . '</svg>';
	}

	/**
	 * The server checks. Each one is an array with ok, text and hint; the hint
	 * says what to do and is only shown when the check fails. The data folder
	 * check is shown as the Data folder row while it passes.
	 *
	 * @return array
	 */
	public static function checks() {
		$out      = array();
		$https    = 0 === strpos( home_url(), 'https://' );
		$out[]    = array(
			'id'   => 'https',
			'ok'   => $https,
			'text' => $https ? __( 'The site address uses HTTPS.', 'shipcove-receiver' ) : __( 'The site address does not use HTTPS.', 'shipcove-receiver' ),
			'hint' => __( 'Shipcove refuses to publish without HTTPS. Turn on a certificate in your hosting control panel (Plesk: SSL/TLS Certificates, cPanel: SSL/TLS Status), then change both addresses under Settings › General to https://.', 'shipcove-receiver' ),
		);
		$zip      = class_exists( 'ZipArchive' );
		$out[]    = array(
			'id'   => 'zip',
			'ok'   => $zip,
			'text' => $zip ? __( 'PHP zip extension is available.', 'shipcove-receiver' ) : __( 'PHP zip extension is missing.', 'shipcove-receiver' ),
			'hint' => __( 'Turn on the PHP zip extension in your hosting control panel’s PHP settings, or ask your host to enable it.', 'shipcove-receiver' ),
		);
		$single   = ! is_multisite();
		$out[]    = array(
			'id'   => 'single',
			'ok'   => $single,
			'text' => $single ? __( 'Single site.', 'shipcove-receiver' ) : __( 'This is a multisite network.', 'shipcove-receiver' ),
			'hint' => __( 'Shipcove can only publish to a single WordPress site, not to a multisite network.', 'shipcove-receiver' ),
		);
		$writable = is_writable( WP_CONTENT_DIR ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_is_writable -- Deploys rename folders here with PHP itself.
		$out[]    = array(
			'id'   => 'writable',
			'ok'   => $writable,
			'text' => $writable ? __( 'wp-content is writable.', 'shipcove-receiver' ) : __( 'wp-content is not writable.', 'shipcove-receiver' ),
			'hint' => __( 'PHP must be able to write to wp-content. Check the folder’s permissions in your hosting control panel’s file manager, or ask your host.', 'shipcove-receiver' ),
		);
		$guard    = is_file( WPMU_PLUGIN_DIR . '/' . Shipcove_Maintenance::GUARD );
		$out[]    = array(
			'id'   => 'guard',
			'ok'   => $guard,
			'text' => $guard ? __( 'Maintenance guard (must-use plugin) is installed.', 'shipcove-receiver' ) : __( 'Maintenance guard (must-use plugin) is not installed.', 'shipcove-receiver' ),
			'hint' => __( 'Shipcove could not write it to wp-content/mu-plugins, so maintenance mode is less reliable. Make that folder writable, then reload this page.', 'shipcove-receiver' ),
		);
		try {
			Shipcove_Storage::data_dir();
			$out[] = array(
				'id'     => 'data',
				'ok'     => true,
				'text'   => __( 'A folder for packages and backups is ready.', 'shipcove-receiver' ),
				'hint'   => '',
				'hidden' => true,
			);
		} catch ( Throwable $e ) {
			$out[] = array(
				'id'   => 'data',
				'ok'   => false,
				'text' => __( 'There is no folder for packages and backups.', 'shipcove-receiver' ),
				'hint' => $e->getMessage(),
			);
		}
		return $out;
	}

	/**
	 * Server limits shown on the status tab.
	 *
	 * @return array List of array( label, value ).
	 */
	private static function limits() {
		$free = Shipcove_Storage::disk_free();
		$l    = Shipcove_REST::limits();
		return array(
			array( __( 'Free disk space', 'shipcove-receiver' ), null === $free ? __( 'Unknown', 'shipcove-receiver' ) : Shipcove_Util::human_bytes( $free ) ),
			array( __( 'Upload chunk size', 'shipcove-receiver' ), Shipcove_Util::human_bytes( $l['chunkSize'] ) ),
			array( __( 'Step time', 'shipcove-receiver' ), $l['stepSeconds'] . ' s' ),
			array( 'post_max_size', '' !== $l['php']['post_max_size'] ? $l['php']['post_max_size'] : '—' ),
			array( 'memory_limit', '' !== $l['php']['memory_limit'] ? $l['php']['memory_limit'] : '—' ),
		);
	}

	/**
	 * A small coloured label.
	 *
	 * @param string $text  The label.
	 * @param string $tone  success, warning, danger or neutral.
	 * @param string $icon  An icon name, or empty for none.
	 * @param string $extra Another CSS class, or empty.
	 * @return string HTML.
	 */
	private static function badge( $text, $tone, $icon = '', $extra = '' ) {
		return '<span class="shipcove-badge shipcove-badge--' . esc_attr( $tone ) . ( $extra ? ' ' . esc_attr( $extra ) : '' ) . '">' . ( $icon ? self::icon( $icon, 14 ) : '' ) . esc_html( $text ) . '</span>';
	}

	/**
	 * A button that copies text to the clipboard.
	 *
	 * @param string $text      The text to copy.
	 * @param string $label     What the button does, for screen readers and its
	 *                          tooltip.
	 * @param string $css_class The button's CSS class.
	 * @return string HTML.
	 */
	private static function copy_button( $text, $label, $css_class = 'shipcove-icon-button' ) {
		return '<button type="button" class="' . esc_attr( $css_class ) . '" data-shipcove-copy="' . esc_attr( $text ) . '" aria-label="' . esc_attr( $label ) . '" title="' . esc_attr( $label ) . '">' . self::icon( 'copy', 16 ) . '</button>';
	}

	/**
	 * A Unix time as a date and time in the site's time zone.
	 *
	 * @param int $ts The Unix time.
	 * @return string
	 */
	private static function date( $ts ) {
		return wp_date( 'Y-m-d H:i', (int) $ts );
	}

	/**
	 * Handle a form post.
	 *
	 * @return array array( new key or null, notice or null, tab or null ). A
	 *               notice is array( 'success'|'plain', text ). The tab is the
	 *               one to show after the post, when it differs from the URL.
	 */
	private static function handle_post() {
		if ( ! isset( $_POST['shipcove_action'] ) ) {
			return array( null, null, null );
		}
		check_admin_referer( 'shipcove_admin' );
		$new_key = null;
		$notice  = null;
		$tab     = null;
		$action  = sanitize_key( wp_unslash( $_POST['shipcove_action'] ) );
		if ( 'create_key' === $action ) {
			$label   = isset( $_POST['shipcove_label'] ) ? sanitize_text_field( wp_unslash( $_POST['shipcove_label'] ) ) : '';
			$new_key = Shipcove_Keys::create( '' !== $label ? $label : 'Shipcove app' );
			$tab     = 'keys';
		} elseif ( 'revoke_key' === $action && isset( $_POST['shipcove_key'] ) ) {
			$done   = Shipcove_Keys::revoke( sanitize_text_field( wp_unslash( $_POST['shipcove_key'] ) ) );
			$notice = array( 'plain', $done ? __( 'Key revoked.', 'shipcove-receiver' ) : __( 'That key was already revoked.', 'shipcove-receiver' ) );
			$tab    = 'keys';
		} elseif ( 'maintenance_text' === $action ) {
			$reset   = isset( $_POST['shipcove_reset'] );
			$title   = ! $reset && isset( $_POST['shipcove_maint_title'] ) ? sanitize_text_field( wp_unslash( $_POST['shipcove_maint_title'] ) ) : '';
			$message = ! $reset && isset( $_POST['shipcove_maint_message'] ) ? sanitize_textarea_field( wp_unslash( $_POST['shipcove_maint_message'] ) ) : '';
			$saved   = Shipcove_Maintenance::save_text( $title, $message );
			$notice  = array( 'success', '' === $saved['title'] && '' === $saved['message'] ? __( 'The maintenance page uses Shipcove’s wording again.', 'shipcove-receiver' ) : __( 'Maintenance page text saved.', 'shipcove-receiver' ) );
			$tab     = 'maintenance';
		} elseif ( 'maintenance_off' === $action ) {
			Shipcove_Maintenance::disable();
			$notice = array( 'success', __( 'Maintenance mode turned off.', 'shipcove-receiver' ) );
		}
		return array( $new_key, $notice, $tab );
	}

	/**
	 * The page's tabs, in order. Each is a plain link, so the page works
	 * without JavaScript.
	 *
	 * @return array Slug => label.
	 */
	private static function tabs() {
		return array(
			'status'      => __( 'Status', 'shipcove-receiver' ),
			'keys'        => __( 'Access keys', 'shipcove-receiver' ),
			'maintenance' => __( 'Maintenance', 'shipcove-receiver' ),
			'deployments' => __( 'Deployments', 'shipcove-receiver' ),
		);
	}

	/**
	 * The address of one tab of the screen.
	 *
	 * @param string $tab The tab.
	 * @return string
	 */
	public static function tab_url( $tab ) {
		return 'status' === $tab ? self::page_url() : add_query_arg( 'tab', $tab, self::page_url() );
	}

	/**
	 * The tab the address asks for, or the status tab.
	 *
	 * @return string
	 */
	private static function current_tab() {
		$tab = isset( $_GET['tab'] ) ? sanitize_key( wp_unslash( $_GET['tab'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		return array_key_exists( $tab, self::tabs() ) ? $tab : 'status';
	}

	/**
	 * Prints the settings screen.
	 */
	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Not allowed.', 'shipcove-receiver' ) );
		}
		list( $new_key, $notice, $after_post ) = self::handle_post();
		$tab                                   = $after_post ? $after_post : self::current_tab();

		$checks   = self::checks();
		$problems = 0;
		foreach ( $checks as $c ) {
			if ( ! $c['ok'] ) {
				++$problems;
			}
		}
		$maint = Shipcove_Maintenance::is_on();
		?>
		<div class="shipcove-admin">
			<div class="shipcove-band">
				<div class="shipcove-band__title">
					<span class="shipcove-logo"><?php echo self::logo( 32 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<h1 class="shipcove-title"><?php esc_html_e( 'Shipcove Receiver', 'shipcove-receiver' ); ?></h1>
				</div>
				<div class="shipcove-band__status">
					<?php
					if ( 0 === $problems ) {
						echo self::badge( __( 'Ready to receive deployments', 'shipcove-receiver' ), 'success', 'check' ); // phpcs:ignore WordPress.Security.EscapeOutput
					} else {
						/* translators: %d: number of failed server checks. */
						echo self::badge( sprintf( _n( '%d problem to fix', '%d problems to fix', $problems, 'shipcove-receiver' ), $problems ), 'warning', 'alert' ); // phpcs:ignore WordPress.Security.EscapeOutput
					}
					?>
				</div>
				<nav class="shipcove-tabs" aria-label="<?php esc_attr_e( 'Shipcove settings', 'shipcove-receiver' ); ?>">
					<?php foreach ( self::tabs() as $slug => $label ) : ?>
						<a class="shipcove-tab<?php echo $slug === $tab ? ' is-current' : ''; ?>" href="<?php echo esc_url( self::tab_url( $slug ) ); ?>"<?php echo $slug === $tab ? ' aria-current="page"' : ''; ?>>
							<?php echo esc_html( $label ); ?>
							<?php if ( ( 'status' === $slug && $problems ) || ( 'maintenance' === $slug && $maint ) ) : ?>
								<span class="shipcove-tab__dot" aria-hidden="true"></span>
							<?php endif; ?>
						</a>
					<?php endforeach; ?>
				</nav>
			</div>

			<div class="wrap shipcove-body">
				<hr class="wp-header-end">
				<?php
				if ( $notice ) {
					self::render_notice( $notice );
				}
				$moved = Shipcove_Legacy::summary();
				if ( '' !== $moved ) {
					// Moving in from WPShip Receiver, this plugin's old name.
					echo '<div class="notice notice-info shipcove-notice"><p>' . esc_html( $moved ) . '</p></div>';
				}
				if ( $maint ) {
					self::render_maintenance_banner();
				}
				if ( 'keys' === $tab ) {
					self::render_keys();
				} elseif ( 'maintenance' === $tab ) {
					self::render_maintenance_tab( $maint );
				} elseif ( 'deployments' === $tab ) {
					self::render_jobs();
				} else {
					self::render_checks( $checks, $problems );
					self::render_connect();
				}

				if ( $new_key ) {
					self::render_new_key( $new_key );
				}
				self::render_create_dialog();
				self::render_revoke_dialog();
				?>
				<div class="screen-reader-text" aria-live="polite" data-shipcove-live></div>
			</div>
		</div>
		<?php
	}

	/**
	 * Prints a notice after a form post.
	 *
	 * @param array $notice array( 'success'|'plain', text ).
	 */
	private static function render_notice( $notice ) {
		if ( 'success' === $notice[0] ) {
			echo '<div class="shipcove-banner shipcove-banner--success" role="status">' . self::icon( 'check', 18 ) . '<p class="shipcove-banner__title">' . esc_html( $notice[1] ) . '</p></div>'; // phpcs:ignore WordPress.Security.EscapeOutput
			return;
		}
		echo '<div class="notice notice-success is-dismissible shipcove-notice"><p>' . esc_html( $notice[1] ) . '</p></div>';
	}

	/**
	 * Prints the banner that says maintenance mode is on.
	 */
	private static function render_maintenance_banner() {
		?>
		<div class="shipcove-banner shipcove-banner--warning" role="status">
			<?php echo self::icon( 'wrench', 18 ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
			<div class="shipcove-banner__body">
				<p class="shipcove-banner__title"><?php esc_html_e( 'Maintenance mode is on', 'shipcove-receiver' ); ?></p>
				<p><?php esc_html_e( 'Visitors see a holding page while Shipcove switches the site over. It turns off by itself when the job finishes, or after 30 minutes at most.', 'shipcove-receiver' ); ?></p>
			</div>
			<form method="post" class="shipcove-banner__action">
				<?php wp_nonce_field( 'shipcove_admin' ); ?>
				<input type="hidden" name="shipcove_action" value="maintenance_off">
				<button type="submit" name="submit" class="button shipcove-button shipcove-button-outline"><?php esc_html_e( 'Turn off maintenance mode now', 'shipcove-receiver' ); ?></button>
			</form>
		</div>
		<?php
	}

	/**
	 * Prints the status tab: the checks, server limits and data folder.
	 *
	 * @param array $checks   The checks.
	 * @param int   $problems How many checks failed.
	 */
	private static function render_checks( $checks, $problems ) {
		try {
			$dir = Shipcove_Storage::data_dir();
		} catch ( Throwable $e ) {
			$dir = '';
		}
		$api = rest_url( 'shipcove/v1/status' );
		// Count the rows on screen: the data folder check is only listed when it fails.
		$shown = 0;
		foreach ( $checks as $c ) {
			if ( empty( $c['hidden'] ) ) {
				++$shown;
			}
		}
		$passed = $shown - $problems;
		if ( $problems ) {
			/* translators: 1: checks passed, 2: all checks. */
			$lead = sprintf( __( '%1$d of %2$d checks passed. Fix what is marked below, then reload this page.', 'shipcove-receiver' ), $passed, $shown );
		} else {
			/* translators: %d: number of server checks. */
			$lead = sprintf( __( 'All %d checks passed. This site can receive deployments from the Shipcove app.', 'shipcove-receiver' ), $passed );
		}
		?>
		<p class="shipcove-lede"><?php esc_html_e( 'This plugin lets the Shipcove desktop app publish a WordPress Studio site to this server over HTTPS. Each deployment backs up this site first and can be rolled back from the app.', 'shipcove-receiver' ); ?></p>

		<section class="shipcove-section" aria-labelledby="shipcove-checks-title">
			<div class="shipcove-section__head">
				<h2 id="shipcove-checks-title" class="shipcove-section__title"><?php esc_html_e( 'Server checks', 'shipcove-receiver' ); ?></h2>
				<p class="shipcove-section__lead"><?php echo esc_html( $lead ); ?></p>
			</div>
			<ul class="shipcove-panel shipcove-checklist">
				<?php
				foreach ( $checks as $c ) {
					if ( ! empty( $c['hidden'] ) ) {
						continue;
					}
					if ( $c['ok'] ) {
						echo '<li class="shipcove-check">' . self::icon( 'check', 16 ) . '<span>' . esc_html( $c['text'] ) . '</span></li>'; // phpcs:ignore WordPress.Security.EscapeOutput
						continue;
					}
					echo '<li class="shipcove-check shipcove-check--fail">' . self::icon( 'alert', 16 ) . '<span><strong>' . esc_html( $c['text'] ) . '</strong>' // phpcs:ignore WordPress.Security.EscapeOutput
						. ( '' !== $c['hint'] ? '<span class="shipcove-check__hint">' . esc_html( $c['hint'] ) . '</span>' : '' ) . '</span></li>';
				}
				?>
			</ul>
		</section>

		<section class="shipcove-section" aria-labelledby="shipcove-limits-title">
			<div class="shipcove-section__head">
				<h2 id="shipcove-limits-title" class="shipcove-section__title"><?php esc_html_e( 'Server limits', 'shipcove-receiver' ); ?></h2>
			</div>
			<dl class="shipcove-panel shipcove-limits">
				<?php foreach ( self::limits() as $lim ) : ?>
					<div class="shipcove-limit"><dt><?php echo esc_html( $lim[0] ); ?></dt><dd><?php echo esc_html( $lim[1] ); ?></dd></div>
				<?php endforeach; ?>
			</dl>
			<dl class="shipcove-panel shipcove-kv">
				<div class="shipcove-kv__row">
					<dt><?php esc_html_e( 'Data folder', 'shipcove-receiver' ); ?></dt>
					<?php if ( '' !== $dir ) : ?>
						<dd><code class="shipcove-mono shipcove-ellipsis" title="<?php echo esc_attr( $dir ); ?>"><?php echo esc_html( $dir ); ?></code><?php echo self::copy_button( $dir, __( 'Copy data folder', 'shipcove-receiver' ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
					<?php else : ?>
						<dd><span class="shipcove-muted"><?php esc_html_e( 'Not available yet. See the problem above.', 'shipcove-receiver' ); ?></span></dd>
					<?php endif; ?>
				</div>
				<div class="shipcove-kv__row">
					<dt><?php esc_html_e( 'API address', 'shipcove-receiver' ); ?></dt>
					<dd><code class="shipcove-mono shipcove-ellipsis" title="<?php echo esc_attr( $api ); ?>"><?php echo esc_html( $api ); ?></code><?php echo self::copy_button( $api, __( 'Copy API address', 'shipcove-receiver' ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
				</div>
			</dl>
		</section>
		<?php
	}

	/**
	 * Prints the steps to connect the desktop app.
	 */
	private static function render_connect() {
		$steps = array(
			__( 'Create an access key on the Access keys tab', 'shipcove-receiver' ),
			__( 'Copy the connection string', 'shipcove-receiver' ),
			__( 'In Shipcove, open Target hosts › Add target and paste it', 'shipcove-receiver' ),
		);
		?>
		<section class="shipcove-section" aria-labelledby="shipcove-connect-title">
			<div class="shipcove-section__head">
				<h2 id="shipcove-connect-title" class="shipcove-section__title"><?php esc_html_e( 'Connect the Shipcove app', 'shipcove-receiver' ); ?></h2>
			</div>
			<div class="shipcove-panel shipcove-connect">
				<ol class="shipcove-steps">
					<?php foreach ( $steps as $i => $s ) : ?>
						<li><span class="shipcove-step-num" aria-hidden="true"><?php echo (int) ( $i + 1 ); ?></span><span><?php echo esc_html( $s ); ?></span></li>
					<?php endforeach; ?>
				</ol>
				<a class="button shipcove-button shipcove-button-outline" href="<?php echo esc_url( self::tab_url( 'keys' ) ); ?>"><?php echo self::icon( 'key', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'Go to access keys', 'shipcove-receiver' ); ?></a>
			</div>
		</section>
		<?php
	}

	/**
	 * Prints the maintenance mode tab.
	 *
	 * @param bool $on Whether maintenance mode is on.
	 */
	private static function render_maintenance_tab( $on ) {
		$page    = Shipcove_Maintenance::page_text();
		$saved   = Shipcove_Maintenance::saved_text();
		$default = Shipcove_Maintenance::default_text();
		?>
		<section class="shipcove-section" aria-labelledby="shipcove-maint-title">
			<div class="shipcove-section__head">
				<div class="shipcove-section__title-row">
					<h2 id="shipcove-maint-title" class="shipcove-section__title"><?php esc_html_e( 'Maintenance mode', 'shipcove-receiver' ); ?></h2>
					<?php
					if ( $on ) {
						$since = Shipcove_Maintenance::started_at();
						$fmt   = wp_date( 'Y-m-d', $since ) === wp_date( 'Y-m-d' ) ? 'H:i' : 'Y-m-d H:i';
						/* translators: %s: when maintenance mode was turned on. */
						echo self::badge( sprintf( __( 'On since %s', 'shipcove-receiver' ), wp_date( $fmt, $since ) ), 'warning', '', 'shipcove-badge--dot' ); // phpcs:ignore WordPress.Security.EscapeOutput
					} else {
						echo self::badge( __( 'Off', 'shipcove-receiver' ), 'neutral' ); // phpcs:ignore WordPress.Security.EscapeOutput
					}
					?>
				</div>
				<p class="shipcove-section__lead"><?php esc_html_e( 'Shipcove turns this on only while it switches the site over, and never for more than 30 minutes.', 'shipcove-receiver' ); ?></p>
			</div>
			<ul class="shipcove-panel shipcove-rows">
				<li><?php echo self::icon( 'info', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><span><?php esc_html_e( 'Logged-in administrators can still use the site and the dashboard.', 'shipcove-receiver' ); ?></span></li>
				<li><?php echo self::icon( 'info', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><span><?php esc_html_e( 'Visitors get the page below, with a status that tells search engines to come back later.', 'shipcove-receiver' ); ?></span></li>
			</ul>
		</section>

		<section class="shipcove-section" aria-labelledby="shipcove-visitor-title">
			<div class="shipcove-section__head">
				<h2 id="shipcove-visitor-title" class="shipcove-section__title"><?php esc_html_e( 'What visitors see', 'shipcove-receiver' ); ?></h2>
			</div>
			<div class="shipcove-panel shipcove-preview" aria-hidden="true">
				<?php echo self::mark( 36 ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
				<p class="shipcove-preview__title"><?php echo esc_html( $page['title'] ); ?></p>
				<p class="shipcove-preview__text"><?php echo nl2br( esc_html( $page['message'] ), false ); // phpcs:ignore WordPress.Security.EscapeOutput ?></p>
			</div>
		</section>

		<section class="shipcove-section" aria-labelledby="shipcove-text-title">
			<div class="shipcove-section__head">
				<h2 id="shipcove-text-title" class="shipcove-section__title"><?php esc_html_e( 'Your own wording', 'shipcove-receiver' ); ?></h2>
				<p class="shipcove-section__lead"><?php esc_html_e( 'Change the heading and message, for example to match your brand or your site’s language. Plain text only. Leave a field empty to use Shipcove’s wording.', 'shipcove-receiver' ); ?></p>
			</div>
			<form method="post" class="shipcove-panel shipcove-text-form">
				<?php wp_nonce_field( 'shipcove_admin' ); ?>
				<input type="hidden" name="shipcove_action" value="maintenance_text">
				<label class="shipcove-field-label" for="shipcove-maint-title"><?php esc_html_e( 'Heading', 'shipcove-receiver' ); ?></label>
				<input type="text" id="shipcove-maint-title" name="shipcove_maint_title" class="shipcove-input shipcove-input--full" maxlength="<?php echo (int) Shipcove_Maintenance::TITLE_MAX; ?>" value="<?php echo esc_attr( $saved['title'] ); ?>" placeholder="<?php echo esc_attr( $default['title'] ); ?>">
				<label class="shipcove-field-label" for="shipcove-maint-message"><?php esc_html_e( 'Message', 'shipcove-receiver' ); ?></label>
				<textarea id="shipcove-maint-message" name="shipcove_maint_message" class="shipcove-textarea" rows="3" maxlength="<?php echo (int) Shipcove_Maintenance::MESSAGE_MAX; ?>" placeholder="<?php echo esc_attr( $default['message'] ); ?>"><?php echo esc_textarea( $saved['message'] ); ?></textarea>
				<div class="shipcove-text-form__actions">
					<button type="submit" name="submit" class="button button-primary shipcove-button"><?php esc_html_e( 'Save text', 'shipcove-receiver' ); ?></button>
					<?php if ( '' !== $saved['title'] || '' !== $saved['message'] ) : ?>
						<button type="submit" name="shipcove_reset" value="1" class="button shipcove-button"><?php esc_html_e( 'Use Shipcove’s wording', 'shipcove-receiver' ); ?></button>
					<?php endif; ?>
				</div>
			</form>
		</section>
		<?php
	}

	/**
	 * Prints the access keys tab.
	 */
	private static function render_keys() {
		$keys = Shipcove_Keys::all();
		$n    = count( $keys );
		?>
		<section class="shipcove-section" aria-labelledby="shipcove-keys-title">
			<div class="shipcove-section__head shipcove-section__head--row">
				<div>
					<div class="shipcove-section__title-row">
						<h2 id="shipcove-keys-title" class="shipcove-section__title"><?php esc_html_e( 'Access keys', 'shipcove-receiver' ); ?></h2>
						<?php
						if ( $n ) {
							/* translators: %d: number of access keys. */
							echo self::badge( sprintf( _n( '%d key', '%d keys', $n, 'shipcove-receiver' ), $n ), 'neutral', '', 'shipcove-badge--square' ); // phpcs:ignore WordPress.Security.EscapeOutput
						}
						?>
					</div>
					<p class="shipcove-section__lead"><?php esc_html_e( 'Each computer that publishes to this site with Shipcove needs its own key.', 'shipcove-receiver' ); ?></p>
				</div>
				<?php if ( $n ) : ?>
					<button type="button" class="button button-primary shipcove-button shipcove-needs-js" data-shipcove-open="shipcove-create-dialog"><?php echo self::icon( 'plus', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'Create access key', 'shipcove-receiver' ); ?></button>
				<?php endif; ?>
			</div>
			<?php if ( $n ) : ?>
				<div class="shipcove-panel shipcove-table-wrap">
					<table class="shipcove-table">
						<thead><tr>
							<th scope="col"><?php esc_html_e( 'Label', 'shipcove-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Key ID', 'shipcove-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Created', 'shipcove-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Last used', 'shipcove-receiver' ); ?></th>
							<th scope="col"><span class="screen-reader-text"><?php esc_html_e( 'Actions', 'shipcove-receiver' ); ?></span></th>
						</tr></thead>
						<tbody>
						<?php foreach ( $keys as $kid => $k ) : ?>
							<tr>
								<td class="shipcove-strong"><?php echo esc_html( $k['label'] ); ?></td>
								<td><span class="shipcove-chip"><code class="shipcove-mono"><?php echo esc_html( $kid ); ?></code><?php echo self::copy_button( $kid, __( 'Copy key ID', 'shipcove-receiver' ), 'shipcove-chip__copy' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span></td>
								<td class="shipcove-nowrap"><?php echo esc_html( self::date( $k['created'] ) ); ?></td>
								<td class="shipcove-nowrap">
									<?php if ( $k['last_used'] ) : ?>
										<span class="shipcove-stack">
											<span><?php echo esc_html( self::date( $k['last_used'] ) ); ?></span>
											<?php if ( '' !== (string) $k['last_ip'] ) : ?>
												<code class="shipcove-mono shipcove-muted"><?php echo esc_html( $k['last_ip'] ); ?></code>
											<?php endif; ?>
										</span>
									<?php else : ?>
										<?php esc_html_e( 'Never', 'shipcove-receiver' ); ?>
									<?php endif; ?>
								</td>
								<td class="shipcove-right">
									<button type="button" class="shipcove-link-danger shipcove-needs-js" data-shipcove-revoke="<?php echo esc_attr( $kid ); ?>" data-shipcove-label="<?php echo esc_attr( $k['label'] ); ?>"><?php esc_html_e( 'Revoke', 'shipcove-receiver' ); ?><span class="screen-reader-text"> <?php echo esc_html( $k['label'] ); ?></span></button>
									<noscript>
										<form method="post" class="shipcove-noscript-revoke">
											<?php wp_nonce_field( 'shipcove_admin' ); ?>
											<input type="hidden" name="shipcove_action" value="revoke_key">
											<input type="hidden" name="shipcove_key" value="<?php echo esc_attr( $kid ); ?>">
											<label><input type="checkbox" required> <?php esc_html_e( 'Sure?', 'shipcove-receiver' ); ?></label>
											<button type="submit" name="submit" class="shipcove-link-danger"><?php esc_html_e( 'Revoke', 'shipcove-receiver' ); ?></button>
										</form>
									</noscript>
								</td>
							</tr>
						<?php endforeach; ?>
						</tbody>
					</table>
				</div>
				<noscript><?php self::render_create_form( 'shipcove-label-noscript' ); ?></noscript>
			<?php else : ?>
				<div class="shipcove-panel shipcove-empty">
					<span class="shipcove-empty__icon"><?php echo self::icon( 'key', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<p class="shipcove-empty__title"><?php esc_html_e( 'No keys yet.', 'shipcove-receiver' ); ?></p>
					<p class="shipcove-empty__text"><?php esc_html_e( 'Create a key to connect the Shipcove app to this site.', 'shipcove-receiver' ); ?></p>
					<?php self::render_create_form( 'shipcove-label-empty' ); ?>
				</div>
			<?php endif; ?>
		</section>
		<?php
	}

	/**
	 * Prints the form that creates an access key.
	 *
	 * @param string $input_id The id for its label field.
	 */
	private static function render_create_form( $input_id ) {
		?>
		<form method="post" class="shipcove-inline-form">
			<?php wp_nonce_field( 'shipcove_admin' ); ?>
			<input type="hidden" name="shipcove_action" value="create_key">
			<label for="<?php echo esc_attr( $input_id ); ?>"><?php esc_html_e( 'Label', 'shipcove-receiver' ); ?></label>
			<input type="text" id="<?php echo esc_attr( $input_id ); ?>" name="shipcove_label" class="shipcove-input" maxlength="80" placeholder="<?php esc_attr_e( 'e.g. Arun’s laptop', 'shipcove-receiver' ); ?>">
			<button type="submit" name="submit" class="button button-primary shipcove-button"><?php esc_html_e( 'Create access key', 'shipcove-receiver' ); ?></button>
		</form>
		<?php
	}

	/**
	 * Prints the deployment history tab.
	 */
	private static function render_jobs() {
		list( $jobs ) = Shipcove_Jobs::page( 1, 20 );
		$statuses     = array(
			'completed' => array( __( 'Completed', 'shipcove-receiver' ), 'success' ),
			'failed'    => array( __( 'Failed', 'shipcove-receiver' ), 'danger' ),
			'cancelled' => array( __( 'Cancelled', 'shipcove-receiver' ), 'neutral' ),
			'applying'  => array( __( 'Running', 'shipcove-receiver' ), 'info' ),
			'uploading' => array( __( 'Uploading', 'shipcove-receiver' ), 'info' ),
			'uploaded'  => array( __( 'Uploaded', 'shipcove-receiver' ), 'info' ),
			'ready'     => array( __( 'Ready', 'shipcove-receiver' ), 'info' ),
		);
		$keep         = self::keep_backups();
		?>
		<section class="shipcove-section" aria-labelledby="shipcove-jobs-title">
			<div class="shipcove-section__head">
				<h2 id="shipcove-jobs-title" class="shipcove-section__title"><?php esc_html_e( 'Recent deployments', 'shipcove-receiver' ); ?></h2>
				<p class="shipcove-section__lead"><?php esc_html_e( 'Publish and rollback jobs the Shipcove app ran on this site, newest first, up to 20.', 'shipcove-receiver' ); ?></p>
			</div>
			<?php if ( $jobs ) : ?>
				<div class="shipcove-panel shipcove-table-wrap">
					<table class="shipcove-table shipcove-table--compact">
						<thead><tr>
							<th scope="col"><?php esc_html_e( 'Started', 'shipcove-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Type', 'shipcove-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Status', 'shipcove-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Message', 'shipcove-receiver' ); ?></th>
							<th scope="col" class="shipcove-right"><?php esc_html_e( 'Backup', 'shipcove-receiver' ); ?></th>
						</tr></thead>
						<tbody>
						<?php foreach ( $jobs as $j ) : ?>
							<?php
							$st     = isset( $statuses[ $j['status'] ] ) ? $statuses[ $j['status'] ] : array( ucfirst( (string) $j['status'] ), 'neutral' );
							$backup = isset( $j['state']['backup'] ) && is_array( $j['state']['backup'] ) ? $j['state']['backup'] : array();
							if ( 'rollback' === $j['kind'] ) {
								$type = self::badge( __( 'Rollback', 'shipcove-receiver' ), 'neutral', 'undo', 'shipcove-badge--square' );
							} else {
								$type = self::badge( __( 'Publish', 'shipcove-receiver' ), 'info', 'upload', 'shipcove-badge--square' );
							}
							if ( empty( $backup['available'] ) ) {
								$kept = '<span class="shipcove-muted">—</span><span class="screen-reader-text">' . esc_html__( 'None', 'shipcove-receiver' ) . '</span>';
							} elseif ( ! empty( $backup['filesAvailable'] ) ) {
								$kept = self::badge( __( 'Kept', 'shipcove-receiver' ), 'neutral', '', 'shipcove-badge--square' );
							} else {
								$kept = self::badge( __( 'Database only', 'shipcove-receiver' ), 'warning', '', 'shipcove-badge--square' );
							}
							?>
							<tr>
								<td class="shipcove-nowrap"><?php echo esc_html( self::date( $j['created_at'] ) ); ?></td>
								<td><?php echo $type; // phpcs:ignore WordPress.Security.EscapeOutput ?></td>
								<td><?php echo self::badge( $st[0], $st[1], '', 'shipcove-badge--square' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></td>
								<td class="shipcove-message"><?php echo esc_html( $j['error'] ? $j['error'] : $j['message'] ); ?></td>
								<td class="shipcove-right"><?php echo $kept; // phpcs:ignore WordPress.Security.EscapeOutput ?></td>
							</tr>
						<?php endforeach; ?>
						</tbody>
					</table>
				</div>
				<p class="shipcove-foot-note">
					<?php echo self::icon( 'info', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
					<span><?php echo esc_html( sprintf( /* translators: %d: number of backups kept. */ _n( 'Roll back from the Shipcove app. The %d most recent backup is kept.', 'Roll back from the Shipcove app. The %d most recent backups are kept.', $keep, 'shipcove-receiver' ), $keep ) ); ?></span>
				</p>
			<?php else : ?>
				<div class="shipcove-panel shipcove-empty">
					<span class="shipcove-empty__icon"><?php echo self::icon( 'upload', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<p class="shipcove-empty__title"><?php esc_html_e( 'No deployments yet.', 'shipcove-receiver' ); ?></p>
					<p class="shipcove-empty__text"><?php esc_html_e( 'Publish from the Shipcove app and each job will show up here.', 'shipcove-receiver' ); ?></p>
				</div>
			<?php endif; ?>
		</section>
		<?php
	}

	/**
	 * Prints the dialog that shows a new key and its connection string, once.
	 *
	 * @param array $new_key array( key id, secret ).
	 */
	private static function render_new_key( $new_key ) {
		$site = Shipcove_Util::normalize_url( home_url() );
		$conn = Shipcove_Keys::connection_string( $site, $new_key[0], $new_key[1] );
		?>
		<div class="shipcove-modal is-open" id="shipcove-newkey-dialog" data-shipcove-locked>
			<div class="shipcove-modal__scrim"></div>
			<div class="shipcove-modal__box shipcove-modal__box--wide" role="dialog" aria-modal="true" aria-labelledby="shipcove-newkey-title" tabindex="-1">
				<div class="shipcove-modal__head">
					<span class="shipcove-tile shipcove-tile--info"><?php echo self::icon( 'key', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<h2 id="shipcove-newkey-title" class="shipcove-modal__title"><?php esc_html_e( 'New access key – copy it now', 'shipcove-receiver' ); ?></h2>
				</div>
				<div class="shipcove-callout shipcove-callout--warning"><?php echo self::icon( 'alert', 18 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><strong><?php esc_html_e( 'The secret is shown only once.', 'shipcove-receiver' ); ?></strong></div>
				<p class="shipcove-modal__text"><?php esc_html_e( 'Paste the connection string into the Shipcove app (or the three values separately).', 'shipcove-receiver' ); ?></p>
				<label class="shipcove-field-label" for="shipcove-conn"><?php esc_html_e( 'Connection string', 'shipcove-receiver' ); ?></label>
				<textarea id="shipcove-conn" class="shipcove-conn shipcove-mono" readonly rows="3" data-shipcove-select><?php echo esc_textarea( $conn ); ?></textarea>
				<button type="button" class="button button-primary shipcove-button shipcove-needs-js" data-shipcove-copy="<?php echo esc_attr( $conn ); ?>"><?php echo self::icon( 'copy', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'Copy connection string', 'shipcove-receiver' ); ?></button>
				<dl class="shipcove-values">
					<div class="shipcove-values__row">
						<dt><?php esc_html_e( 'Site URL', 'shipcove-receiver' ); ?></dt>
						<dd class="shipcove-values__value"><code class="shipcove-mono"><?php echo esc_html( $site ); ?></code></dd>
						<dd class="shipcove-values__actions"><?php echo self::copy_button( $site, __( 'Copy site URL', 'shipcove-receiver' ), 'shipcove-square-button shipcove-needs-js' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
					</div>
					<div class="shipcove-values__row">
						<dt><?php esc_html_e( 'Key ID', 'shipcove-receiver' ); ?></dt>
						<dd class="shipcove-values__value"><code class="shipcove-mono"><?php echo esc_html( $new_key[0] ); ?></code></dd>
						<dd class="shipcove-values__actions"><?php echo self::copy_button( $new_key[0], __( 'Copy key ID', 'shipcove-receiver' ), 'shipcove-square-button shipcove-needs-js' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
					</div>
					<div class="shipcove-values__row">
						<dt><?php esc_html_e( 'Secret', 'shipcove-receiver' ); ?></dt>
						<dd class="shipcove-values__value"><code class="shipcove-mono shipcove-secret" data-shipcove-secret="<?php echo esc_attr( $new_key[1] ); ?>"><span class="shipcove-js-only" aria-hidden="true"><?php echo esc_html( str_repeat( '•', 24 ) ); ?></span><noscript><?php echo esc_html( $new_key[1] ); ?></noscript></code></dd>
						<dd class="shipcove-values__actions">
							<button type="button" class="shipcove-square-button shipcove-needs-js" data-shipcove-reveal aria-pressed="false" aria-label="<?php esc_attr_e( 'Show secret', 'shipcove-receiver' ); ?>" title="<?php esc_attr_e( 'Show secret', 'shipcove-receiver' ); ?>"><span class="shipcove-reveal-show"><?php echo self::icon( 'eye', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span><span class="shipcove-reveal-hide"><?php echo self::icon( 'eye-off', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span></button>
							<?php echo self::copy_button( $new_key[1], __( 'Copy secret', 'shipcove-receiver' ), 'shipcove-square-button shipcove-needs-js' ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
						</dd>
					</div>
				</dl>
				<div class="shipcove-modal__foot shipcove-modal__foot--split">
					<label class="shipcove-check-label"><input type="checkbox" data-shipcove-ack> <?php esc_html_e( 'I’ve copied the secret', 'shipcove-receiver' ); ?></label>
					<a class="button shipcove-button" href="<?php echo esc_url( self::tab_url( 'keys' ) ); ?>" data-shipcove-done><?php esc_html_e( 'Done', 'shipcove-receiver' ); ?></a>
				</div>
			</div>
		</div>
		<?php
	}

	/**
	 * Prints the dialog that creates an access key.
	 */
	private static function render_create_dialog() {
		?>
		<div class="shipcove-modal" id="shipcove-create-dialog" hidden>
			<div class="shipcove-modal__scrim" data-shipcove-close></div>
			<div class="shipcove-modal__box" role="dialog" aria-modal="true" aria-labelledby="shipcove-create-title" tabindex="-1">
				<form method="post">
					<?php wp_nonce_field( 'shipcove_admin' ); ?>
					<input type="hidden" name="shipcove_action" value="create_key">
					<div class="shipcove-modal__head">
						<span class="shipcove-tile shipcove-tile--info"><?php echo self::icon( 'key', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
						<h2 id="shipcove-create-title" class="shipcove-modal__title"><?php esc_html_e( 'Create access key', 'shipcove-receiver' ); ?></h2>
					</div>
					<p class="shipcove-modal__text"><?php esc_html_e( 'Name the computer that will publish with this key, so you can tell the keys apart later.', 'shipcove-receiver' ); ?></p>
					<label class="shipcove-field-label" for="shipcove-label"><?php esc_html_e( 'Label', 'shipcove-receiver' ); ?></label>
					<input type="text" id="shipcove-label" name="shipcove_label" class="shipcove-input shipcove-input--full" maxlength="80" placeholder="<?php esc_attr_e( 'e.g. Arun’s laptop', 'shipcove-receiver' ); ?>">
					<div class="shipcove-modal__foot">
						<button type="button" class="button shipcove-button shipcove-button-outline" data-shipcove-close><?php esc_html_e( 'Cancel', 'shipcove-receiver' ); ?></button>
						<button type="submit" name="submit" class="button button-primary shipcove-button"><?php esc_html_e( 'Create access key', 'shipcove-receiver' ); ?></button>
					</div>
				</form>
			</div>
		</div>
		<?php
	}

	/**
	 * Prints the dialog that confirms revoking a key.
	 */
	private static function render_revoke_dialog() {
		?>
		<div class="shipcove-modal" id="shipcove-revoke-dialog" hidden>
			<div class="shipcove-modal__scrim" data-shipcove-close></div>
			<div class="shipcove-modal__box shipcove-modal__box--narrow" role="alertdialog" aria-modal="true" aria-labelledby="shipcove-revoke-title" aria-describedby="shipcove-revoke-text" tabindex="-1">
				<form method="post">
					<?php wp_nonce_field( 'shipcove_admin' ); ?>
					<input type="hidden" name="shipcove_action" value="revoke_key">
					<input type="hidden" name="shipcove_key" value="" data-shipcove-revoke-key>
					<div class="shipcove-modal__head">
						<span class="shipcove-tile shipcove-tile--danger"><?php echo self::icon( 'alert', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
						<h2 id="shipcove-revoke-title" class="shipcove-modal__title" data-shipcove-revoke-title><?php esc_html_e( 'Revoke this key?', 'shipcove-receiver' ); ?></h2>
					</div>
					<p id="shipcove-revoke-text" class="shipcove-modal__text"><?php esc_html_e( 'The Shipcove app on that computer can no longer publish to this site. You can create a new key at any time.', 'shipcove-receiver' ); ?></p>
					<div class="shipcove-modal__foot">
						<button type="button" class="button shipcove-button shipcove-button-outline" data-shipcove-close><?php esc_html_e( 'Cancel', 'shipcove-receiver' ); ?></button>
						<button type="submit" name="submit" class="button shipcove-button shipcove-button-danger"><?php esc_html_e( 'Revoke key', 'shipcove-receiver' ); ?></button>
					</div>
				</form>
			</div>
		</div>
		<?php
	}
}
