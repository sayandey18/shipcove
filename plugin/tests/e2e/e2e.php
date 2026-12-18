<?php
/**
 * API-level end-to-end checks. Started by run.sh, which sets up the sites and
 * the environment variables used here.
 */

require getenv( 'E2E_PLUGIN_ROOT' ) . '/tools/shipcove-client.php';

$W      = getenv( 'E2E_WORK_DIR' );
$PROD   = getenv( 'E2E_PROD_DIR' );
$SRC    = getenv( 'E2E_SRC_DIR' );
$TOOLS  = getenv( 'E2E_PLUGIN_ROOT' ) . '/tools';
$PURL   = getenv( 'E2E_PROD_URL' );
$SURL   = getenv( 'E2E_SRC_URL' );
$DBP    = getenv( 'E2E_DB_PROD' );
$P      = 'prd_';
$SH     = preg_replace( '#^https?://#', '', $SURL ); // source host:port
$PH     = preg_replace( '#^https?://#', '', $PURL );
$db     = new mysqli( getenv( 'E2E_DB_HOST' ), getenv( 'E2E_DB_USER' ), getenv( 'E2E_DB_PASS' ), $DBP );
$db->set_charset( 'utf8mb4' );
$client = new Shipcove_Client( getenv( 'SHIPCOVE_CONN' ) );
$client->quiet = true;

