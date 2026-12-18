<?php
/**
 * Runs inside a WordPress site with the receiver active (see auth-check-twice.php
 * for how). Moving in from WPShip Receiver, the plugin's old name:
 * - its access keys, tables, flags and backups are copied, and nothing of it
 *   is changed or deleted,
 * - a key created by WPShip Receiver still decrypts after the copy,
 * - its plugin is deactivated,
 * - an old app's request on /wpship/v1 with X-WPShip-* headers is answered
 *   with the names that app expects.
 * Everything the test creates is removed again at the end.
 */
global $wpdb;
$fails = 0;
function shipcove_t( $ok, $label ) {
	global $fails;
	echo ( $ok ? '  PASS  ' : '  FAIL  ' ) . $label . "\n";
	if ( ! $ok ) {
		$fails++;
	}
}

$p          = Shipcove_DB::prefix();
$saved_mig  = get_option( Shipcove_Legacy::OPTION, null );
$job_id     = '01zzzzzzzzlegacymigrat0000';
$old_dir    = WP_CONTENT_DIR . '/wpship-legacy-test-' . bin2hex( random_bytes( 4 ) );
$old_plugin = WP_PLUGIN_DIR . '/wpship-receiver';
$old_flag   = WP_CONTENT_DIR . '/wpship-maintenance.flag';
$expired    = (string) ( time() - 7200 ); // An old flag that no longer puts the site in maintenance.

// --- What WPShip Receiver would have left behind ---------------------------
// A key made the way WPShip Receiver made it (same option format and cipher).
list( $key_id, $secret ) = Shipcove_Keys::create( 'legacy test' );
$keys = Shipcove_Keys::all();
update_option( 'wpship_keys', array( $key_id => $keys[ $key_id ] ), false );
unset( $keys[ $key_id ] );
update_option( Shipcove_Keys::OPTION, $keys, false );

$wpdb->query( "CREATE TABLE IF NOT EXISTS {$p}wpship_jobs LIKE " . Shipcove_DB::table( 'jobs' ) ); // phpcs:ignore
$wpdb->query( "DELETE FROM {$p}wpship_jobs" ); // phpcs:ignore
$cols = $wpdb->get_results( 'SHOW COLUMNS FROM ' . Shipcove_DB::table( 'jobs' ), ARRAY_A );
$row  = array();
foreach ( $cols as $c ) {
	if ( 'id' === $c['Field'] ) {
		$row['id'] = $job_id;
	} elseif ( 'NO' === $c['Null'] && null === $c['Default'] && false === strpos( $c['Extra'], 'auto_increment' ) ) {
		$row[ $c['Field'] ] = preg_match( '/int|decimal/', $c['Type'] ) ? 0 : ( 'status' === $c['Field'] ? 'completed' : '' );
	}
}
shipcove_t( false !== $wpdb->insert( "{$p}wpship_jobs", $row ), 'set up: a deployment in the old wpship_jobs table' );

wp_mkdir_p( $old_dir . '/jobs' );
wp_mkdir_p( $old_dir . '/backups/' . $job_id . '/files/plugins/x' );
file_put_contents( $old_dir . '/backups/' . $job_id . '/database.sql.php', "<?php exit; ?>\n-- backup\n" );
file_put_contents( $old_dir . '/backups/' . $job_id . '/files/plugins/x/x.php', "<?php // x\n" );
update_option( 'wpship_data_dir', $old_dir, false );
file_put_contents( $old_flag, $expired );

wp_mkdir_p( $old_plugin );
file_put_contents( $old_plugin . '/wpship-receiver.php', "<?php\n/**\n * Plugin Name: WPShip Receiver\n * Version: 1.0.6\n */\n" );
wp_cache_delete( 'plugins', 'plugins' );
require_once ABSPATH . 'wp-admin/includes/plugin.php';
$act = activate_plugin( Shipcove_Legacy::OLD_PLUGIN, '', false, true );
shipcove_t( null === $act && is_plugin_active( Shipcove_Legacy::OLD_PLUGIN ), 'set up: WPShip Receiver is active' );

// --- Activation does the move ------------------------------------------------
delete_option( Shipcove_Legacy::OPTION );
shipcove_t( true === Shipcove_Legacy::deactivate_old_plugin(), 'WPShip Receiver is deactivated' );
shipcove_t( ! is_plugin_active( Shipcove_Legacy::OLD_PLUGIN ) && is_file( $old_plugin . '/wpship-receiver.php' ), 'and still installed' );

