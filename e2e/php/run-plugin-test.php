<?php
/**
 * Runs one of the receiver plugin's own WordPress tests (plugin/tests/wp/*.php)
 * inside the target site, with WordPress and the active plugin loaded.
 * The real site is only reached over HTTPS (through the e2e proxy), so the
 * request is marked as HTTPS here too, as WordPress sees it behind the proxy.
 * Usage: php run-plugin-test.php /tmp/test.php
 */
$_SERVER['HTTPS']       = 'on';
$_SERVER['REMOTE_ADDR'] = $_SERVER['REMOTE_ADDR'] ?? '127.0.0.1';
require __DIR__ . '/bootstrap.php';
if ( ! class_exists( 'Shipcove_Auth' ) ) {
	e2e_fail( 'receiver plugin is not loaded' );
}
require $argv[1];