$passed = 0;
$failed = array();
function check( $cond, $label, $detail = '' ) {
	global $passed, $failed;
	if ( $cond ) {
		$passed++;
		echo "  PASS  $label\n";
	} else {
		$failed[] = $label;
		echo "  FAIL  $label" . ( '' !== $detail ? "\n        " . ( is_string( $detail ) ? $detail : json_encode( $detail, JSON_UNESCAPED_SLASHES ) ) : '' ) . "\n";
	}
}
function section( $t ) {
	echo "\n$t\n";
}
function q( $sql ) {
	global $db;
	$r = $db->query( $sql );
	if ( ! $r ) {
		throw new RuntimeException( $db->error . ' in ' . $sql );
	}
	return $r instanceof mysqli_result ? $r->fetch_all( MYSQLI_ASSOC ) : $r;
}
function v( $sql ) {
	$rows = q( $sql );
	return $rows ? reset( $rows[0] ) : null;
}
function reset_rate_limits() {
	global $P;
	q( "DELETE FROM {$P}shipcove_hits" );
}
/** Checksums of all site tables (not Shipcove's own) plus the options without volatile rows. */
function db_state() {
	global $P, $DBP;
	$out = array();
	foreach ( q( "SELECT table_name t FROM information_schema.tables WHERE table_schema='$DBP' AND table_name LIKE '{$P}%' AND table_name NOT LIKE '{$P}shipcove\\_%' ORDER BY 1" ) as $r ) {
		if ( $P . 'options' === $r['t'] ) {
			continue;
		}
		$out[ $r['t'] ] = q( "CHECKSUM TABLE `{$r['t']}`" )[0]['Checksum'];
	}
	$opts = q( "SELECT option_name, MD5(option_value) h FROM {$P}options WHERE option_name NOT IN ('rewrite_rules','shipcove_keys','cron') AND option_name NOT LIKE '\\_transient%' AND option_name NOT LIKE '\\_site\\_transient%' ORDER BY option_name" );
	$out['options'] = md5( json_encode( $opts ) );
	return $out;
}
function file_state() {
	global $PROD;
	$out = array();
	foreach ( array( 'themes', 'plugins', 'uploads', 'mu-plugins' ) as $d ) {
		$base = "$PROD/wp-content/$d";
		if ( ! is_dir( $base ) ) {
			continue;
		}
		$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $base, FilesystemIterator::SKIP_DOTS ) );
		foreach ( $it as $f ) {
			$rel = substr( $f->getPathname(), strlen( "$PROD/wp-content/" ) );
			if ( 0 === strpos( $rel, 'plugins/shipcove-receiver/' ) ) {
				continue;
			}
			$out[ $rel ] = md5_file( $f->getPathname() );
		}
	}
	ksort( $out );
	return $out;
}
function http_get( $url ) {
	$ch = curl_init( $url );
	curl_setopt_array( $ch, array( CURLOPT_RETURNTRANSFER => true, CURLOPT_TIMEOUT => 30 ) );
	$body = curl_exec( $ch );
	$code = curl_getinfo( $ch, CURLINFO_RESPONSE_CODE );
	curl_close( $ch );
	return array( $code, (string) $body );
}
function wpeval( $dir, $code ) {
	$out = shell_exec( 'php ' . escapeshellarg( __DIR__ . '/lib/wpeval.php' ) . ' ' . escapeshellarg( $dir ) . ' ' . escapeshellarg( $code ) . ' 2>&1' );
	return $out;
}
function no_staging_left() {
	global $DBP;
	return 0 === (int) v( "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DBP' AND (table_name REGEXP '^wp[to][0-9a-z]{6}_')" );
}
/** Upload a zip and return [job, finalize response array [status, body]]. */
function upload_raw( $zip ) {
	global $client;
	try {
		$job = $client->upload( $zip );
		return array( $job, array( 200, $job ) );
	} catch ( RuntimeException $e ) {
		if ( preg_match( '/HTTP (\d+) (.*)$/s', $e->getMessage(), $m ) ) {
			return array( null, array( (int) $m[1], json_decode( $m[2], true ) ) );
		}
		throw $e;
	}
}
/** Build a package from the source site with a custom database.sql. */
function pkg_with_sql( $name, $sql, $extra = '' ) {
	global $W, $SRC, $SURL, $TOOLS;
	file_put_contents( "$W/pkgs/$name.sql", $sql );
	exec( 'php ' . escapeshellarg( "$TOOLS/make-package.php" ) . ' --wp-dir=' . escapeshellarg( $SRC ) . ' --sql=' . escapeshellarg( "$W/pkgs/$name.sql" ) . ' --source-url=' . escapeshellarg( $SURL ) . ' --out=' . escapeshellarg( "$W/pkgs/$name.zip" ) . ' --dirs=themes ' . $extra, $o, $rc );
	return "$W/pkgs/$name.zip";
}
function cancel_active() {
	global $client;
	$s = $client->request( 'GET', '/shipcove/v1/status' );
	if ( ! empty( $s[1]['activeJob'] ) && in_array( $s[1]['activeJob']['status'], array( 'uploading', 'uploaded', 'ready' ), true ) ) {
		$client->request( 'DELETE', '/shipcove/v1/deployments/' . $s[1]['activeJob']['id'] );
	}
}

// ===========================================================================
section( 'Status and authentication' );
$r = $client->request( 'GET', '/shipcove/v1/status' );
check( 200 === $r[0] && 1 === $r[1]['protocol'] && array() === $r[1]['problems'], 'GET /status works with a valid signature', $r );

$r = $client->send( 'GET', $client->endpoint( '/shipcove/v1/status' ), '', array() );
check( 401 === $r[0] && 'shipcove_unauthorized' === $r[1]['code'], 'request without signature headers is refused (401)', $r[1] );

$c2 = clone $client;
$c2->bad_signature = true;
$r = $c2->request( 'GET', '/shipcove/v1/status' );
check( 401 === $r[0] && 'shipcove_bad_signature' === $r[1]['code'], 'wrong signature is refused (401 shipcove_bad_signature)', $r[1] );

$c2 = clone $client;
$c2->key_id = 'wpk_0000000000000000';
$r = $c2->request( 'GET', '/shipcove/v1/status' );
check( 401 === $r[0] && 'shipcove_bad_key' === $r[1]['code'], 'unknown key is refused (401 shipcove_bad_key)', $r[1] );

