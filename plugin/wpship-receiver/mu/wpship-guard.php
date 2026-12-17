<?php
/**
 * WPShip Guard: the source of the must-use plugin that WPShip Receiver copies
 * into wp-content/mu-plugins. Shows a maintenance page while a deployment
 * swaps files and tables, and keeps the receiver loaded during a deployment.
 * Administrators keep the site and wp-admin during maintenance, so they can
 * always turn it off under Settings > WPShip. The receiver also loads this
 * file itself when the guard could not be installed.
 *
 * This copy has no plugin header on purpose. WordPress reads plugin headers
 * from every PHP file one folder deep inside a plugin's folder, and after an
 * upload its Activate button points at the first one by name. With a header
 * here, that was this file, and WordPress refused to activate it. The header
 * is added by WPShip_Maintenance::guard_contents() when the file is copied.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! defined( 'WPSHIP_GUARD_LOADED' ) ) {
	define( 'WPSHIP_GUARD_LOADED', true );

	function wpship_guard_is_api_request() {
		return 'api' === wpship_guard_request_kind();
	}

	/**
	 * What the current request is for:
	 * 'api'          the WPShip REST API that drives a deployment,
	 * 'login'        wp-login.php,
	 * 'admin'        a wp-admin screen,
	 * 'admin_action' wp-admin/admin-ajax.php or wp-admin/admin-post.php,
	 * 'site'         anything else (the public site, feeds, xmlrpc, cron).
	 */
	function wpship_guard_request_kind() {
		$uri   = isset( $_SERVER['REQUEST_URI'] ) ? (string) $_SERVER['REQUEST_URI'] : '';
		$path  = (string) parse_url( $uri, PHP_URL_PATH );
		$route = isset( $_GET['rest_route'] ) ? (string) $_GET['rest_route'] : ''; // phpcs:ignore WordPress.Security.NonceVerification
		if ( false !== strpos( $path, '/wp-json/wpship/v1/' ) || 0 === strpos( $route, '/wpship/v1/' ) ) {
			return 'api';
		}
		$path = rtrim( $path, '/' );
		if ( '/wp-login.php' === substr( $path, -13 ) ) {
			return 'login';
		}
		if ( preg_match( '~/wp-admin/(admin-ajax|admin-post)\.php$~', $path ) ) {
			return 'admin_action';
		}
		if ( '/wp-admin' === substr( $path, -9 ) || false !== strpos( $path, '/wp-admin/' ) ) {
			return 'admin';
		}
		return 'site';
	}

	/**
	 * Whether the browser sends a WordPress login cookie. This only says that
	 * someone may be logged in; who it is, and whether they are an
	 * administrator, is checked once WordPress can tell (see
	 * wpship_guard_check_user()).
	 */
	function wpship_guard_has_login_cookie() {
		foreach ( array_keys( $_COOKIE ) as $name ) {
			$name = (string) $name;
			if ( ( defined( 'LOGGED_IN_COOKIE' ) && LOGGED_IN_COOKIE === $name ) || 0 === strpos( $name, 'wordpress_logged_in_' ) ) {
				return true;
			}
		}
		return false;
	}

	/** True while a deployment has the site in maintenance mode (never longer than 30 minutes). */
	function wpship_guard_flag_active() {
		$flag = WP_CONTENT_DIR . '/wpship-maintenance.flag';
		if ( ! is_file( $flag ) ) {
			return false;
		}
		$started = (int) @file_get_contents( $flag ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		return $started > 0 && time() - $started <= 1800; // Never lock a site out for more than 30 minutes.
	}

	/**
	 * What to do with a request during maintenance mode, before WordPress
	 * knows who the user is:
	 * 'pass'  let it through (the WPShip API, and the login page so that an
	 *         administrator can log in),
	 * 'user'  a login cookie was sent: decide once the user is known, so that
	 *         administrators can use wp-admin and turn maintenance mode off,
	 * 'login' a wp-admin screen without a login: send the browser to the login page,
	 * 'block' show the maintenance page.
	 *
	 * @param string $kind              From wpship_guard_request_kind().
	 * @param bool   $has_login_cookie  From wpship_guard_has_login_cookie().
	 * @return string
	 */
	function wpship_guard_decide( $kind, $has_login_cookie ) {
		if ( 'api' === $kind || 'login' === $kind ) {
			return 'pass';
		}
		if ( $has_login_cookie ) {
			return 'user';
		}
		return 'admin' === $kind ? 'login' : 'block';
	}

	/** The site's login page for a wp-admin address, coming back to it after login. */
	function wpship_guard_login_url( $uri ) {
		$uri  = (string) $uri;
		$path = (string) parse_url( $uri, PHP_URL_PATH );
		$pos  = strpos( $path . '/', '/wp-admin/' );
		$base = false === $pos ? '' : substr( $path, 0, $pos );
		// Never start the address with "//", which a browser reads as another host.
		$base = rtrim( '/' . ltrim( $base, '/' ), '/' );
		return $base . '/wp-login.php?redirect_to=' . rawurlencode( $uri );
	}

	function wpship_guard_block() {
		if ( ! headers_sent() ) {
			header( 'HTTP/1.1 503 Service Unavailable' );
			header( 'Retry-After: 30' );
			header( 'Content-Type: text/html; charset=utf-8' );
			header( 'Cache-Control: no-store' );
		}
		// Self-contained: no WordPress functions, fonts or files from the site,
		// because files are being swapped while this page is shown.
		echo '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Updating</title>'
			. '<style>'
			. '*{box-sizing:border-box}'
			. 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#f7f8fa;color:#0b1220;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}'
			. 'main{width:100%;max-width:488px;padding:40px 24px 32px;background:#fff;border:1px solid #e4e7ec;border-radius:12px;box-shadow:0 1px 3px rgba(16,24,40,.08),0 1px 2px rgba(16,24,40,.04);text-align:center}'
			. '.ring{width:56px;height:56px;margin:0 auto 24px;border-radius:50%;background:#eef2ff;display:flex;align-items:center;justify-content:center}'
			. '.ring span{width:24px;height:24px;border-radius:50%;border:2.5px solid #c7d2fe;border-top-color:#4f46e5;animation:spin 1s linear infinite}'
			. '@keyframes spin{to{transform:rotate(360deg)}}'
			. '@media (prefers-reduced-motion:reduce){.ring span{animation:none}}'
			. 'h1{margin:0;font-size:24px;line-height:32px;font-weight:600}'
			. 'p{margin:8px 0 0;font-size:14px;line-height:20px;color:#475467}'
			. 'footer{margin:24px auto 0;padding-top:16px;border-top:1px solid #e4e7ec;max-width:360px;font-size:12px;line-height:16px;color:#667085}'
			. '@media (max-width:480px){main{padding:32px 20px 28px}h1{font-size:22px;line-height:30px}footer{max-width:none}}'
			. '</style>'
			. '</head><body><main><div class="ring" aria-hidden="true"><span></span></div><h1>We are updating this site.</h1><p>Please check back in a minute.</p><footer>Powered by WPShip</footer></main></body></html>';
		exit;
	}

	function wpship_guard_send_to_login() {
		$uri = isset( $_SERVER['REQUEST_URI'] ) ? (string) $_SERVER['REQUEST_URI'] : '/wp-admin/';
		if ( headers_sent() ) {
			wpship_guard_block();
		}
		header( 'Location: ' . wpship_guard_login_url( $uri ), true, 302 );
		header( 'Cache-Control: no-store' );
		exit;
	}

	/**
	 * Runs on plugins_loaded, the first moment WordPress can tell who is logged
	 * in. Administrators (manage_options) get the whole site and wp-admin, so
	 * they can always reach Settings > WPShip and turn maintenance mode off.
	 * Everyone else sees the maintenance page.
	 */
	function wpship_guard_check_user() {
		if ( ! wpship_guard_flag_active() ) {
			return; // Turned off since the request started.
		}
		if ( function_exists( 'current_user_can' ) && function_exists( 'is_user_logged_in' ) ) {
			if ( current_user_can( 'manage_options' ) ) {
				return;
			}
			if ( ! is_user_logged_in() && 'admin' === wpship_guard_request_kind() ) {
				wpship_guard_send_to_login(); // An expired login: log in again.
			}
		}
		wpship_guard_block();
	}

	function wpship_guard_maintenance() {
		if ( PHP_SAPI === 'cli' || ! wpship_guard_flag_active() ) {
			return;
		}
		switch ( wpship_guard_decide( wpship_guard_request_kind(), wpship_guard_has_login_cookie() ) ) {
			case 'pass':
				return;
			case 'user':
				if ( function_exists( 'add_action' ) ) {
					add_action( 'plugins_loaded', 'wpship_guard_check_user', PHP_INT_MIN );
					return;
				}
				wpship_guard_block();
				return;
			case 'login':
				wpship_guard_send_to_login();
				return;
			default:
				wpship_guard_block();
		}
	}

	wpship_guard_maintenance();

	// During a deployment, make sure the receiver stays loaded even if the
	// freshly imported options table does not list it yet.
	$wpship_active_flag = WP_CONTENT_DIR . '/wpship-active.flag';
	if ( is_file( $wpship_active_flag ) ) {
		$wpship_base = trim( (string) @file_get_contents( $wpship_active_flag ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( preg_match( '~^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.php$~', $wpship_base ) && is_file( WP_PLUGIN_DIR . '/' . $wpship_base ) ) {
			add_filter(
				'option_active_plugins',
				function ( $plugins ) use ( $wpship_base ) {
					$plugins = is_array( $plugins ) ? $plugins : array();
					if ( ! in_array( $wpship_base, $plugins, true ) ) {
						$plugins[] = $wpship_base;
					}
					return $plugins;
				}
			);
		}
	}
	unset( $wpship_active_flag, $wpship_base );
}
