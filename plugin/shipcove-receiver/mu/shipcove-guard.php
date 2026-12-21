<?php
/**
 * Shipcove Guard: the source of the must-use plugin that Shipcove Receiver copies
 * into wp-content/mu-plugins. Shows a maintenance page while a deployment
 * swaps files and tables, and keeps the receiver loaded during a deployment.
 * Administrators keep the site and wp-admin during maintenance, so they can
 * always turn it off under Settings > Shipcove. The receiver also loads this
 * file itself when the guard could not be installed.
 *
 * This copy has no plugin header on purpose. WordPress reads plugin headers
 * from every PHP file one folder deep inside a plugin's folder, and after an
 * upload its Activate button points at the first one by name. With a header
 * here, that was this file, and WordPress refused to activate it. The header
 * is added by Shipcove_Maintenance::guard_contents() when the file is copied.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

if ( ! defined( 'SHIPCOVE_GUARD_LOADED' ) ) {
	define( 'SHIPCOVE_GUARD_LOADED', true );

	/**
	 * Whether this request is for the Shipcove REST API.
	 *
	 * @return bool
	 */
	function shipcove_guard_is_api_request() {
		return 'api' === shipcove_guard_request_kind();
	}

	/**
	 * What the current request is for:
	 * 'api'          the Shipcove REST API that drives a deployment (either namespace),
	 * 'login'        wp-login.php,
	 * 'admin'        a wp-admin screen,
	 * 'admin_action' wp-admin/admin-ajax.php or wp-admin/admin-post.php,
	 * 'site'         anything else (the public site, feeds, xmlrpc, cron).
	 */
	function shipcove_guard_request_kind() {
		// This runs while must-use plugins load: before WordPress adds slashes to
		// request data, and where the tests run it without WordPress. The values are
		// only compared with fixed strings, never stored or shown.
		// phpcs:disable WordPress.Security.ValidatedSanitizedInput, WordPress.Security.NonceVerification.Recommended, WordPress.WP.AlternativeFunctions.parse_url_parse_url
		$uri   = isset( $_SERVER['REQUEST_URI'] ) ? (string) $_SERVER['REQUEST_URI'] : '';
		$path  = (string) parse_url( $uri, PHP_URL_PATH );
		$route = isset( $_GET['rest_route'] ) ? (string) $_GET['rest_route'] : '';
		// phpcs:enable
		// wpship/v1 is the namespace older WPShip apps still call (see Shipcove_REST).
		foreach ( array( 'shipcove/v1', 'wpship/v1' ) as $ns ) {
			if ( false !== strpos( $path, '/wp-json/' . $ns . '/' ) || 0 === strpos( $route, '/' . $ns . '/' ) ) {
				return 'api';
			}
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
	 * shipcove_guard_check_user()).
	 */
	function shipcove_guard_has_login_cookie() {
		foreach ( array_keys( $_COOKIE ) as $name ) {
			$name = (string) $name;
			if ( ( defined( 'LOGGED_IN_COOKIE' ) && LOGGED_IN_COOKIE === $name ) || 0 === strpos( $name, 'wordpress_logged_in_' ) ) {
				return true;
			}
		}
		return false;
	}

	/** True while a deployment has the site in maintenance mode (never longer than 30 minutes). */
	function shipcove_guard_flag_active() {
		$flag = WP_CONTENT_DIR . '/shipcove-maintenance.flag';
		if ( ! is_file( $flag ) ) {
			return false;
		}
		$started = (int) @file_get_contents( $flag ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- A local flag file.
		return $started > 0 && time() - $started <= 1800; // Never lock a site out for more than 30 minutes.
	}

	/**
	 * What to do with a request during maintenance mode, before WordPress
	 * knows who the user is:
	 * 'pass'  let it through (the Shipcove API, and the login page so that an
	 *         administrator can log in),
	 * 'user'  a login cookie was sent: decide once the user is known, so that
	 *         administrators can use wp-admin and turn maintenance mode off,
	 * 'login' a wp-admin screen without a login: send the browser to the login page,
	 * 'block' show the maintenance page.
	 *
	 * @param string $kind              From shipcove_guard_request_kind().
	 * @param bool   $has_login_cookie  From shipcove_guard_has_login_cookie().
	 * @return string
	 */
	function shipcove_guard_decide( $kind, $has_login_cookie ) {
		if ( 'api' === $kind || 'login' === $kind ) {
			return 'pass';
		}
		if ( $has_login_cookie ) {
			return 'user';
		}
		return 'admin' === $kind ? 'login' : 'block';
	}

	/**
	 * The site's login page for a wp-admin address, coming back to it after login.
	 *
	 * @param string $uri The wp-admin address that was asked for.
	 * @return string
	 */
	function shipcove_guard_login_url( $uri ) {
		$uri  = (string) $uri;
		$path = (string) parse_url( $uri, PHP_URL_PATH ); // phpcs:ignore WordPress.WP.AlternativeFunctions.parse_url_parse_url -- Runs before WordPress is ready, and in tests without it.
		$pos  = strpos( $path . '/', '/wp-admin/' );
		$base = false === $pos ? '' : substr( $path, 0, $pos );
		// Never start the address with "//", which a browser reads as another host.
		$base = rtrim( '/' . ltrim( $base, '/' ), '/' );
		return $base . '/wp-login.php?redirect_to=' . rawurlencode( $uri );
	}

	/**
	 * The words on the maintenance page. The flag holds the time maintenance
	 * mode was turned on and, when the site owner set their own text under
	 * Settings > Shipcove > Maintenance, a second line of JSON with it (see
	 * Shipcove_Maintenance::flag_contents()). Anything missing or malformed
	 * falls back to Shipcove's wording.
	 *
	 * @param string $flag What the maintenance flag file holds.
	 * @return array array( 'title' => string, 'message' => string, 'lang' => string ).
	 */
	function shipcove_guard_page_text( $flag ) {
		$text = array(
			'title'   => 'We are updating this site.',
			'message' => 'It will be back in a few minutes. Thank you for your patience.',
			'lang'    => 'en',
		);
		$nl   = strpos( (string) $flag, "\n" );
		$data = false === $nl ? null : json_decode( substr( (string) $flag, $nl + 1 ), true );
		if ( ! is_array( $data ) ) {
			return $text;
		}
		foreach ( array( 'title' => 200, 'message' => 1000 ) as $key => $max ) {
			if ( isset( $data[ $key ] ) && is_string( $data[ $key ] ) && '' !== trim( $data[ $key ] ) ) {
				$text[ $key ] = substr( trim( $data[ $key ] ), 0, $max * 4 );
			}
		}
		if ( isset( $data['lang'] ) && is_string( $data['lang'] ) && preg_match( '/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/', $data['lang'] ) ) {
			$text['lang'] = $data['lang'];
		}
		return $text;
	}

	/**
	 * The maintenance page itself. Everything the site owner typed is escaped.
	 *
	 * @param array $text From shipcove_guard_page_text().
	 * @return string
	 */
	function shipcove_guard_page( $text ) {
		$esc = function ( $s ) {
			return htmlspecialchars( (string) $s, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8' );
		};
		// Self-contained: no WordPress functions, fonts or files from the site,
		// because files are being swapped while this page is shown.
		// The boat is the Shipcove mark (brand/shipcove-mark.svg), drawn inline.
		return '<!DOCTYPE html><html lang="' . $esc( $text['lang'] ) . '"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>' . $esc( $text['title'] ) . '</title>'
			. '<style>'
			. '*{box-sizing:border-box}'
			. 'body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;background:#fff;color:#1e1e1e;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Inter,"Helvetica Neue",Arial,sans-serif;-webkit-font-smoothing:antialiased}'
			. 'main{width:100%;max-width:440px;text-align:center;overflow-wrap:anywhere}'
			. '.mark{display:block;width:40px;height:40px;margin:0 auto 28px;color:#4f46e5}'
			. 'h1{margin:0;font-size:28px;line-height:36px;font-weight:600;letter-spacing:-.01em}'
			. 'p{margin:12px 0 0;font-size:16px;line-height:24px;color:#50575e}'
			. 'footer{margin-top:32px;font-size:13px;line-height:18px;color:#757575}'
			. '@media (prefers-color-scheme:dark){body{background:#1e1e1e;color:#f0f0f0}.mark{color:#a5b4fc}p{color:#a7aaad}footer{color:#8c8f94}}'
			. '@media (max-width:480px){h1{font-size:24px;line-height:32px}}'
			. '</style>'
			. '</head><body><main>'
			. '<svg class="mark" viewBox="80 70 352 360" aria-hidden="true" focusable="false"><path fill="currentColor" opacity=".78" d="M242 84Q156 170 132 292H242Z"/><path fill="currentColor" d="M270 84Q356 170 380 292H270Z"/><path fill="currentColor" d="M96 322H416L380 398Q372 414 354 414H158Q140 414 132 398Z"/></svg>'
			. '<h1>' . $esc( $text['title'] ) . '</h1><p>' . nl2br( $esc( $text['message'] ), false ) . '</p><footer>Powered by Shipcove</footer>'
			. '</main></body></html>';
	}

	/**
	 * Sends the maintenance page with a 503 status and stops.
	 */
	function shipcove_guard_block() {
		if ( ! headers_sent() ) {
			header( 'HTTP/1.1 503 Service Unavailable' );
			header( 'Retry-After: 30' );
			header( 'Content-Type: text/html; charset=utf-8' );
			header( 'Cache-Control: no-store' );
		}
		$flag = @file_get_contents( WP_CONTENT_DIR . '/shipcove-maintenance.flag' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- A local flag file.
		echo shipcove_guard_page( shipcove_guard_page_text( is_string( $flag ) ? $flag : '' ) ); // phpcs:ignore WordPress.Security.EscapeOutput -- Escaped in shipcove_guard_page().
		exit;
	}

	/**
	 * Sends the browser to the login page, coming back to this wp-admin address
	 * after login.
	 */
	function shipcove_guard_send_to_login() {
		// Only used percent-encoded, as the redirect_to value of the login address.
		$uri = isset( $_SERVER['REQUEST_URI'] ) ? (string) $_SERVER['REQUEST_URI'] : '/wp-admin/'; // phpcs:ignore WordPress.Security.ValidatedSanitizedInput
		if ( headers_sent() ) {
			shipcove_guard_block();
		}
		header( 'Location: ' . shipcove_guard_login_url( $uri ), true, 302 );
		header( 'Cache-Control: no-store' );
		exit;
	}

	/**
	 * Runs on plugins_loaded, the first moment WordPress can tell who is logged
	 * in. Administrators (manage_options) get the whole site and wp-admin, so
	 * they can always reach Settings > Shipcove and turn maintenance mode off.
	 * Everyone else sees the maintenance page.
	 */
	function shipcove_guard_check_user() {
		if ( ! shipcove_guard_flag_active() ) {
			return; // Turned off since the request started.
		}
		if ( function_exists( 'current_user_can' ) && function_exists( 'is_user_logged_in' ) ) {
			if ( current_user_can( 'manage_options' ) ) {
				return;
			}
			if ( ! is_user_logged_in() && 'admin' === shipcove_guard_request_kind() ) {
				shipcove_guard_send_to_login(); // An expired login: log in again.
			}
		}
		shipcove_guard_block();
	}

	/**
	 * Applies maintenance mode to the current request, when a deployment has it
	 * on.
	 */
	function shipcove_guard_maintenance() {
		if ( PHP_SAPI === 'cli' || ! shipcove_guard_flag_active() ) {
			return;
		}
		switch ( shipcove_guard_decide( shipcove_guard_request_kind(), shipcove_guard_has_login_cookie() ) ) {
			case 'pass':
				return;
			case 'user':
				if ( function_exists( 'add_action' ) ) {
					add_action( 'plugins_loaded', 'shipcove_guard_check_user', PHP_INT_MIN );
					return;
				}
				shipcove_guard_block();
				return;
			case 'login':
				shipcove_guard_send_to_login();
				return;
			default:
				shipcove_guard_block();
		}
	}

	shipcove_guard_maintenance();

	// During a deployment, make sure the receiver stays loaded even if the
	// freshly imported options table does not list it yet.
	$shipcove_active_flag = WP_CONTENT_DIR . '/shipcove-active.flag';
	if ( is_file( $shipcove_active_flag ) ) {
		$shipcove_base = trim( (string) @file_get_contents( $shipcove_active_flag ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- A local flag file.
		if ( preg_match( '~^[A-Za-z0-9._-]+/[A-Za-z0-9._-]+\.php$~', $shipcove_base ) && is_file( WP_PLUGIN_DIR . '/' . $shipcove_base ) ) {
			add_filter(
				'option_active_plugins',
				function ( $plugins ) use ( $shipcove_base ) {
					$plugins = is_array( $plugins ) ? $plugins : array();
					if ( ! in_array( $shipcove_base, $plugins, true ) ) {
						$plugins[] = $shipcove_base;
					}
					return $plugins;
				}
			);
		}
	}
	unset( $shipcove_active_flag, $shipcove_base );
}