$c2 = clone $client;
$c2->force_timestamp = time() - 1000;
$r = $c2->request( 'GET', '/shipcove/v1/status' );
check( 401 === $r[0] && 'shipcove_clock_skew' === $r[1]['code'] && isset( $r[1]['data']['serverTime'] ), 'timestamp 1000 s old is refused (401 shipcove_clock_skew, with serverTime)', $r[1] );

$r  = $client->request( 'POST', '/shipcove/v1/deployments', '{"manifest":{}}' );
$r2 = $client->replay();
check( 401 === $r2[0] && 'shipcove_replay' === $r2[1]['code'], 'replaying a captured request (same nonce) is refused (401 shipcove_replay)', $r2[1] );

$c2 = clone $client;
$c2->force_nonce = 'bad nonce!';
$r = $c2->request( 'GET', '/shipcove/v1/status' );
check( 401 === $r[0] && 'shipcove_bad_nonce' === $r[1]['code'], 'malformed nonce is refused', $r[1] );

// Body tampering: valid headers for one body, a different body sent.
$r = $client->request( 'POST', '/shipcove/v1/deployments', '{"a":1}' );
$s = $client->last_sent;
$r = $client->send( 'POST', $client->endpoint( $s['path'] ), '{"a":2}', $s['headers'] );
check( 401 === $r[0], 'changing the body after signing is refused', $r[1] );

reset_rate_limits();
for ( $i = 0; $i < 40; $i++ ) {
	$r = $client->request( 'GET', '/shipcove/v1/deployments' );
}
$fails = (int) v( "SELECT COUNT(*) FROM {$P}shipcove_hits WHERE hits > 0 AND bucket <> SHA2(CONCAT('key|', '" . $db->real_escape_string( $client->key_id ) . "'), 256)" );
check( 200 === $r[0] && 0 === $fails, '40 valid requests in a row: no false failures are counted (Allow-header regression)', array( $r[0], $fails ) );

$c2 = clone $client;
$c2->bad_signature = true;
for ( $i = 0; $i < 32; $i++ ) {
	$r = $c2->request( 'GET', '/shipcove/v1/status' );
}
check( 429 === $r[0] && 'shipcove_rate_limited' === $r[1]['code'] && (int) $r[3]['retry-after'] > 0, '31 failed attempts, then one more: the IP is blocked (429 with Retry-After)', array( $r[0], $r[3] ) );
$r = $client->request( 'GET', '/shipcove/v1/status' );
check( 429 === $r[0], 'while blocked, even valid requests get 429' );
reset_rate_limits();

$c2 = clone $client;
$c2->rest_route = true;
$r = $c2->request( 'GET', '/shipcove/v1/status' );
check( 200 === $r[0], 'the ?rest_route= form of the URL works with the same signature' );

// HTTPS enforcement: remove SHIPCOVE_ALLOW_INSECURE for a moment.
$cfg = file_get_contents( "$PROD/wp-config.php" );
$insecure_off = str_replace( "define('SHIPCOVE_ALLOW_INSECURE', true); /*E2E_INSECURE*/", '/*E2E_INSECURE*/', $cfg );
check( $insecure_off !== $cfg, 'test setup: SHIPCOVE_ALLOW_INSECURE line found in wp-config.php' );
file_put_contents( "$PROD/wp-config.php", $insecure_off );
sleep( 3 ); // PHP's opcode cache may hold the old file for up to 2 seconds.
$r  = $client->request( 'GET', '/shipcove/v1/status' );
$client->extra_headers = array( 'X-Forwarded-Proto: https' );
$r2 = $client->request( 'GET', '/shipcove/v1/status' );
$client->extra_headers = array();
file_put_contents( "$PROD/wp-config.php", $cfg );
sleep( 3 );
check( 403 === $r[0] && 'shipcove_https_required' === $r[1]['code'], 'plain HTTP is refused when SHIPCOVE_ALLOW_INSECURE is not set (403)', $r[1] );
check( 403 === $r2[0], 'X-Forwarded-Proto is not trusted unless SHIPCOVE_TRUST_FORWARDED_PROTO is set', $r2[1] );
reset_rate_limits();

