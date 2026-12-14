<?php
// Runs PHP code inside a WordPress install. usage: php wpeval.php DIR FILE_OR_CODE
$dir  = $argv[1];
$code = is_file( $argv[2] ) ? file_get_contents( $argv[2] ) : $argv[2];
$code = preg_replace( '/^<\?php\s*/', '', $code );
$_SERVER['HTTP_HOST']   = 'localhost';
$_SERVER['REQUEST_URI'] = '/';
$_SERVER['SERVER_NAME'] = 'localhost';
require $dir . '/wp-load.php';
require_once ABSPATH . 'wp-admin/includes/plugin.php';
eval( $code );