$s = Shipcove_Legacy::migrate( 30 );
shipcove_t( 'done' === $s['status'] && '' === $s['problem'], 'the move finishes (' . $s['status'] . ( $s['problem'] ? ': ' . $s['problem'] : '' ) . ')' );
shipcove_t( Shipcove_Keys::secret( $key_id ) === $secret, 'the access key from WPShip Receiver decrypts in Shipcove' );
shipcove_t( $job_id === $wpdb->get_var( $wpdb->prepare( 'SELECT id FROM ' . Shipcove_DB::table( 'jobs' ) . ' WHERE id = %s', $job_id ) ), 'the deployment history is copied' ); // phpcs:ignore
$new_backup = Shipcove_Storage::backup_dir( $job_id, false );
shipcove_t( is_file( $new_backup . '/database.sql.php' ) && is_file( $new_backup . '/files/plugins/x/x.php' ), 'the backup is copied into the Shipcove data folder' );
shipcove_t( ! is_dir( $new_backup . Shipcove_Legacy::PART ), 'with no half-copied folder left' );
shipcove_t( $expired === (string) @file_get_contents( Shipcove_Maintenance::flag_file() ), 'the maintenance flag is copied with its time, so it expires as before' );
shipcove_t( ! Shipcove_Legacy::backup_pending( $job_id ), 'the backup can be rolled back' );

// Nothing of the old plugin was changed or deleted.
shipcove_t( isset( get_option( 'wpship_keys' )[ $key_id ] ), 'old: wpship_keys is untouched' );
shipcove_t( 1 === (int) $wpdb->get_var( "SELECT COUNT(*) FROM {$p}wpship_jobs" ), 'old: wpship_jobs is untouched' ); // phpcs:ignore
shipcove_t( is_file( $old_dir . '/backups/' . $job_id . '/database.sql.php' ), 'old: its backup is still there' );
shipcove_t( $expired === (string) @file_get_contents( $old_flag ), 'old: its flag is still there' );
shipcove_t( $old_dir === get_option( 'wpship_data_dir' ), 'old: wpship_data_dir is untouched' );

// Running again changes nothing.
$again = Shipcove_Legacy::migrate( 30 );
shipcove_t( 'done' === $again['status'] && $again['finished'] === $s['finished'], 'a second run does nothing' );

// --- An old app on the old address -------------------------------------------
$ts    = (string) time();
$nonce = 'legacy' . bin2hex( random_bytes( 8 ) );
$req   = new WP_REST_Request( 'GET', '/wpship/v1/status' );
$req->set_header( 'X-WPShip-Key', $key_id );
$req->set_header( 'X-WPShip-Timestamp', $ts );
$req->set_header( 'X-WPShip-Nonce', $nonce );
$req->set_header( 'X-WPShip-Signature', Shipcove_Auth::sign( $secret, 'GET', '/wpship/v1/status', $ts, $nonce, '' ) );
$res  = rest_get_server()->dispatch( $req );
$res  = apply_filters( 'rest_post_dispatch', rest_ensure_response( $res ), rest_get_server(), $req );
$data = $res->get_data();
shipcove_t( 200 === $res->get_status(), 'an old app signing /wpship/v1/status with X-WPShip-* headers gets 200' );
shipcove_t( 'wpship-receiver' === $data['plugin'], 'and the plugin name it checks for' );

$bad  = new WP_REST_Request( 'GET', '/wpship/v1/status' );
$res2 = rest_get_server()->dispatch( $bad );
$res2 = apply_filters( 'rest_post_dispatch', rest_ensure_response( $res2 ), rest_get_server(), $bad );
$d2   = $res2->get_data();
shipcove_t( 401 === $res2->get_status() && 'wpship_unauthorized' === $d2['code'], 'its errors keep the wpship_ codes it knows (' . ( isset( $d2['code'] ) ? $d2['code'] : '?' ) . ')' );

$new  = new WP_REST_Request( 'GET', '/shipcove/v1/status' );
$res3 = rest_get_server()->dispatch( $new );
$res3 = apply_filters( 'rest_post_dispatch', rest_ensure_response( $res3 ), rest_get_server(), $new );
$d3   = $res3->get_data();
shipcove_t( 'shipcove_unauthorized' === $d3['code'], 'the new address answers with shipcove_ codes' );

// --- Clean up -----------------------------------------------------------------
// The unsigned requests above counted as failures for this IP; forget them.
$wpdb->delete( Shipcove_DB::table( 'hits' ), array( 'bucket' => hash( 'sha256', 'fail|' . Shipcove_Auth::client_ip() ) ) );
$wpdb->query( $wpdb->prepare( 'DELETE FROM ' . Shipcove_DB::table( 'jobs' ) . ' WHERE id = %s', $job_id ) ); // phpcs:ignore
$wpdb->query( "DROP TABLE IF EXISTS {$p}wpship_jobs" ); // phpcs:ignore
Shipcove_Storage::rrmdir( $new_backup );
Shipcove_Storage::rrmdir( $old_dir );
Shipcove_Storage::rrmdir( $old_plugin );
@unlink( $old_flag ); // phpcs:ignore
Shipcove_Maintenance::disable();
delete_option( 'wpship_keys' );
delete_option( 'wpship_data_dir' );
Shipcove_Keys::revoke( $key_id );
if ( null === $saved_mig ) {
	delete_option( Shipcove_Legacy::OPTION );
} else {
	update_option( Shipcove_Legacy::OPTION, $saved_mig, false );
}
wp_cache_delete( 'plugins', 'plugins' );

echo $fails ? "$fails failed\n" : "all passed\n";