// ===========================================================================
section( 'Upload checks' );
$base_db    = db_state();
$base_files = file_state();
$main       = "$W/pkgs/main.zip";

$za       = new ZipArchive();
$za->open( $main );
$manifest = json_decode( $za->getFromName( 'manifest.json' ), true );
$za->close();
$init = function ( $size, $sha ) use ( $client, $manifest ) {
	return $client->request( 'POST', '/shipcove/v1/deployments', json_encode( array( 'manifest' => $manifest, 'totalSize' => $size, 'sha256' => $sha ), JSON_UNESCAPED_SLASHES ) );
};
$r = $init( filesize( $main ), hash_file( 'sha256', $main ) );
check( 201 === $r[0] && $r[1]['totalChunks'] >= 2, 'init creates a deployment', $r[1] );
$id = $r[1]['id'];
$r2 = $init( filesize( $main ), hash_file( 'sha256', $main ) );
check( 409 === $r2[0] && 'shipcove_busy' === $r2[1]['code'], 'a second deployment while one is uploading is refused (409)', $r2[1] );
$r2 = $client->request( 'PUT', "/shipcove/v1/deployments/$id/chunks/0", 'short', array(), 'application/octet-stream' );
check( 400 === $r2[0] && 'shipcove_bad_chunk' === $r2[1]['code'], 'a chunk with the wrong length is refused', $r2[1] );
$r2 = $client->request( 'POST', "/shipcove/v1/deployments/$id/finalize", '{}' );
check( 400 === $r2[0] && 'shipcove_missing_chunks' === $r2[1]['code'] && ! empty( $r2[1]['data']['missing'] ), 'finalize with missing chunks is refused and lists them', $r2[1] );
$r2 = $client->request( 'POST', "/shipcove/v1/deployments/$id/chunks/999", 'x', array(), 'application/octet-stream' );
check( $r2[0] >= 400, 'a chunk number past the end is refused' );
$r2 = $client->request( 'DELETE', "/shipcove/v1/deployments/$id" );
check( 200 === $r2[0] && 'cancelled' === $r2[1]['status'] && ! is_dir( "$W/prod-private/shipcove/jobs/$id" ), 'DELETE cancels the upload and removes its files', $r2[1] );

$r = $init( filesize( $main ), str_repeat( 'a', 64 ) );
$id = $r[1]['id'];
$fh = fopen( $main, 'rb' );
for ( $n = 0; $n < $r[1]['totalChunks']; $n++ ) {
	fseek( $fh, $n * $r[1]['chunkSize'] );
	$client->request( 'POST', "/shipcove/v1/deployments/$id/chunks/$n", fread( $fh, $r[1]['chunkSize'] ), array(), 'application/octet-stream' );
}
fclose( $fh );
$r2 = $client->request( 'POST', "/shipcove/v1/deployments/$id/finalize", '{}' );
check( 400 === $r2[0] && 'shipcove_checksum_mismatch' === $r2[1]['code'], 'a package whose SHA-256 differs from the one announced is refused', $r2[1] );

