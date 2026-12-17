<?php
/**
 * Settings → WPShip: server checks, how to connect the app, maintenance mode,
 * access keys and recent deployments, on four tabs under a centred header
 * like WordPress's own Site Health screen (the Studio frame redesign,
 * concept A). The tabs are plain links, so the page works without
 * JavaScript. Styles and behaviour live in assets/admin.css and
 * assets/admin.js, loaded on this screen only.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WPShip_Admin {

	const SLUG = 'wpship-receiver';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_notices', array( __CLASS__, 'maintenance_notice' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
		add_filter( 'plugin_action_links_' . plugin_basename( WPSHIP_RECEIVER_FILE ), array( __CLASS__, 'links' ) );
	}

	public static function page_url() {
		return admin_url( 'options-general.php?page=' . self::SLUG );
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
			return; // The settings page shows its own banner and button.
		}
		echo '<div class="notice notice-warning"><p><strong>' . esc_html__( 'WPShip maintenance mode is on.', 'wpship-receiver' ) . '</strong> '
			. esc_html__( 'Visitors see the maintenance page. As an administrator you can still use the site.', 'wpship-receiver' ) . ' '
			. '<a href="' . esc_url( self::page_url() ) . '">' . esc_html__( 'Turn it off under Settings › WPShip', 'wpship-receiver' ) . '</a></p></div>';
	}

	public static function links( $links ) {
		array_unshift( $links, '<a href="' . esc_url( self::page_url() ) . '">' . esc_html__( 'Settings', 'wpship-receiver' ) . '</a>' );
		return $links;
	}

	public static function menu() {
		add_options_page( 'WPShip', 'WPShip', 'manage_options', self::SLUG, array( __CLASS__, 'page' ) );
	}

	public static function assets( $hook ) {
		if ( 'settings_page_' . self::SLUG !== $hook ) {
			return;
		}
		$base = plugins_url( 'assets/', WPSHIP_RECEIVER_FILE );
		wp_enqueue_style( 'wpship-admin', $base . 'admin.css', array(), WPSHIP_RECEIVER_VERSION );
		wp_enqueue_script( 'wpship-admin', $base . 'admin.js', array(), WPSHIP_RECEIVER_VERSION, true );
		wp_localize_script(
			'wpship-admin',
			'wpshipAdmin',
			array(
				'copied'      => __( 'Copied', 'wpship-receiver' ),
				'copyFailed'  => __( 'Could not copy. Select the text and press Ctrl+C.', 'wpship-receiver' ),
				'show'        => __( 'Show secret', 'wpship-receiver' ),
				'hide'        => __( 'Hide secret', 'wpship-receiver' ),
				/* translators: %s: the access key's label. */
				'revokeTitle' => __( 'Revoke %s?', 'wpship-receiver' ),
				// Where the address bar goes after a new key is shown, so a reload doesn't post again.
				'pageUrl'     => self::tab_url( 'keys' ),
			)
		);
	}

	/** How many backups are kept (the runner deletes older ones). */
	private static function keep_backups() {
		return defined( 'WPSHIP_KEEP_BACKUPS' ) ? max( 1, (int) WPSHIP_KEEP_BACKUPS ) : 3;
	}

	/**
	 * The WPShip logo (brand/wpship-logo.svg in the repository) as inline SVG,
	 * so the page needs no image file.
	 */
	public static function logo( $size = 36 ) {
		$size = (int) $size;
		return '<svg class="wpship-logo__svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="' . $size . '" height="' . $size . '" aria-hidden="true" focusable="false">'
			. '<defs><linearGradient id="wpship-logo-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#6366f1"/><stop offset="1" stop-color="#4338ca"/></linearGradient></defs>'
			. '<rect width="512" height="512" rx="116" fill="url(#wpship-logo-bg)"/>'
			. '<path d="M242 84Q156 170 132 292H242Z" fill="#fff" fill-opacity=".78"/>'
			. '<path d="M270 84Q356 170 380 292H270Z" fill="#fff"/>'
			. '<path d="M96 322H416L380 398Q372 414 354 414H158Q140 414 132 398Z" fill="#fff"/>'
			. '</svg>';
	}

	/**
	 * The WPShip boat mark (brand/wpship-mark.svg) in the accent colour, the
	 * same drawing the maintenance page uses.
	 */
	public static function mark( $size = 36 ) {
		$size = (int) $size;
		return '<svg class="wpship-mark" viewBox="80 70 352 360" width="' . $size . '" height="' . $size . '" aria-hidden="true" focusable="false">'
			. '<path fill="currentColor" opacity=".78" d="M242 84Q156 170 132 292H242Z"/>'
			. '<path fill="currentColor" d="M270 84Q356 170 380 292H270Z"/>'
			. '<path fill="currentColor" d="M96 322H416L380 398Q372 414 354 414H158Q140 414 132 398Z"/>'
			. '</svg>';
	}

	/**
	 * A Lucide icon (ISC licence, lucide.dev) as inline SVG. Only the shapes
	 * this page uses.
	 */
	public static function icon( $name, $size = 16 ) {
		$shapes = array(
			'check'    => '<path d="M20 6 9 17l-5-5"/>',
			'alert'    => '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
			'copy'     => '<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>',
			'plus'     => '<path d="M5 12h14"/><path d="M12 5v14"/>',
			'key'      => '<path d="M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z"/><circle cx="16.5" cy="7.5" r=".5" fill="currentColor"/>',
			'upload'   => '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m17 8-5-5-5 5"/><path d="M12 3v12"/>',
			'undo'     => '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 5.5 5.5a5.5 5.5 0 0 1-5.5 5.5H11"/>',
			'info'     => '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
			'eye'      => '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
			'eye-off'  => '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
			'wrench'   => '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
		);
		if ( ! isset( $shapes[ $name ] ) ) {
			return '';
		}
		return '<svg class="wpship-icon" width="' . (int) $size . '" height="' . (int) $size . '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">' . $shapes[ $name ] . '</svg>';
	}

	/**
	 * The server checks. Each one is an array with ok, text and hint; the hint
	 * says what to do and is only shown when the check fails. The data folder
	 * check is shown as the Data folder row while it passes.
	 *
	 * @return array
	 */
	public static function checks() {
		$out   = array();
		$https = 0 === strpos( home_url(), 'https://' );
		$out[] = array(
			'id'   => 'https',
			'ok'   => $https,
			'text' => $https ? __( 'The site address uses HTTPS.', 'wpship-receiver' ) : __( 'The site address does not use HTTPS.', 'wpship-receiver' ),
			'hint' => __( 'WPShip refuses to publish without HTTPS. Turn on a certificate in your hosting control panel (Plesk: SSL/TLS Certificates, cPanel: SSL/TLS Status), then change both addresses under Settings › General to https://.', 'wpship-receiver' ),
		);
		$zip   = class_exists( 'ZipArchive' );
		$out[] = array(
			'id'   => 'zip',
			'ok'   => $zip,
			'text' => $zip ? __( 'PHP zip extension is available.', 'wpship-receiver' ) : __( 'PHP zip extension is missing.', 'wpship-receiver' ),
			'hint' => __( 'Turn on the PHP zip extension in your hosting control panel’s PHP settings, or ask your host to enable it.', 'wpship-receiver' ),
		);
		$single = ! is_multisite();
		$out[]  = array(
			'id'   => 'single',
			'ok'   => $single,
			'text' => $single ? __( 'Single site.', 'wpship-receiver' ) : __( 'This is a multisite network.', 'wpship-receiver' ),
			'hint' => __( 'WPShip can only publish to a single WordPress site, not to a multisite network.', 'wpship-receiver' ),
		);
		$writable = is_writable( WP_CONTENT_DIR );
		$out[]    = array(
			'id'   => 'writable',
			'ok'   => $writable,
			'text' => $writable ? __( 'wp-content is writable.', 'wpship-receiver' ) : __( 'wp-content is not writable.', 'wpship-receiver' ),
			'hint' => __( 'PHP must be able to write to wp-content. Check the folder’s permissions in your hosting control panel’s file manager, or ask your host.', 'wpship-receiver' ),
		);
		$guard = is_file( WPMU_PLUGIN_DIR . '/' . WPShip_Maintenance::GUARD );
		$out[] = array(
			'id'   => 'guard',
			'ok'   => $guard,
			'text' => $guard ? __( 'Maintenance guard (must-use plugin) is installed.', 'wpship-receiver' ) : __( 'Maintenance guard (must-use plugin) is not installed.', 'wpship-receiver' ),
			'hint' => __( 'WPShip could not write it to wp-content/mu-plugins, so maintenance mode is less reliable. Make that folder writable, then reload this page.', 'wpship-receiver' ),
		);
		try {
			WPShip_Storage::data_dir();
			$out[] = array(
				'id'     => 'data',
				'ok'     => true,
				'text'   => __( 'A folder for packages and backups is ready.', 'wpship-receiver' ),
				'hint'   => '',
				'hidden' => true,
			);
		} catch ( Throwable $e ) {
			$out[] = array(
				'id'   => 'data',
				'ok'   => false,
				'text' => __( 'There is no folder for packages and backups.', 'wpship-receiver' ),
				'hint' => $e->getMessage(),
			);
		}
		return $out;
	}

	/** @return array List of array( label, value ). */
	private static function limits() {
		$free = WPShip_Storage::disk_free();
		$l    = WPShip_REST::limits();
		return array(
			array( __( 'Free disk space', 'wpship-receiver' ), null === $free ? __( 'Unknown', 'wpship-receiver' ) : WPShip_Util::human_bytes( $free ) ),
			array( __( 'Upload chunk size', 'wpship-receiver' ), WPShip_Util::human_bytes( $l['chunkSize'] ) ),
			array( __( 'Step time', 'wpship-receiver' ), $l['stepSeconds'] . ' s' ),
			array( 'post_max_size', '' !== $l['php']['post_max_size'] ? $l['php']['post_max_size'] : '—' ),
			array( 'memory_limit', '' !== $l['php']['memory_limit'] ? $l['php']['memory_limit'] : '—' ),
		);
	}

	private static function badge( $text, $tone, $icon = '', $extra = '' ) {
		return '<span class="wpship-badge wpship-badge--' . esc_attr( $tone ) . ( $extra ? ' ' . esc_attr( $extra ) : '' ) . '">' . ( $icon ? self::icon( $icon, 14 ) : '' ) . esc_html( $text ) . '</span>';
	}

	private static function copy_button( $text, $label, $class = 'wpship-icon-button' ) {
		return '<button type="button" class="' . esc_attr( $class ) . '" data-wpship-copy="' . esc_attr( $text ) . '" aria-label="' . esc_attr( $label ) . '" title="' . esc_attr( $label ) . '">' . self::icon( 'copy', 16 ) . '</button>';
	}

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
		if ( ! isset( $_POST['wpship_action'] ) ) {
			return array( null, null, null );
		}
		check_admin_referer( 'wpship_admin' );
		$new_key = null;
		$notice  = null;
		$tab     = null;
		$action  = sanitize_key( wp_unslash( $_POST['wpship_action'] ) );
		if ( 'create_key' === $action ) {
			$label   = isset( $_POST['wpship_label'] ) ? sanitize_text_field( wp_unslash( $_POST['wpship_label'] ) ) : '';
			$new_key = WPShip_Keys::create( '' !== $label ? $label : 'WPShip app' );
			$tab     = 'keys';
		} elseif ( 'revoke_key' === $action && isset( $_POST['wpship_key'] ) ) {
			$done   = WPShip_Keys::revoke( sanitize_text_field( wp_unslash( $_POST['wpship_key'] ) ) );
			$notice = array( 'plain', $done ? __( 'Key revoked.', 'wpship-receiver' ) : __( 'That key was already revoked.', 'wpship-receiver' ) );
			$tab    = 'keys';
		} elseif ( 'maintenance_off' === $action ) {
			WPShip_Maintenance::disable();
			$notice = array( 'success', __( 'Maintenance mode turned off.', 'wpship-receiver' ) );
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
			'status'      => __( 'Status', 'wpship-receiver' ),
			'keys'        => __( 'Access keys', 'wpship-receiver' ),
			'maintenance' => __( 'Maintenance', 'wpship-receiver' ),
			'deployments' => __( 'Deployments', 'wpship-receiver' ),
		);
	}

	public static function tab_url( $tab ) {
		return 'status' === $tab ? self::page_url() : add_query_arg( 'tab', $tab, self::page_url() );
	}

	private static function current_tab() {
		$tab = isset( $_GET['tab'] ) ? sanitize_key( wp_unslash( $_GET['tab'] ) ) : ''; // phpcs:ignore WordPress.Security.NonceVerification.Recommended
		return array_key_exists( $tab, self::tabs() ) ? $tab : 'status';
	}

	public static function page() {
		if ( ! current_user_can( 'manage_options' ) ) {
			wp_die( esc_html__( 'Not allowed.', 'wpship-receiver' ) );
		}
		list( $new_key, $notice, $after_post ) = self::handle_post();
		$tab                                    = $after_post ? $after_post : self::current_tab();

		$checks   = self::checks();
		$problems = 0;
		foreach ( $checks as $c ) {
			if ( ! $c['ok'] ) {
				$problems++;
			}
		}
		$maint = WPShip_Maintenance::is_on();
		?>
		<div class="wpship-admin">
			<div class="wpship-band">
				<div class="wpship-band__title">
					<span class="wpship-logo"><?php echo self::logo( 32 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<h1 class="wpship-title"><?php esc_html_e( 'WPShip Receiver', 'wpship-receiver' ); ?></h1>
				</div>
				<div class="wpship-band__status">
					<?php
					if ( 0 === $problems ) {
						echo self::badge( __( 'Ready to receive deployments', 'wpship-receiver' ), 'success', 'check' ); // phpcs:ignore WordPress.Security.EscapeOutput
					} else {
						/* translators: %d: number of failed server checks. */
						echo self::badge( sprintf( _n( '%d problem to fix', '%d problems to fix', $problems, 'wpship-receiver' ), $problems ), 'warning', 'alert' ); // phpcs:ignore WordPress.Security.EscapeOutput
					}
					?>
				</div>
				<nav class="wpship-tabs" aria-label="<?php esc_attr_e( 'WPShip settings', 'wpship-receiver' ); ?>">
					<?php foreach ( self::tabs() as $slug => $label ) : ?>
						<a class="wpship-tab<?php echo $slug === $tab ? ' is-current' : ''; ?>" href="<?php echo esc_url( self::tab_url( $slug ) ); ?>"<?php echo $slug === $tab ? ' aria-current="page"' : ''; ?>>
							<?php echo esc_html( $label ); ?>
							<?php if ( ( 'status' === $slug && $problems ) || ( 'maintenance' === $slug && $maint ) ) : ?>
								<span class="wpship-tab__dot" aria-hidden="true"></span>
							<?php endif; ?>
						</a>
					<?php endforeach; ?>
				</nav>
			</div>

			<div class="wrap wpship-body">
				<hr class="wp-header-end">
				<?php
				if ( $notice ) {
					self::render_notice( $notice );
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
				<div class="screen-reader-text" aria-live="polite" data-wpship-live></div>
			</div>
		</div>
		<?php
	}

	private static function render_notice( $notice ) {
		if ( 'success' === $notice[0] ) {
			echo '<div class="wpship-banner wpship-banner--success" role="status">' . self::icon( 'check', 18 ) . '<p class="wpship-banner__title">' . esc_html( $notice[1] ) . '</p></div>'; // phpcs:ignore WordPress.Security.EscapeOutput
			return;
		}
		echo '<div class="notice notice-success is-dismissible wpship-notice"><p>' . esc_html( $notice[1] ) . '</p></div>';
	}

	private static function render_maintenance_banner() {
		?>
		<div class="wpship-banner wpship-banner--warning" role="status">
			<?php echo self::icon( 'wrench', 18 ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
			<div class="wpship-banner__body">
				<p class="wpship-banner__title"><?php esc_html_e( 'Maintenance mode is on', 'wpship-receiver' ); ?></p>
				<p><?php esc_html_e( 'Visitors see a holding page while WPShip switches the site over. It turns off by itself when the job finishes, or after 30 minutes at most.', 'wpship-receiver' ); ?></p>
			</div>
			<form method="post" class="wpship-banner__action">
				<?php wp_nonce_field( 'wpship_admin' ); ?>
				<input type="hidden" name="wpship_action" value="maintenance_off">
				<button type="submit" name="submit" class="button wpship-button wpship-button-outline"><?php esc_html_e( 'Turn off maintenance mode now', 'wpship-receiver' ); ?></button>
			</form>
		</div>
		<?php
	}

	private static function render_checks( $checks, $problems ) {
		try {
			$dir = WPShip_Storage::data_dir();
		} catch ( Throwable $e ) {
			$dir = '';
		}
		$api = rest_url( 'wpship/v1/status' );
		// Count the rows on screen: the data folder check is only listed when it fails.
		$shown = 0;
		foreach ( $checks as $c ) {
			if ( empty( $c['hidden'] ) ) {
				$shown++;
			}
		}
		$passed = $shown - $problems;
		if ( $problems ) {
			/* translators: 1: checks passed, 2: all checks. */
			$lead = sprintf( __( '%1$d of %2$d checks passed. Fix what is marked below, then reload this page.', 'wpship-receiver' ), $passed, $shown );
		} else {
			/* translators: %d: number of server checks. */
			$lead = sprintf( __( 'All %d checks passed. This site can receive deployments from the WPShip app.', 'wpship-receiver' ), $passed );
		}
		?>
		<p class="wpship-lede"><?php esc_html_e( 'This plugin lets the WPShip desktop app publish a WordPress Studio site to this server over HTTPS. Each deployment backs up this site first and can be rolled back from the app.', 'wpship-receiver' ); ?></p>

		<section class="wpship-section" aria-labelledby="wpship-checks-title">
			<div class="wpship-section__head">
				<h2 id="wpship-checks-title" class="wpship-section__title"><?php esc_html_e( 'Server checks', 'wpship-receiver' ); ?></h2>
				<p class="wpship-section__lead"><?php echo esc_html( $lead ); ?></p>
			</div>
			<ul class="wpship-panel wpship-checklist">
				<?php
				foreach ( $checks as $c ) {
					if ( ! empty( $c['hidden'] ) ) {
						continue;
					}
					if ( $c['ok'] ) {
						echo '<li class="wpship-check">' . self::icon( 'check', 16 ) . '<span>' . esc_html( $c['text'] ) . '</span></li>'; // phpcs:ignore WordPress.Security.EscapeOutput
						continue;
					}
					echo '<li class="wpship-check wpship-check--fail">' . self::icon( 'alert', 16 ) . '<span><strong>' . esc_html( $c['text'] ) . '</strong>' // phpcs:ignore WordPress.Security.EscapeOutput
						. ( '' !== $c['hint'] ? '<span class="wpship-check__hint">' . esc_html( $c['hint'] ) . '</span>' : '' ) . '</span></li>';
				}
				?>
			</ul>
		</section>

		<section class="wpship-section" aria-labelledby="wpship-limits-title">
			<div class="wpship-section__head">
				<h2 id="wpship-limits-title" class="wpship-section__title"><?php esc_html_e( 'Server limits', 'wpship-receiver' ); ?></h2>
			</div>
			<dl class="wpship-panel wpship-limits">
				<?php foreach ( self::limits() as $lim ) : ?>
					<div class="wpship-limit"><dt><?php echo esc_html( $lim[0] ); ?></dt><dd><?php echo esc_html( $lim[1] ); ?></dd></div>
				<?php endforeach; ?>
			</dl>
			<dl class="wpship-panel wpship-kv">
				<div class="wpship-kv__row">
					<dt><?php esc_html_e( 'Data folder', 'wpship-receiver' ); ?></dt>
					<?php if ( '' !== $dir ) : ?>
						<dd><code class="wpship-mono wpship-ellipsis" title="<?php echo esc_attr( $dir ); ?>"><?php echo esc_html( $dir ); ?></code><?php echo self::copy_button( $dir, __( 'Copy data folder', 'wpship-receiver' ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
					<?php else : ?>
						<dd><span class="wpship-muted"><?php esc_html_e( 'Not available yet. See the problem above.', 'wpship-receiver' ); ?></span></dd>
					<?php endif; ?>
				</div>
				<div class="wpship-kv__row">
					<dt><?php esc_html_e( 'API address', 'wpship-receiver' ); ?></dt>
					<dd><code class="wpship-mono wpship-ellipsis" title="<?php echo esc_attr( $api ); ?>"><?php echo esc_html( $api ); ?></code><?php echo self::copy_button( $api, __( 'Copy API address', 'wpship-receiver' ) ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
				</div>
			</dl>
		</section>
		<?php
	}

	private static function render_connect() {
		$steps = array(
			__( 'Create an access key on the Access keys tab', 'wpship-receiver' ),
			__( 'Copy the connection string', 'wpship-receiver' ),
			__( 'In WPShip, open Target hosts › Add target and paste it', 'wpship-receiver' ),
		);
		?>
		<section class="wpship-section" aria-labelledby="wpship-connect-title">
			<div class="wpship-section__head">
				<h2 id="wpship-connect-title" class="wpship-section__title"><?php esc_html_e( 'Connect the WPShip app', 'wpship-receiver' ); ?></h2>
			</div>
			<div class="wpship-panel wpship-connect">
				<ol class="wpship-steps">
					<?php foreach ( $steps as $i => $s ) : ?>
						<li><span class="wpship-step-num" aria-hidden="true"><?php echo (int) ( $i + 1 ); ?></span><span><?php echo esc_html( $s ); ?></span></li>
					<?php endforeach; ?>
				</ol>
				<a class="button wpship-button wpship-button-outline" href="<?php echo esc_url( self::tab_url( 'keys' ) ); ?>"><?php echo self::icon( 'key', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'Go to access keys', 'wpship-receiver' ); ?></a>
			</div>
		</section>
		<?php
	}

	private static function render_maintenance_tab( $on ) {
		?>
		<section class="wpship-section" aria-labelledby="wpship-maint-title">
			<div class="wpship-section__head">
				<div class="wpship-section__title-row">
					<h2 id="wpship-maint-title" class="wpship-section__title"><?php esc_html_e( 'Maintenance mode', 'wpship-receiver' ); ?></h2>
					<?php
					if ( $on ) {
						$since = WPShip_Maintenance::started_at();
						$fmt   = wp_date( 'Y-m-d', $since ) === wp_date( 'Y-m-d' ) ? 'H:i' : 'Y-m-d H:i';
						/* translators: %s: when maintenance mode was turned on. */
						echo self::badge( sprintf( __( 'On since %s', 'wpship-receiver' ), wp_date( $fmt, $since ) ), 'warning', '', 'wpship-badge--dot' ); // phpcs:ignore WordPress.Security.EscapeOutput
					} else {
						echo self::badge( __( 'Off', 'wpship-receiver' ), 'neutral' ); // phpcs:ignore WordPress.Security.EscapeOutput
					}
					?>
				</div>
				<p class="wpship-section__lead"><?php esc_html_e( 'WPShip turns this on only while it switches the site over, and never for more than 30 minutes.', 'wpship-receiver' ); ?></p>
			</div>
			<ul class="wpship-panel wpship-rows">
				<li><?php echo self::icon( 'info', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><span><?php esc_html_e( 'Logged-in administrators can still use the site and the dashboard.', 'wpship-receiver' ); ?></span></li>
				<li><?php echo self::icon( 'info', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><span><?php esc_html_e( 'Visitors get the page below, with a status that tells search engines to come back later.', 'wpship-receiver' ); ?></span></li>
			</ul>
		</section>

		<section class="wpship-section" aria-labelledby="wpship-visitor-title">
			<div class="wpship-section__head">
				<h2 id="wpship-visitor-title" class="wpship-section__title"><?php esc_html_e( 'What visitors see', 'wpship-receiver' ); ?></h2>
			</div>
			<div class="wpship-panel wpship-preview" aria-hidden="true">
				<?php echo self::mark( 36 ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
				<p class="wpship-preview__title"><?php esc_html_e( 'We are updating this site.', 'wpship-receiver' ); ?></p>
				<p class="wpship-preview__text"><?php esc_html_e( 'It will be back in a few minutes. Thank you for your patience.', 'wpship-receiver' ); ?></p>
			</div>
		</section>
		<?php
	}

	private static function render_keys() {
		$keys = WPShip_Keys::all();
		$n    = count( $keys );
		?>
		<section class="wpship-section" aria-labelledby="wpship-keys-title">
			<div class="wpship-section__head wpship-section__head--row">
				<div>
					<div class="wpship-section__title-row">
						<h2 id="wpship-keys-title" class="wpship-section__title"><?php esc_html_e( 'Access keys', 'wpship-receiver' ); ?></h2>
						<?php
						if ( $n ) {
							/* translators: %d: number of access keys. */
							echo self::badge( sprintf( _n( '%d key', '%d keys', $n, 'wpship-receiver' ), $n ), 'neutral', '', 'wpship-badge--square' ); // phpcs:ignore WordPress.Security.EscapeOutput
						}
						?>
					</div>
					<p class="wpship-section__lead"><?php esc_html_e( 'Each computer that publishes to this site with WPShip needs its own key.', 'wpship-receiver' ); ?></p>
				</div>
				<?php if ( $n ) : ?>
					<button type="button" class="button button-primary wpship-button wpship-needs-js" data-wpship-open="wpship-create-dialog"><?php echo self::icon( 'plus', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'Create access key', 'wpship-receiver' ); ?></button>
				<?php endif; ?>
			</div>
			<?php if ( $n ) : ?>
				<div class="wpship-panel wpship-table-wrap">
					<table class="wpship-table">
						<thead><tr>
							<th scope="col"><?php esc_html_e( 'Label', 'wpship-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Key ID', 'wpship-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Created', 'wpship-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Last used', 'wpship-receiver' ); ?></th>
							<th scope="col"><span class="screen-reader-text"><?php esc_html_e( 'Actions', 'wpship-receiver' ); ?></span></th>
						</tr></thead>
						<tbody>
						<?php foreach ( $keys as $kid => $k ) : ?>
							<tr>
								<td class="wpship-strong"><?php echo esc_html( $k['label'] ); ?></td>
								<td><span class="wpship-chip"><code class="wpship-mono"><?php echo esc_html( $kid ); ?></code><?php echo self::copy_button( $kid, __( 'Copy key ID', 'wpship-receiver' ), 'wpship-chip__copy' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span></td>
								<td class="wpship-nowrap"><?php echo esc_html( self::date( $k['created'] ) ); ?></td>
								<td class="wpship-nowrap">
									<?php if ( $k['last_used'] ) : ?>
										<span class="wpship-stack"><span><?php echo esc_html( self::date( $k['last_used'] ) ); ?></span><?php if ( '' !== (string) $k['last_ip'] ) : ?><code class="wpship-mono wpship-muted"><?php echo esc_html( $k['last_ip'] ); ?></code><?php endif; ?></span>
									<?php else : ?>
										<?php esc_html_e( 'Never', 'wpship-receiver' ); ?>
									<?php endif; ?>
								</td>
								<td class="wpship-right">
									<button type="button" class="wpship-link-danger wpship-needs-js" data-wpship-revoke="<?php echo esc_attr( $kid ); ?>" data-wpship-label="<?php echo esc_attr( $k['label'] ); ?>"><?php esc_html_e( 'Revoke', 'wpship-receiver' ); ?><span class="screen-reader-text"> <?php echo esc_html( $k['label'] ); ?></span></button>
									<noscript>
										<form method="post" class="wpship-noscript-revoke">
											<?php wp_nonce_field( 'wpship_admin' ); ?>
											<input type="hidden" name="wpship_action" value="revoke_key">
											<input type="hidden" name="wpship_key" value="<?php echo esc_attr( $kid ); ?>">
											<label><input type="checkbox" required> <?php esc_html_e( 'Sure?', 'wpship-receiver' ); ?></label>
											<button type="submit" name="submit" class="wpship-link-danger"><?php esc_html_e( 'Revoke', 'wpship-receiver' ); ?></button>
										</form>
									</noscript>
								</td>
							</tr>
						<?php endforeach; ?>
						</tbody>
					</table>
				</div>
				<noscript><?php self::render_create_form( 'wpship-label-noscript' ); ?></noscript>
			<?php else : ?>
				<div class="wpship-panel wpship-empty">
					<span class="wpship-empty__icon"><?php echo self::icon( 'key', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<p class="wpship-empty__title"><?php esc_html_e( 'No keys yet.', 'wpship-receiver' ); ?></p>
					<p class="wpship-empty__text"><?php esc_html_e( 'Create a key to connect the WPShip app to this site.', 'wpship-receiver' ); ?></p>
					<?php self::render_create_form( 'wpship-label-empty' ); ?>
				</div>
			<?php endif; ?>
		</section>
		<?php
	}

	private static function render_create_form( $input_id ) {
		?>
		<form method="post" class="wpship-inline-form">
			<?php wp_nonce_field( 'wpship_admin' ); ?>
			<input type="hidden" name="wpship_action" value="create_key">
			<label for="<?php echo esc_attr( $input_id ); ?>"><?php esc_html_e( 'Label', 'wpship-receiver' ); ?></label>
			<input type="text" id="<?php echo esc_attr( $input_id ); ?>" name="wpship_label" class="wpship-input" maxlength="80" placeholder="<?php esc_attr_e( 'e.g. Arun’s laptop', 'wpship-receiver' ); ?>">
			<button type="submit" name="submit" class="button button-primary wpship-button"><?php esc_html_e( 'Create access key', 'wpship-receiver' ); ?></button>
		</form>
		<?php
	}

	private static function render_jobs() {
		list( $jobs ) = WPShip_Jobs::page( 1, 20 );
		$statuses     = array(
			'completed' => array( __( 'Completed', 'wpship-receiver' ), 'success' ),
			'failed'    => array( __( 'Failed', 'wpship-receiver' ), 'danger' ),
			'cancelled' => array( __( 'Cancelled', 'wpship-receiver' ), 'neutral' ),
			'applying'  => array( __( 'Running', 'wpship-receiver' ), 'info' ),
			'uploading' => array( __( 'Uploading', 'wpship-receiver' ), 'info' ),
			'uploaded'  => array( __( 'Uploaded', 'wpship-receiver' ), 'info' ),
			'ready'     => array( __( 'Ready', 'wpship-receiver' ), 'info' ),
		);
		$keep         = self::keep_backups();
		?>
		<section class="wpship-section" aria-labelledby="wpship-jobs-title">
			<div class="wpship-section__head">
				<h2 id="wpship-jobs-title" class="wpship-section__title"><?php esc_html_e( 'Recent deployments', 'wpship-receiver' ); ?></h2>
				<p class="wpship-section__lead"><?php esc_html_e( 'Publish and rollback jobs the WPShip app ran on this site, newest first, up to 20.', 'wpship-receiver' ); ?></p>
			</div>
			<?php if ( $jobs ) : ?>
				<div class="wpship-panel wpship-table-wrap">
					<table class="wpship-table wpship-table--compact">
						<thead><tr>
							<th scope="col"><?php esc_html_e( 'Started', 'wpship-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Type', 'wpship-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Status', 'wpship-receiver' ); ?></th>
							<th scope="col"><?php esc_html_e( 'Message', 'wpship-receiver' ); ?></th>
							<th scope="col" class="wpship-right"><?php esc_html_e( 'Backup', 'wpship-receiver' ); ?></th>
						</tr></thead>
						<tbody>
						<?php foreach ( $jobs as $j ) : ?>
							<?php
							$st     = isset( $statuses[ $j['status'] ] ) ? $statuses[ $j['status'] ] : array( ucfirst( (string) $j['status'] ), 'neutral' );
							$backup = isset( $j['state']['backup'] ) && is_array( $j['state']['backup'] ) ? $j['state']['backup'] : array();
							if ( 'rollback' === $j['kind'] ) {
								$type = self::badge( __( 'Rollback', 'wpship-receiver' ), 'neutral', 'undo', 'wpship-badge--square' );
							} else {
								$type = self::badge( __( 'Publish', 'wpship-receiver' ), 'info', 'upload', 'wpship-badge--square' );
							}
							if ( empty( $backup['available'] ) ) {
								$kept = '<span class="wpship-muted">—</span><span class="screen-reader-text">' . esc_html__( 'None', 'wpship-receiver' ) . '</span>';
							} elseif ( ! empty( $backup['filesAvailable'] ) ) {
								$kept = self::badge( __( 'Kept', 'wpship-receiver' ), 'neutral', '', 'wpship-badge--square' );
							} else {
								$kept = self::badge( __( 'Database only', 'wpship-receiver' ), 'warning', '', 'wpship-badge--square' );
							}
							?>
							<tr>
								<td class="wpship-nowrap"><?php echo esc_html( self::date( $j['created_at'] ) ); ?></td>
								<td><?php echo $type; // phpcs:ignore WordPress.Security.EscapeOutput ?></td>
								<td><?php echo self::badge( $st[0], $st[1], '', 'wpship-badge--square' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></td>
								<td class="wpship-message"><?php echo esc_html( $j['error'] ? $j['error'] : $j['message'] ); ?></td>
								<td class="wpship-right"><?php echo $kept; // phpcs:ignore WordPress.Security.EscapeOutput ?></td>
							</tr>
						<?php endforeach; ?>
						</tbody>
					</table>
				</div>
				<p class="wpship-foot-note">
					<?php echo self::icon( 'info', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
					<span><?php echo esc_html( sprintf( /* translators: %d: number of backups kept. */ _n( 'Roll back from the WPShip app. The %d most recent backup is kept.', 'Roll back from the WPShip app. The %d most recent backups are kept.', $keep, 'wpship-receiver' ), $keep ) ); ?></span>
				</p>
			<?php else : ?>
				<div class="wpship-panel wpship-empty">
					<span class="wpship-empty__icon"><?php echo self::icon( 'upload', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<p class="wpship-empty__title"><?php esc_html_e( 'No deployments yet.', 'wpship-receiver' ); ?></p>
					<p class="wpship-empty__text"><?php esc_html_e( 'Publish from the WPShip app and each job will show up here.', 'wpship-receiver' ); ?></p>
				</div>
			<?php endif; ?>
		</section>
		<?php
	}

	private static function render_new_key( $new_key ) {
		$site = WPShip_Util::normalize_url( home_url() );
		$conn = WPShip_Keys::connection_string( $site, $new_key[0], $new_key[1] );
		?>
		<div class="wpship-modal is-open" id="wpship-newkey-dialog" data-wpship-locked>
			<div class="wpship-modal__scrim"></div>
			<div class="wpship-modal__box wpship-modal__box--wide" role="dialog" aria-modal="true" aria-labelledby="wpship-newkey-title" tabindex="-1">
				<div class="wpship-modal__head">
					<span class="wpship-tile wpship-tile--info"><?php echo self::icon( 'key', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
					<h2 id="wpship-newkey-title" class="wpship-modal__title"><?php esc_html_e( 'New access key – copy it now', 'wpship-receiver' ); ?></h2>
				</div>
				<div class="wpship-callout wpship-callout--warning"><?php echo self::icon( 'alert', 18 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><strong><?php esc_html_e( 'The secret is shown only once.', 'wpship-receiver' ); ?></strong></div>
				<p class="wpship-modal__text"><?php esc_html_e( 'Paste the connection string into the WPShip app (or the three values separately).', 'wpship-receiver' ); ?></p>
				<label class="wpship-field-label" for="wpship-conn"><?php esc_html_e( 'Connection string', 'wpship-receiver' ); ?></label>
				<textarea id="wpship-conn" class="wpship-conn wpship-mono" readonly rows="3" data-wpship-select><?php echo esc_textarea( $conn ); ?></textarea>
				<button type="button" class="button button-primary wpship-button wpship-needs-js" data-wpship-copy="<?php echo esc_attr( $conn ); ?>"><?php echo self::icon( 'copy', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?><?php esc_html_e( 'Copy connection string', 'wpship-receiver' ); ?></button>
				<dl class="wpship-values">
					<div class="wpship-values__row">
						<dt><?php esc_html_e( 'Site URL', 'wpship-receiver' ); ?></dt>
						<dd class="wpship-values__value"><code class="wpship-mono"><?php echo esc_html( $site ); ?></code></dd>
						<dd class="wpship-values__actions"><?php echo self::copy_button( $site, __( 'Copy site URL', 'wpship-receiver' ), 'wpship-square-button wpship-needs-js' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
					</div>
					<div class="wpship-values__row">
						<dt><?php esc_html_e( 'Key ID', 'wpship-receiver' ); ?></dt>
						<dd class="wpship-values__value"><code class="wpship-mono"><?php echo esc_html( $new_key[0] ); ?></code></dd>
						<dd class="wpship-values__actions"><?php echo self::copy_button( $new_key[0], __( 'Copy key ID', 'wpship-receiver' ), 'wpship-square-button wpship-needs-js' ); // phpcs:ignore WordPress.Security.EscapeOutput ?></dd>
					</div>
					<div class="wpship-values__row">
						<dt><?php esc_html_e( 'Secret', 'wpship-receiver' ); ?></dt>
						<dd class="wpship-values__value"><code class="wpship-mono wpship-secret" data-wpship-secret="<?php echo esc_attr( $new_key[1] ); ?>"><span class="wpship-js-only" aria-hidden="true"><?php echo esc_html( str_repeat( '•', 24 ) ); ?></span><noscript><?php echo esc_html( $new_key[1] ); ?></noscript></code></dd>
						<dd class="wpship-values__actions">
							<button type="button" class="wpship-square-button wpship-needs-js" data-wpship-reveal aria-pressed="false" aria-label="<?php esc_attr_e( 'Show secret', 'wpship-receiver' ); ?>" title="<?php esc_attr_e( 'Show secret', 'wpship-receiver' ); ?>"><span class="wpship-reveal-show"><?php echo self::icon( 'eye', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span><span class="wpship-reveal-hide"><?php echo self::icon( 'eye-off', 16 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span></button>
							<?php echo self::copy_button( $new_key[1], __( 'Copy secret', 'wpship-receiver' ), 'wpship-square-button wpship-needs-js' ); // phpcs:ignore WordPress.Security.EscapeOutput ?>
						</dd>
					</div>
				</dl>
				<div class="wpship-modal__foot wpship-modal__foot--split">
					<label class="wpship-check-label"><input type="checkbox" data-wpship-ack> <?php esc_html_e( 'I’ve copied the secret', 'wpship-receiver' ); ?></label>
					<a class="button wpship-button" href="<?php echo esc_url( self::tab_url( 'keys' ) ); ?>" data-wpship-done><?php esc_html_e( 'Done', 'wpship-receiver' ); ?></a>
				</div>
			</div>
		</div>
		<?php
	}

	private static function render_create_dialog() {
		?>
		<div class="wpship-modal" id="wpship-create-dialog" hidden>
			<div class="wpship-modal__scrim" data-wpship-close></div>
			<div class="wpship-modal__box" role="dialog" aria-modal="true" aria-labelledby="wpship-create-title" tabindex="-1">
				<form method="post">
					<?php wp_nonce_field( 'wpship_admin' ); ?>
					<input type="hidden" name="wpship_action" value="create_key">
					<div class="wpship-modal__head">
						<span class="wpship-tile wpship-tile--info"><?php echo self::icon( 'key', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
						<h2 id="wpship-create-title" class="wpship-modal__title"><?php esc_html_e( 'Create access key', 'wpship-receiver' ); ?></h2>
					</div>
					<p class="wpship-modal__text"><?php esc_html_e( 'Name the computer that will publish with this key, so you can tell the keys apart later.', 'wpship-receiver' ); ?></p>
					<label class="wpship-field-label" for="wpship-label"><?php esc_html_e( 'Label', 'wpship-receiver' ); ?></label>
					<input type="text" id="wpship-label" name="wpship_label" class="wpship-input wpship-input--full" maxlength="80" placeholder="<?php esc_attr_e( 'e.g. Arun’s laptop', 'wpship-receiver' ); ?>">
					<div class="wpship-modal__foot">
						<button type="button" class="button wpship-button wpship-button-outline" data-wpship-close><?php esc_html_e( 'Cancel', 'wpship-receiver' ); ?></button>
						<button type="submit" name="submit" class="button button-primary wpship-button"><?php esc_html_e( 'Create access key', 'wpship-receiver' ); ?></button>
					</div>
				</form>
			</div>
		</div>
		<?php
	}

	private static function render_revoke_dialog() {
		?>
		<div class="wpship-modal" id="wpship-revoke-dialog" hidden>
			<div class="wpship-modal__scrim" data-wpship-close></div>
			<div class="wpship-modal__box wpship-modal__box--narrow" role="alertdialog" aria-modal="true" aria-labelledby="wpship-revoke-title" aria-describedby="wpship-revoke-text" tabindex="-1">
				<form method="post">
					<?php wp_nonce_field( 'wpship_admin' ); ?>
					<input type="hidden" name="wpship_action" value="revoke_key">
					<input type="hidden" name="wpship_key" value="" data-wpship-revoke-key>
					<div class="wpship-modal__head">
						<span class="wpship-tile wpship-tile--danger"><?php echo self::icon( 'alert', 20 ); // phpcs:ignore WordPress.Security.EscapeOutput ?></span>
						<h2 id="wpship-revoke-title" class="wpship-modal__title" data-wpship-revoke-title><?php esc_html_e( 'Revoke this key?', 'wpship-receiver' ); ?></h2>
					</div>
					<p id="wpship-revoke-text" class="wpship-modal__text"><?php esc_html_e( 'The WPShip app on that computer can no longer publish to this site. You can create a new key at any time.', 'wpship-receiver' ); ?></p>
					<div class="wpship-modal__foot">
						<button type="button" class="button wpship-button wpship-button-outline" data-wpship-close><?php esc_html_e( 'Cancel', 'wpship-receiver' ); ?></button>
						<button type="submit" name="submit" class="button wpship-button wpship-button-danger"><?php esc_html_e( 'Revoke key', 'wpship-receiver' ); ?></button>
					</div>
				</form>
			</div>
		</div>
		<?php
	}
}
