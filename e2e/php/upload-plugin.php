<?php
/**
 * Installs a plugin ZIP the way Plugins > Add New Plugin > Upload Plugin does
 * (Plugin_Upgrader), then prints the plugin that the upload screen's Activate
 * button points at. Usage: php upload-plugin.php /tmp/plugin.zip
 *
 * The suite then activates exactly that plugin, so a ZIP whose Activate button
 * WordPress would get wrong ("The plugin does not have a valid header.") fails
 * here instead of on a real site.
 */
if ( ! defined( 'FS_METHOD' ) ) {
	define( 'FS_METHOD', 'direct' ); // Runs as root in the container; skip the ownership test.
}
require __DIR__ . '/bootstrap.php';
require_once ABSPATH . 'wp-admin/includes/class-wp-upgrader.php';

$zip = $argv[1] ?? '';
if ( ! is_file( $zip ) ) {
	e2e_fail( "no ZIP at $zip" );
}
$skin     = new Automatic_Upgrader_Skin();
$upgrader = new Plugin_Upgrader( $skin );
$result   = $upgrader->install( $zip, array( 'overwrite_package' => true ) );
if ( true !== $result ) {
	$why = is_wp_error( $result ) ? $result->get_error_message() : implode( ' | ', $skin->get_upgrade_messages() );
	e2e_fail( 'upload install failed: ' . $why );
}
// Plugin_Installer_Skin::after() builds the Activate link from this.
$basename = $upgrader->plugin_info();
if ( ! $basename ) {
	e2e_fail( 'WordPress found no plugin in the uploaded ZIP' );
}
$valid = validate_plugin( $basename );
if ( is_wp_error( $valid ) ) {
	e2e_fail( "the Activate button would point at $basename: " . $valid->get_error_message() );
}
echo $basename . "\n";