// Malicious packages.
$evil = function ( $name, callable $tweak ) use ( $W, $main ) {
	copy( $main, "$W/pkgs/$name.zip" );
	$z = new ZipArchive();
	$z->open( "$W/pkgs/$name.zip" );
	$tweak( $z );
	$z->close();
	return "$W/pkgs/$name.zip";
};
$cases = array(
	'zip-slip ../../evil.php' => array( function ( $z ) { $z->addFromString( '../../evil.php', '<?php' ); }, 'Rejected entry' ),
	'zip-slip inside wp-content' => array( function ( $z ) { $z->addFromString( 'wp-content/themes/../../../evil.php', '<?php' ); }, 'Rejected entry' ),
	'absolute path' => array( function ( $z ) { $z->addFromString( '/tmp/evil.php', '<?php' ); }, 'absolute' ),
	'backslash path' => array( function ( $z ) { $z->addFromString( 'wp-content\\..\\evil.php', '<?php' ); }, 'backslash' ),
	'file outside wp-content' => array( function ( $z ) { $z->addFromString( 'wp-config.php', '<?php' ); }, 'top level' ),
	'symlink' => array( function ( $z ) { $z->addFromString( 'wp-content/themes/link', '/etc/passwd' ); $z->setExternalAttributesName( 'wp-content/themes/link', ZipArchive::OPSYS_UNIX, 0120777 << 16 ); }, 'Symlink' ),
	'file not in checksums' => array( function ( $z ) { $z->addFromString( 'wp-content/themes/studio-theme/extra.php', '<?php' ); }, 'not listed' ),
	'zip bomb' => array( function ( $z ) { $z->addFromString( 'wp-content/uploads/zeros.bin', str_repeat( "\0", 30 * 1048576 ) ); }, 'zip bomb' ),
);
foreach ( $cases as $label => $c ) {
	list( $job, $fin ) = upload_raw( $evil( 'evil', $c[0] ) );
	$msg = json_encode( $fin[1] );
	check( 422 === $fin[0] && 'shipcove_invalid_package' === $fin[1]['code'] && false !== stripos( $msg, $c[1] ), "package with $label is refused (422)", $fin[1] );
}
check( db_state() === $base_db && file_state() === $base_files, 'production is unchanged after the refused uploads' );

// ===========================================================================
section( 'Refused database statements (production must stay untouched)' );
$dump = file_get_contents( "$W/pkgs/src.sql" );
$bad_sql = array(
	'GRANT'                     => "GRANT ALL ON *.* TO 'x'@'%';",
	'INSERT … SELECT'           => 'INSERT INTO `wp_options` SELECT * FROM `wp_users`;',
	'CREATE TABLE … SELECT'     => 'CREATE TABLE `wp_evil` SELECT * FROM mysql.user;',
	'table without the prefix'  => 'DROP TABLE IF EXISTS `prd_users`;',
	'function call in VALUES'   => 'INSERT INTO `wp_options` VALUES (999999,\'x\',SLEEP(5),\'no\');',
	'version comment in CREATE' => 'CREATE TABLE `wp_evil` (a int /*!, b int AS (1) */);',
	'DROP DATABASE'             => 'DROP DATABASE `' . $DBP . '`;',
);
foreach ( $bad_sql as $label => $stmt ) {
	$zip = pkg_with_sql( 'badsql', $dump . "\n" . $stmt . "\n" );
	list( $job, $fin ) = upload_raw( $zip );
	if ( ! $job ) {
		check( false, "SQL with $label: upload failed", $fin );
		continue;
	}
	$res = $client->apply( $job['id'] );
	$full = $client->request( 'GET', '/shipcove/v1/deployments/' . $job['id'] )[1];
	check( 'failed' === $res['status'] && ! empty( $full['untouched'] ) && false !== strpos( (string) $full['error'], 'database.sql' ), "database.sql with $label: job fails before production is touched", array( $res['status'], $full['error'] ) );
}
check( db_state() === $base_db && file_state() === $base_files && no_staging_left(), 'production is unchanged and no temporary tables are left' );
check( ! file_exists( "$PROD/wp-content/shipcove-maintenance.flag" ), 'maintenance mode is off' );

// Tampered file: checksum list says one thing, file says another.
copy( $main, "$W/pkgs/tamper.zip" );
$z = new ZipArchive();
$z->open( "$W/pkgs/tamper.zip" );
$z->addFromString( 'wp-content/themes/studio-theme/index.php', '<?php echo "TAMPERED";' );
$z->close();
list( $job, $fin ) = upload_raw( "$W/pkgs/tamper.zip" );
$res  = $job ? $client->apply( $job['id'] ) : array( 'status' => 'upload failed' );
$full = $job ? $client->request( 'GET', '/shipcove/v1/deployments/' . $job['id'] )[1] : array();
check( 'failed' === $res['status'] && ! empty( $full['untouched'] ) && false !== stripos( (string) $full['error'], 'checksum' ), 'a file whose content does not match checksums.sha256 fails the job during extraction', $full['error'] ?? $fin );
check( db_state() === $base_db && file_state() === $base_files, 'production is unchanged after the tampered package' );

// ===========================================================================
section( 'Deploy the Studio site' );
$before_db    = db_state();
$before_files = file_state();
$before_users = q( "SELECT ID, user_login, user_pass FROM {$P}users ORDER BY ID" );
$c2 = clone $client;
$job = $c2->upload( $main, false, true ); // POST chunks this time.
check( 'uploaded' === $job['status'] && (bool) array_filter( $job['warnings'], function ( $w ) { return false !== strpos( $w, 'drop-in' ); } ) && (bool) array_filter( $job['warnings'], function ( $w ) { return false !== strpos( $w, 'executable' ); } ), 'upload with POST chunks; warnings name the skipped drop-in and the PHP file in uploads', $job );
$res = $client->apply( $job['id'] );
$deploy_id = $job['id'];
check( 'completed' === $res['status'], 'deployment completes', $res );

list( $code, $html ) = http_get( "$PURL/hello-from-studio/" );
check( 200 === $code && false !== strpos( $html, 'STUDIO-THEME' ) && false !== strpos( $html, 'STUDIO-HELPER' ), 'production serves the Studio post with its theme and plugin (pretty permalink works)', $code );
list( $code, $html ) = http_get( "$PURL/" );
check( false === strpos( $html, 'PROD ONLY POST' ), 'the old production content is gone' );
check( false === strpos( str_replace( array( "{$SH}0/", "$SH.evil" ), '', $html ), "$SH/" ), 'the home page has no links to the Studio URL' );

$o = function ( $name ) use ( $P ) {
	return v( "SELECT option_value FROM {$P}options WHERE option_name = '" . $name . "'" );
};
check( $PURL === $o( 'siteurl' ) && $PURL === $o( 'home' ), 'siteurl and home are the production URL' );
$post = v( "SELECT post_content FROM {$P}posts WHERE post_name = 'raw-blocks'" );
check( false !== strpos( $post, '"url":"' . str_replace( '/', '\/', $PURL ) . '\/wp-content\/uploads\/2026\/12\/photo.jpg"' ), 'JSON-escaped URL in block markup is replaced', $post );
check( false !== strpos( $post, "Our website address is: $PURL.</p>" ), 'URL followed by a full stop is replaced', $post );
$hello = v( "SELECT post_content FROM {$P}posts WHERE post_name = 'hello-from-studio'" );
check( false !== strpos( $hello, "$PURL/secure" ) && false !== strpos( $hello, "//$PH/proto" ) && false !== strpos( $hello, rawurlencode( "$PURL/enc" ) ), 'https, protocol-relative and URL-encoded forms are replaced', $hello );
check( false !== strpos( $hello, "http://{$SH}0/x" ) && false !== strpos( $hello, "http://$SH.evil.com/" ), 'look-alike hosts (one more port digit, .evil.com after the host) are not touched' );
$meta = v( "SELECT meta_value FROM {$P}postmeta WHERE meta_key = 'studio_meta'" );
$um   = @unserialize( $meta );
check( is_array( $um ) && "$PURL/deeper" === $um['nested']['deep'] && "$PURL/inner" === unserialize( $um['nested']['inner'] )['x'], 'serialized post meta (with a serialized string inside) is replaced and still valid', $meta );
$set = $o( 'studio_settings' );
check( false !== @unserialize( $set ) && false !== strpos( $set, "$PURL/priv" ) && false !== strpos( $set, 'O:15:"Shipcove_Seed_Obj"' ), 'serialized object of a class production does not have: replaced, valid, class name kept', $set );
check( '{"url":"' . str_replace( '/', '\/', $PURL ) . '\/json"}' === $o( 'studio_json' ), 'JSON option is replaced' );
check( 'from-studio' === $o( 'shipcove_custom_setting' ), 'options that merely start with shipcove_ are deployed from the package' );
check( $PURL . '/custom' === v( "SELECT url FROM {$P}custom_stuff WHERE id = 1" ) && false !== strpos( v( "SELECT data FROM {$P}custom_stuff WHERE id = 1" ), $SURL ), 'text columns are replaced; binary (BLOB) columns are left as they are' );
check( 'InnoDB' === v( "SELECT ENGINE FROM information_schema.tables WHERE table_schema='$DBP' AND table_name='{$P}custom_stuff'" ), 'MyISAM table from the package arrives as InnoDB' );
check( 0 === (int) v( "SELECT COUNT(*) FROM {$P}nopk WHERE a LIKE '%$SH%' OR b LIKE '%$SH%'" ) && 3 === (int) v( "SELECT COUNT(*) FROM {$P}nopk" ) && 0 === (int) v( "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='$DBP' AND table_name='{$P}nopk' AND column_name LIKE 'shipcove%'" ), 'table without a primary key: all rows replaced, duplicates kept, helper column removed' );
check( "$PURL/c2" === v( "SELECT v FROM {$P}compk WHERE a=2 AND b=1" ), 'table with a composite primary key is replaced' );
check( 0 === (int) v( "SELECT COUNT(*) FROM {$P}options WHERE option_value LIKE '%$SH/%' OR option_value LIKE '%$SH\"%'" ) && 0 === (int) v( "SELECT COUNT(*) FROM {$P}posts WHERE guid LIKE '%$SH/%'" ), 'no Studio URL is left in options or guids' );
$users = array_column( q( "SELECT user_login FROM {$P}users" ), 'user_login' );
sort( $users );
check( array( 'admin', 'editor1' ) === $users, 'users come from the package', $users );
$caps = v( "SELECT meta_value FROM {$P}usermeta m JOIN {$P}users u ON u.ID = m.user_id WHERE u.user_login = 'editor1' AND meta_key = '{$P}capabilities'" );
check( false !== strpos( (string) $caps, 'editor' ) && 0 === (int) v( "SELECT COUNT(*) FROM {$P}usermeta WHERE meta_key LIKE 'wp\\_%'" ) && $o( "{$P}user_roles" ), 'user meta keys and user_roles were renamed to the production prefix' );
$out = wpeval( $PROD, 'echo wp_check_password( "editor-pass", get_user_by( "login", "editor1" )->user_pass ) ? "OK" : "NO";' );
check( false !== strpos( $out, 'OK' ), 'the Studio user can log in with the Studio password' );
$active = @unserialize( $o( 'active_plugins' ) );
check( in_array( 'shipcove-receiver/shipcove-receiver.php', $active, true ) && in_array( 'studio-helper/studio-helper.php', $active, true ) && ! in_array( 'sqlite-database-integration/load.php', $active, true ), 'receiver and Studio plugins are active; the SQLite integration is deactivated', $active );
check( ! file_exists( "$PROD/wp-content/db.php" ) && ! is_dir( "$PROD/wp-content/database" ) && ! file_exists( "$PROD/wp-content/uploads/2026/12/shell.php" ) && file_exists( "$PROD/wp-content/uploads/2026/12/big-video.bin" ), 'db.php, the SQLite database and PHP files in uploads are not deployed; media is' );
check( file_exists( "$PROD/wp-content/mu-plugins/shipcove-guard.php" ) && ! file_exists( "$PROD/wp-content/shipcove-maintenance.flag" ) && ! file_exists( "$PROD/wp-content/shipcove-active.flag" ), 'guard is in place, maintenance mode and job flag are off' );
check( no_staging_left() && ! is_dir( "$W/prod-private/shipcove/jobs/$deploy_id" ) && is_file( "$W/prod-private/shipcove/backups/$deploy_id/database.sql.php" ), 'temporary tables and staging files are gone; the backup exists' );
$r = $client->request( 'GET', '/shipcove/v1/status' );
check( 200 === $r[0], 'the access key still works after the deployment' );
$r = $client->request( 'GET', "/shipcove/v1/deployments/$deploy_id", '', array( 'logsAfter' => 0 ) );
check( 200 === $r[0] && $r[1]['backup']['available'] && count( $r[1]['logs'] ) > 5, 'job details show the backup and the log', $r[1]['backup'] ?? null );
list( $code, $body ) = http_get( "$PURL/wp-content/uploads/2026/12/photo.jpg" );
check( 200 === $code && 'photo' === $body, 'media file is served from production' );
$after_deploy_db    = db_state();
$after_deploy_files = file_state();

// ===========================================================================
section( 'Rollback' );
$res = $client->request( 'POST', "/shipcove/v1/deployments/$deploy_id/rollback", '{}' );
check( 201 === $res[0] && 'ready' === $res[1]['status'] && $deploy_id === $res[1]['rollbackOf'], 'rollback job is created (201, status ready)', $res[1] );
$rb_id = $res[1]['id'];
$res = $client->apply( $rb_id );
check( 'completed' === $res['status'], 'rollback completes', $res );
$now = db_state();
check( $now === $before_db, 'database is exactly as before the deployment (every table checksum and option)', array_keys( array_diff_assoc( $now, $before_db ) + array_diff_assoc( $before_db, $now ) ) );
check( file_state() === $before_files, 'themes, plugins and uploads are exactly as before the deployment' );
check( ! (bool) v( "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='$DBP' AND table_name IN ('{$P}custom_stuff','{$P}nopk','{$P}compk')" ), 'tables the deployment added are removed by the rollback' );
list( $code, $html ) = http_get( "$PURL/" );
check( false !== strpos( $html, 'PROD ONLY POST' ), 'production content is back' );
$r = $client->request( 'POST', "/shipcove/v1/deployments/$deploy_id/rollback", '{}' );
check( 410 === $r[0] && 'shipcove_backup_gone' === $r[1]['code'], 'rolling back the same deployment twice is refused (410)', $r[1] );

$res = $client->request( 'POST', "/shipcove/v1/deployments/$rb_id/rollback", '{}' );
$res = 201 === $res[0] ? $client->apply( $res[1]['id'] ) : $res;
check( 'completed' === ( $res['status'] ?? '' ), 'the rollback itself can be rolled back', $res );
check( db_state() === $after_deploy_db && file_state() === $after_deploy_files, 'site is exactly as after the deployment again' );
list( $code, $html ) = http_get( "$PURL/hello-from-studio/" );
check( 200 === $code && false !== strpos( $html, 'STUDIO-THEME' ), 'Studio site is live again' );

// ===========================================================================
section( 'Keep production users' );
$prod_users = q( "SELECT ID, user_login, user_pass FROM {$P}users ORDER BY ID" );
$job = $client->upload( $main, true );
$res = $client->apply( $job['id'] );
check( 'completed' === $res['status'] && q( "SELECT ID, user_login, user_pass FROM {$P}users ORDER BY ID" ) === $prod_users, 'with preserveUsers the production users are kept', $res );

// ===========================================================================
section( 'History' );
$r = $client->request( 'GET', '/shipcove/v1/deployments', '', array( 'perPage' => 100 ) );
$kinds = array_count_values( array_column( $r[1]['items'], 'status' ) );
check( 200 === $r[0] && $r[1]['total'] >= 10 && ! empty( $kinds['completed'] ) && ! empty( $kinds['failed'] ) && ! empty( $kinds['cancelled'] ), 'history lists completed, failed and cancelled jobs, newest first', $kinds );
$backups = array_filter( $r[1]['items'], function ( $i ) { return ! empty( $i['backup']['available'] ); } );
check( count( $backups ) <= 3, 'only the 3 newest backups are kept', count( $backups ) );

echo "\n$passed passed, " . count( $failed ) . " failed\n";
foreach ( $failed as $f ) {
	echo "  FAILED: $f\n";
}
exit( $failed ? 1 : 0 );
