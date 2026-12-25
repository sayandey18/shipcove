<?php
/**
 * Unit tests for the parts of the receiver that do not need WordPress:
 * package validation, the SQL reader and importer, URL search/replace and
 * request signing. Plain PHP, no dependencies:
 *
 *   php plugin/tests/unit/run.php
 *
 * Exit code 0 when every test passes.
 */

define( 'ABSPATH', __DIR__ . '/' );
$inc = dirname( __DIR__, 2 ) . '/shipcove-receiver/includes/';
require $inc . 'class-package-validator.php';
require $inc . 'class-sql-reader.php';
require $inc . 'class-sql-exception.php';
require $inc . 'class-sql-importer.php';
require $inc . 'class-search-replace.php';
require $inc . 'class-auth.php';
require $inc . 'class-maintenance.php';
require $inc . 'class-storage.php';
require $inc . 'class-util.php';
require $inc . 'class-rest.php';
require $inc . 'class-keep.php';
require $inc . 'class-jobs.php';
require $inc . 'class-delta-stale.php';
require $inc . 'class-file-ops.php';
require $inc . 'class-tar.php';
require $inc . 'class-exporter.php';

$GLOBALS['passed'] = 0;
$GLOBALS['failed'] = array();
$GLOBALS['group']  = '';

function group( $name ) {
	$GLOBALS['group'] = $name;
	echo "\n$name\n";
}
function ok( $cond, $label ) {
	if ( $cond ) {
		$GLOBALS['passed']++;
		echo "  ok    $label\n";
	} else {
		$GLOBALS['failed'][] = $GLOBALS['group'] . ': ' . $label;
		echo "  FAIL  $label\n";
	}
}
function eq( $actual, $expected, $label ) {
	ok( $actual === $expected, $label . ( $actual === $expected ? '' : "\n          expected: " . var_export( $expected, true ) . "\n          actual:   " . var_export( $actual, true ) ) );
}
function tmpdir() {
	$d = sys_get_temp_dir() . '/shipcove-unit-' . bin2hex( random_bytes( 4 ) );
	mkdir( $d );
	register_shutdown_function(
		function () use ( $d ) {
			exec( 'rm -rf ' . escapeshellarg( $d ) );
		}
	);
	return $d;
}

// ---------------------------------------------------------------------------
group( 'Package paths (classify)' );
$cases = array(
	'manifest.json'                                   => 'meta',
	'database.sql'                                    => 'meta',
	'wp-content/'                                     => 'dir',
	'wp-content/index.php'                            => 'deploy',
	'wp-content/themes/t/style.css'                   => 'deploy',
	'wp-content/plugins/p/p.php'                      => 'deploy',
	'wp-content/mu-plugins/m.php'                     => 'deploy',
	'wp-content/uploads/2026/12/a.jpg'                => 'deploy',
	'wp-content/uploads/2026/12/shell.php'            => 'skip',
	'wp-content/uploads/x.PHTML'                      => 'skip',
	'wp-content/uploads/.htaccess'                    => 'skip',
	'wp-content/languages/.user.ini'                  => 'skip',
	'wp-content/fonts/web.config'                     => 'skip',
	'wp-content/db.php'                               => 'skip',
	'wp-content/object-cache.php'                     => 'skip',
	'wp-content/database/.ht.sqlite'                  => 'skip',
	'wp-content/cache/x'                              => 'skip',
	'wp-content/other/x'                              => 'skip',
	'wp-content/plugins/shipcove-receiver/evil.php'     => 'skip',
	'wp-content/mu-plugins/shipcove-guard.php'          => 'skip',
	'wp-content/plugins/sqlite-database-integration/load.php' => 'deploy',
	'../evil.php'                                     => 'reject',
	'wp-content/../../evil.php'                       => 'reject',
	'wp-content/themes/../../../x'                    => 'reject',
	'wp-content/./themes/x'                           => 'reject',
	'wp-content//themes/x'                            => 'reject',
	'/etc/passwd'                                     => 'reject',
	'C:/Windows/x'                                    => 'reject',
	'c:x'                                             => 'reject',
	'wp-content\\themes\\x.php'                       => 'reject',
	"wp-content/themes/a\x00.php"                     => 'reject',
	"wp-content/themes/\xff\xfe"                      => 'reject',
	'wp-config.php'                                   => 'reject',
	'index.php'                                       => 'reject',
	'wp-admin/x.php'                                  => 'reject',
	'manifest.json/'                                  => 'reject',
	''                                                => 'reject',
	'wp-content/themes/' . str_repeat( 'a', 256 )     => 'reject',
);
foreach ( $cases as $path => $want ) {
	$got = Shipcove_Package_Validator::classify( $path );
	eq( $got[0], $want, var_export( $path, true ) . " -> $want" );
}

// ---------------------------------------------------------------------------
group( 'Package validation (real zip files)' );
$dir = tmpdir();

/**
 * Build a package. $files: zip path => contents. Options: unlisted (paths not in
 * checksums), tweak (callable on ZipArchive before close), manifest overrides.
 */
function build_pkg( $dir, $name, $files, $opts = array() ) {
	$sql = isset( $files['database.sql'] ) ? $files['database.sql'] : "CREATE TABLE wp_t (id INT);\n";
	unset( $files['database.sql'] );
	// nodb: a files-only package (no database.sql, no db in the manifest); keepsql keeps the file anyway.
	$all = empty( $opts['nodb'] ) || ! empty( $opts['keepsql'] ) ? array( 'database.sql' => $sql ) + $files : $files;
	ksort( $all );
	$sums = '';
	foreach ( $all as $p => $c ) {
		if ( empty( $opts['unlisted'] ) || ! in_array( $p, $opts['unlisted'], true ) ) {
			$sums .= hash( 'sha256', $c ) . '  ' . $p . "\n";
		}
	}
	if ( isset( $opts['sums'] ) ) {
		$sums = $opts['sums'];
	}
	$manifest = array(
		'schemaVersion' => 1,
		'generator'     => 'unit-test',
		'createdAt'     => '2026-12-14T00:00:00Z',
		'sourceUrl'     => 'http://localhost:8881',
		'wpVersion'     => '6.8.3',
		'phpVersion'    => '8.3.0',
		'tablePrefix'   => 'wp_',
		'db'            => array( 'format' => 'mysql-sql', 'file' => 'database.sql', 'charset' => 'utf8mb4', 'collation' => 'utf8mb4_unicode_ci', 'sha256' => hash( 'sha256', $sql ), 'bytes' => strlen( $sql ) ),
		'files'         => array( 'root' => 'wp-content/', 'count' => count( $files ), 'bytes' => 0, 'checksums' => 'checksums.sha256', 'checksumsSha256' => hash( 'sha256', $sums ) ),
	);
	// reuse: path => contents of files the live site already has; they are
	// listed in reuse.sha256 and left out of the zip.
	$reuse_list = null;
	if ( isset( $opts['reuse'] ) ) {
		ksort( $opts['reuse'] );
		$reuse_list = '';
		$reuse_b    = 0;
		foreach ( $opts['reuse'] as $p => $c ) {
			$reuse_list .= hash( 'sha256', $c ) . '  ' . $p . "\n";
			$reuse_b    += strlen( $c );
		}
		$manifest['files'] += array( 'reuse' => 'reuse.sha256', 'reuseSha256' => hash( 'sha256', $reuse_list ), 'reuseCount' => count( $opts['reuse'] ), 'reuseBytes' => $reuse_b );
		if ( isset( $opts['reuseList'] ) ) {
			$reuse_list = $opts['reuseList']; // A list that no longer matches the manifest.
		}
	}
	if ( isset( $opts['manifest'] ) ) {
		$manifest = array_replace_recursive( $manifest, $opts['manifest'] );
	}
	if ( ! empty( $opts['nodb'] ) ) {
		unset( $manifest['db'] );
	}
	foreach ( isset( $opts['unset'] ) ? $opts['unset'] : array() as $k ) {
		unset( $manifest[ $k ] );
	}
	$path = "$dir/$name.zip";
	$zip  = new ZipArchive();
	$zip->open( $path, ZipArchive::CREATE | ZipArchive::OVERWRITE );
	$zip->addFromString( 'manifest.json', json_encode( $manifest ) );
	$zip->addFromString( 'checksums.sha256', $sums );
	if ( null !== $reuse_list ) {
		$zip->addFromString( 'reuse.sha256', $reuse_list );
	}
	foreach ( $all as $p => $c ) {
		$zip->addFromString( $p, $c );
	}
	if ( isset( $opts['tweak'] ) ) {
		call_user_func( $opts['tweak'], $zip );
	}
	$zip->close();
	return $path;
}
function validate_pkg( $path ) {
	$v = new Shipcove_Package_Validator( $path, array() );
	$r = $v->validate();
	return array( $r, $v );
}
function has_problem( $v, $needle ) {
	foreach ( $v->problems as $p ) {
		if ( false !== stripos( $p, $needle ) ) {
			return true;
		}
	}
	return false;
}

$good = array(
	'wp-content/themes/t/style.css'  => "/* Theme Name: T */\n",
	'wp-content/themes/t/index.php'  => "<?php echo 1;\n",
	'wp-content/uploads/a.jpg'       => 'jpeg',
	'wp-content/uploads/evil.php'    => '<?php system($_GET[1]);',
	'wp-content/db.php'              => '<?php // sqlite',
);
list( $r, $v ) = validate_pkg( build_pkg( $dir, 'good', $good ) );
ok( $r['ok'], 'a valid package passes' . ( $r['ok'] ? '' : ': ' . implode( '; ', $v->problems ) ) );
eq( $r['dirs'], array( 'themes', 'uploads' ), 'reports the directories it will replace' );
ok( (bool) array_filter( $v->warnings, function ( $w ) { return false !== strpos( $w, 'executable' ); } ), 'warns that a PHP file in uploads is skipped' );
ok( (bool) array_filter( $v->warnings, function ( $w ) { return false !== strpos( $w, 'drop-in' ); } ), 'warns that db.php is skipped' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'slip', $good + array( '../../evil.php' => 'x' ) ) );
ok( ! $r['ok'] && has_problem( $v, 'Rejected entry ../../evil.php' ), 'zip-slip entry "../../evil.php" is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'slip2', $good + array( 'wp-content/themes/../../../wp-config.php' => 'x' ) ) );
ok( ! $r['ok'], 'zip-slip entry inside wp-content is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'abs', $good + array( '/tmp/x' => 'x' ) ) );
ok( ! $r['ok'] && has_problem( $v, 'absolute' ), 'absolute path is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'root', $good + array( 'wp-config.php' => '<?php' ) ) );
ok( ! $r['ok'] && has_problem( $v, 'top level' ), 'file outside wp-content (wp-config.php) is rejected' );

$link = function ( $zip ) {
	$zip->addFromString( 'wp-content/themes/t/link', '/etc/passwd' );
	$zip->setExternalAttributesName( 'wp-content/themes/t/link', ZipArchive::OPSYS_UNIX, ( 0120777 << 16 ) );
};
list( $r, $v ) = validate_pkg( build_pkg( $dir, 'symlink', $good, array( 'tweak' => $link ) ) );
ok( ! $r['ok'] && has_problem( $v, 'Symlink' ), 'symlink entry is rejected' );

$enc = function ( $zip ) {
	$zip->setEncryptionName( 'wp-content/uploads/a.jpg', ZipArchive::EM_AES_256, 'pw' );
};
list( $r, $v ) = validate_pkg( build_pkg( $dir, 'enc', $good, array( 'tweak' => $enc ) ) );
ok( ! $r['ok'] && has_problem( $v, 'Encrypted' ), 'encrypted entry is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'bomb', $good + array( 'wp-content/uploads/zeros.bin' => str_repeat( "\0", 20 * 1048576 ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'zip bomb' ), 'entry with a 1000:1 compression ratio is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'unlisted', $good, array( 'unlisted' => array( 'wp-content/uploads/a.jpg' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'not listed in checksums' ), 'file missing from checksums.sha256 is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'sumhash', $good, array( 'manifest' => array( 'files' => array( 'checksumsSha256' => str_repeat( 'a', 64 ) ) ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'does not match files.checksumsSha256' ), 'checksums.sha256 that does not match the manifest is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'dbhash', $good, array( 'manifest' => array( 'db' => array( 'sha256' => str_repeat( 'b', 64 ) ) ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'database.sql checksum differs' ), 'database.sql hash mismatch is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'noversions', $good, array( 'unset' => array( 'phpVersion', 'wpVersion' ) ) ) );
ok( $r['ok'], 'a manifest without phpVersion and wpVersion is accepted (unknown versions)' . ( $r['ok'] ? '' : ': ' . implode( '; ', $v->problems ) ) );
list( $r, $v ) = validate_pkg( build_pkg( $dir, 'emptyphp', $good, array( 'manifest' => array( 'phpVersion' => '' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'phpVersion' ), 'an empty phpVersion string is rejected (leave the key out instead)' );
list( $r, $v ) = validate_pkg( build_pkg( $dir, 'prefix', $good, array( 'manifest' => array( 'tablePrefix' => 'wp_; DROP' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'manifest.json' ), 'bad table prefix in the manifest is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'scheme', $good, array( 'manifest' => array( 'sourceUrl' => 'file:///etc' ) ) ) );
ok( ! $r['ok'], 'non-http sourceUrl is rejected' );

$fileparent = $good + array( 'wp-content/themes/t/style.css/inner.txt' => 'x' );
list( $r, $v ) = validate_pkg( build_pkg( $dir, 'fileparent', $fileparent ) );
ok( ! $r['ok'] && has_problem( $v, 'inside a path that is a file' ), 'entry below a path that is a file is rejected' );

file_put_contents( "$dir/notzip.zip", 'this is not a zip' );
list( $r, $v ) = validate_pkg( "$dir/notzip.zip" );
ok( ! $r['ok'] && has_problem( $v, 'not a valid zip' ), 'a non-zip file is rejected' );

$v = new Shipcove_Package_Validator( build_pkg( $dir, 'many', $good ), array( 'maxEntries' => 3 ) );
$r = $v->validate();
ok( ! $r['ok'] && has_problem( $v, 'entries' ), 'entry-count limit is enforced' );

// ---------------------------------------------------------------------------
group( 'Files-only and database-only packages' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'filesonly', $good, array( 'nodb' => true ) ) );
ok( $r['ok'], 'a package without database.sql and without db in the manifest is accepted' . ( $r['ok'] ? '' : ': ' . implode( '; ', $v->problems ) ) );
eq( Shipcove_Package_Validator::scope_of( $r['manifest'], $r['files'] ), 'files', 'it is a files-only publish' );
eq( $r['dirs'], array( 'themes', 'uploads' ), 'it still replaces the folders it has' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'filesonly-extra-sql', $good, array( 'nodb' => true, 'keepsql' => true ) ) );
ok( ! $r['ok'] && has_problem( $v, 'describes no database' ), 'a database.sql in a package whose manifest has no db is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'nosql', $good, array( 'tweak' => function ( $zip ) { $zip->deleteName( 'database.sql' ); } ) ) );
ok( ! $r['ok'] && has_problem( $v, 'no database.sql' ), 'a manifest with db and no database.sql is still rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'nothing', array(), array( 'nodb' => true ) ) );
ok( ! $r['ok'] && has_problem( $v, 'nothing to publish' ), 'a package with neither a database nor files is rejected' );

eq( Shipcove_Package_Validator::validate_manifest( array_merge( json_decode( '{"schemaVersion":1,"sourceUrl":"http://localhost:8881","tablePrefix":"wp_","files":{"root":"wp-content/","checksums":"checksums.sha256","checksumsSha256":"' . str_repeat( 'a', 64 ) . '"}}', true ), array( 'db' => null ) ) ), array( 'db must be an object, or be left out for a package without a database' ), 'db: null is not the same as leaving db out' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'dbonly', array() ) );
ok( $r['ok'], 'a package with only database.sql is accepted' . ( $r['ok'] ? '' : ': ' . implode( '; ', $v->problems ) ) );
eq( $r['dirs'], array(), 'a database-only package replaces no folders' );
eq( Shipcove_Package_Validator::scope_of( $r['manifest'], $r['files'] ), 'database', 'it is a database-only publish' );
list( $r, $v ) = validate_pkg( build_pkg( $dir, 'fullscope', $good ) );
eq( Shipcove_Package_Validator::scope_of( $r['manifest'], $r['files'] ), 'full', 'a package with both is a full publish' );

eq( Shipcove_Jobs::scope( array( 'state' => array() ) ), 'full', 'a job from before plugin 1.3.0 was a full publish' );
eq( Shipcove_Jobs::scope( array( 'state' => array( 'scope' => 'files' ) ) ), 'files', 'a files-only job says so' );
eq( Shipcove_Jobs::scope( array( 'state' => array( 'scope' => 'other' ) ) ), 'full', 'an unknown scope is treated as full' );
eq( Shipcove_Jobs::backup_scope( array( 'database' => false, 'dirs' => array( 'themes' ) ) ), 'files', 'a backup without a database dump rolls back files only' );
eq( Shipcove_Jobs::backup_scope( array( 'dirs' => array(), 'createdDirs' => array() ) ), 'database', 'a backup without folders rolls back the database only' );
eq( Shipcove_Jobs::backup_scope( array( 'dirs' => array(), 'createdDirs' => array( 'fonts' ) ) ), 'full', 'a backup of a publish that added a folder rolls back everything' );
eq( Shipcove_Jobs::backup_scope( array( 'dirs' => array( 'themes' ) ) ), 'full', 'a backup from before plugin 1.3.0 has a database dump and folders' );

// ---------------------------------------------------------------------------
group( 'SQL reader' );
$sql = "-- comment; with semicolon\n"
	. "/*!40101 SET NAMES utf8mb4 */;\n"
	. "# hash comment ;\n"
	. "CREATE TABLE `wp_a` (`x` text) /* c;omment */;\n"
	. "INSERT INTO `wp_a` VALUES ('semi;colon'),('it''s'),('back\\\\slash'),('esc\\'aped;'),(\"dq;\\\"x\");\n"
	. "INSERT INTO wp_a VALUES ('multi\nline;\n')\n";
file_put_contents( "$dir/a.sql", $sql );
$rd    = new Shipcove_SQL_Reader( "$dir/a.sql" );
$stmts = array();
while ( null !== ( $s = $rd->next() ) ) {
	$stmts[] = trim( $s );
}
eq( count( $stmts ), 4, 'splits into 4 statements' );
ok( false !== strpos( $stmts[2], "('esc\\'aped;')" ), 'keeps ; inside quoted strings with escapes' );
ok( "INSERT INTO wp_a VALUES ('multi\nline;\n')" === $stmts[3], 'last statement without ";" is returned' );

$rd = new Shipcove_SQL_Reader( "$dir/a.sql" );
$rd->next();
$rd->next();
$off   = $rd->offset();
$rd2   = new Shipcove_SQL_Reader( "$dir/a.sql", $off );
$rest  = array();
while ( null !== ( $s = $rd2->next() ) ) {
	$rest[] = trim( $s );
}
eq( $rest, array_slice( $stmts, 2 ), 'resuming at offset() gives the remaining statements' );

file_put_contents( "$dir/php.sql", "<?php exit; ?>\nCREATE TABLE wp_b (x int);\n" );
$rd = new Shipcove_SQL_Reader( "$dir/php.sql", 0, 16777216, true );
eq( trim( $rd->next() ), 'CREATE TABLE wp_b (x int)', 'skips the <?php exit; ?> header of backup dumps' );

file_put_contents( "$dir/bad.sql", "INSERT INTO wp_a VALUES ('never closed);\n" );
$rd = new Shipcove_SQL_Reader( "$dir/bad.sql" );
try {
	$rd->next();
	ok( false, 'unterminated string throws' );
} catch ( RuntimeException $e ) {
	ok( true, 'unterminated string throws' );
}
file_put_contents( "$dir/big.sql", "INSERT INTO wp_a VALUES ('" . str_repeat( 'x', 5000 ) . "');\n" );
$rd = new Shipcove_SQL_Reader( "$dir/big.sql", 0, 1000 );
try {
	$rd->next();
	ok( false, 'statement over the size limit throws' );
} catch ( RuntimeException $e ) {
	ok( true, 'statement over the size limit throws' );
}
// Statement spanning the 1 MiB read block boundary.
$long = "INSERT INTO wp_a VALUES ('" . str_repeat( 'é;', 700000 ) . "');\nINSERT INTO wp_a VALUES ('z');\n";
file_put_contents( "$dir/long.sql", $long );
$rd = new Shipcove_SQL_Reader( "$dir/long.sql" );
$s1 = $rd->next();
$s2 = $rd->next();
ok( strlen( $s1 ) > 2 * 1048576 && false !== strpos( $s2, "('z')" ), 'statement larger than the read block is kept whole' );

// ---------------------------------------------------------------------------
group( 'SQL importer: allowed statements' );
function importer( &$ran, &$warnings, $collations = null ) {
	$ran      = array();
	$warnings = array();
	return new Shipcove_SQL_Importer(
		array(
			'src_prefix' => 'wp_',
			'dst_prefix' => 'wpt123_',
			'collations' => $collations,
			'execute'    => function ( $q ) use ( &$ran ) {
				$ran[] = $q;
			},
			'warn'       => function ( $w ) use ( &$warnings ) {
				$warnings[] = $w;
			},
		)
	);
}
$imp = importer( $ran, $warnings );
eq( $imp->handle( '/*!40101 SET NAMES utf8mb4 */' ), 'ignored', 'conditional SET is ignored' );
eq( $imp->handle( 'SET @OLD_UNIQUE_CHECKS=@@UNIQUE_CHECKS, UNIQUE_CHECKS=0' ), 'ignored', 'session SET is ignored' );
eq( $imp->handle( 'LOCK TABLES `wp_posts` WRITE' ), 'ignored', 'LOCK TABLES is ignored' );
eq( $imp->handle( '/*!40000 ALTER TABLE `wp_posts` DISABLE KEYS */' ), 'ignored', 'ALTER TABLE DISABLE KEYS is ignored' );
eq( $imp->handle( 'DROP TABLE IF EXISTS `wp_posts`' ), 'executed', 'DROP TABLE IF EXISTS is allowed' );
eq( end( $ran ), 'DROP TABLE IF EXISTS `wpt123_posts`', 'DROP is rewritten to the temporary prefix' );
$create = "CREATE TABLE `wp_postmeta` (\n  `meta_id` bigint(20) unsigned NOT NULL AUTO_INCREMENT,\n  `meta_key` varchar(255) DEFAULT NULL,\n  `meta_value` longtext DEFAULT NULL,\n  `d` datetime NOT NULL DEFAULT '0000-00-00 00:00:00',\n  `t` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),\n  `e` enum('a','b(c)') DEFAULT 'a',\n  PRIMARY KEY (`meta_id`),\n  KEY `meta_key` (`meta_key`(191))\n) ENGINE=InnoDB AUTO_INCREMENT=5 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_520_ci";
eq( $imp->handle( $create ), 'executed', 'a real mysqldump CREATE TABLE is allowed' );
ok( 0 === strpos( end( $ran ), 'CREATE TABLE `wpt123_postmeta` (' ), 'CREATE is rewritten to the temporary prefix' );
eq( $imp->handle( "INSERT INTO `wp_postmeta` VALUES (1,'k','v;\\'x',NULL,0x41,X'42',b'1',-1.5e3,'2026-01-01'),(2,_utf8mb4'k2',N'v',TRUE,FALSE,NULL,NULL,NULL,'')" ), 'executed', 'INSERT with literal values is allowed' );
ok( 0 === strpos( end( $ran ), 'INSERT INTO `wpt123_postmeta` VALUES (1,' ), 'INSERT is rewritten to the temporary prefix' );
eq( $imp->handle( "INSERT INTO wp_postmeta (`meta_id`, meta_key) VALUES (3,'a')" ), 'executed', 'INSERT with a column list is allowed' );
eq( $imp->handle( "REPLACE INTO `wp_postmeta` VALUES (3,'a')" ), 'executed', 'REPLACE INTO is allowed' );
eq( $imp->handle( 'CREATE TABLE `wp_shipcove_jobs` (id int)' ), 'skipped', 'the source copy of Shipcove tables is skipped' );
$fk = "CREATE TABLE `wp_child` (\n `id` int NOT NULL,\n `p` int,\n PRIMARY KEY (`id`),\n CONSTRAINT `fk1` FOREIGN KEY (`p`) REFERENCES `wp_parent` (`id`) ON DELETE CASCADE\n) ENGINE=InnoDB";
eq( $imp->handle( $fk ), 'executed', 'FOREIGN KEY constraints are removed, table is created' );
ok( false === stripos( end( $ran ), 'FOREIGN' ) && (bool) $warnings, 'the constraint is gone and a warning is given' );
eq( $imp->handle( "CREATE TABLE `wp_x` (`a` int) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 /*!80016 DEFAULT ENCRYPTION='N' */" ), 'executed', 'harmless MySQL 8 table option comment is accepted' );
ok( false === strpos( end( $ran ), '/*' ), 'and removed from the executed statement' );

$imp = importer( $ran, $warnings, array( 'utf8mb4_unicode_ci', 'utf8mb4_general_ci', 'utf8_unicode_ci' ) );
$imp->handle( 'CREATE TABLE `wp_c` (`a` text COLLATE utf8mb4_0900_ai_ci) DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci' );
ok( false === strpos( end( $ran ), '0900' ) && false !== strpos( end( $ran ), 'utf8mb4_unicode_ci' ), 'unknown collation utf8mb4_0900_ai_ci is mapped to utf8mb4_unicode_ci' );

// The real mariadb-dump of the test source site, if present.
$real = getenv( 'SHIPCOVE_TEST_DUMP' );
if ( $real && is_file( $real ) ) {
	$imp = importer( $ran, $warnings );
	$rd  = new Shipcove_SQL_Reader( $real );
	$n   = 0;
	while ( null !== ( $s = $rd->next() ) ) {
		$imp->handle( $s );
		$n++;
	}
	ok( $imp->executed > 10, "the real mariadb-dump file imports ($n statements, {$imp->executed} executed)" );
}

// ---------------------------------------------------------------------------
group( 'SQL importer: rejected statements' );
$bad = array(
	'GRANT ALL ON *.* TO x'                                                       => 'GRANT',
	'DROP DATABASE prod'                                                          => 'DROP DATABASE',
	'DROP TABLE `wp_posts`; DROP TABLE x'                                         => 'two statements in one',
	'DROP TABLE `prd_users`'                                                      => 'DROP of a table without the package prefix',
	'CREATE TABLE `wp_e` SELECT * FROM mysql.user'                                => 'CREATE TABLE … SELECT',
	'CREATE TABLE `wp_e` LIKE `wp_posts`'                                         => 'CREATE TABLE … LIKE',
	'CREATE TABLE `wp_e` (a int) SELECT 1'                                        => 'CREATE TABLE (…) SELECT',
	'CREATE TABLE `wp_e` (a int) ENGINE=FEDERATED CONNECTION=\'mysql://x\''        => 'FEDERATED engine',
	"CREATE TABLE `wp_e` (a int) DATA DIRECTORY='/tmp'"                           => 'DATA DIRECTORY',
	'CREATE TABLE `wp_e` (a int) /*!50100 PARTITION BY HASH(a) */'                => 'partitions in a version comment',
	'CREATE TABLE `wp_e` (a int /*!, b int */)'                                   => 'version comment inside the column list',
	'CREATE TABLE `wp_e` (a int /*M!100000 , b int */)'                           => 'MariaDB version comment inside the column list',
	'CREATE TABLE `wp_e` (a text AS (load_file(\'/etc/passwd\')))'                => 'generated column',
	'CREATE TABLE `wp_e` (a text DEFAULT (load_file(\'/etc/passwd\')))'           => 'expression default',
	'CREATE TABLE `wp_e` (a int, CHECK (a > 0))'                                  => 'CHECK constraint',
	'CREATE TABLE `wp_e` (a int REFERENCES wp_b(id))'                             => 'column REFERENCES',
	'CREATE TABLE `prd_e` (a int)'                                                => 'CREATE without the package prefix',
	'CREATE TABLE `wp_e;x` (a int)'                                               => 'bad characters in a table name',
	"INSERT INTO `wp_posts` VALUES (now())"                                       => 'function call in INSERT',
	"INSERT INTO `wp_posts` VALUES ((SELECT 1))"                                  => 'subquery in INSERT',
	"INSERT INTO `wp_posts` VALUES (1) ON DUPLICATE KEY UPDATE ID=2"              => 'ON DUPLICATE KEY UPDATE',
	"INSERT INTO `wp_posts` SELECT * FROM mysql.user"                             => 'INSERT … SELECT',
	"INSERT INTO `wp_posts` VALUES (1 /*!, (SELECT 1) */)"                        => 'version comment inside VALUES',
	"INSERT INTO `wp_posts` VALUES (@a)"                                          => 'variable in INSERT',
	"INSERT INTO `prd_users` VALUES (1)"                                          => 'INSERT without the package prefix',
	"UPDATE `wp_options` SET option_value='x'"                                    => 'UPDATE',
	"DELETE FROM `wp_options`"                                                    => 'DELETE',
	"TRUNCATE `wp_options`"                                                       => 'TRUNCATE',
	"ALTER TABLE `wp_options` ADD x int"                                          => 'ALTER TABLE ADD',
	"LOAD DATA INFILE '/etc/passwd' INTO TABLE wp_x"                              => 'LOAD DATA',
	"SELECT * FROM wp_users INTO OUTFILE '/tmp/x'"                                => 'SELECT INTO OUTFILE',
	'SET GLOBAL general_log = 1'                                                  => 'SET GLOBAL',
	'/*!40101 SET GLOBAL sql_mode = 1 */'                                         => 'SET GLOBAL in a version comment',
	"SET PASSWORD = 'x'"                                                          => 'SET PASSWORD',
	"/*!50003 CREATE TRIGGER t BEFORE INSERT ON wp_x FOR EACH ROW SET @a=1 */"    => 'trigger in a version comment',
	'CREATE PROCEDURE p() BEGIN END'                                              => 'stored procedure',
	'CREATE VIEW wp_v AS SELECT 1'                                                => 'view',
	'USE mysql'                                                                   => 'USE',
	'CALL p()'                                                                    => 'CALL',
	'HANDLER wp_x OPEN'                                                           => 'HANDLER',
);
foreach ( $bad as $q => $label ) {
	$imp = importer( $ran, $warnings );
	try {
		$imp->handle( $q );
		ok( false, "rejects $label" );
	} catch ( Shipcove_SQL_Exception $e ) {
		ok( empty( $ran ), "rejects $label" );
	}
}

// ---------------------------------------------------------------------------
group( 'URL search/replace' );
$sr = new Shipcove_Search_Replace( 'http://localhost:8881', 'https://example.com' );
$plain_cases = array(
	'http://localhost:8881'                              => 'https://example.com',
	'see http://localhost:8881/about/.'                  => 'see https://example.com/about/.',
	'https://localhost:8881/x'                           => 'https://example.com/x',
	'HTTP://LOCALHOST:8881/x'                            => 'https://example.com/x',
	'{"u":"http:\/\/localhost:8881\/a"}'                 => '{"u":"https:\/\/example.com\/a"}',
	'u=http%3A%2F%2Flocalhost%3A8881%2Fa'                => 'u=https%3A%2F%2Fexample.com%2Fa',
	'u=http%3a%2f%2flocalhost%3a8881%2fa'                => 'u=https%3A%2F%2Fexample.com%2fa',
	'<img src="//localhost:8881/i.png">'                 => '<img src="//example.com/i.png">',
	'"\/\/localhost:8881\/i.png"'                        => '"\/\/example.com\/i.png"',
	'http://localhost:88810/x'                           => 'http://localhost:88810/x',
	'http://localhost:8881.evil.com/'                    => 'http://localhost:8881.evil.com/',
	'http://localhost:8881-x/'                           => 'http://localhost:8881-x/',
	'http://localhost:8881a'                             => 'http://localhost:8881a',
	'Our website address is: http://localhost:8881.'     => 'Our website address is: https://example.com.',
	'(http://localhost:8881.) and http://localhost:8881...' => '(https://example.com.) and https://example.com...',
	'http://localhost:8881.co'                           => 'http://localhost:8881.co',
	'http://localhost:8881?x=1'                          => 'https://example.com?x=1',
	'http://localhost:8881#top'                          => 'https://example.com#top',
	'no url here'                                        => 'no url here',
);
foreach ( $plain_cases as $in => $want ) {
	eq( $sr->replace( $in ), $want, 'replace ' . $in );
}

$val = serialize( array( 'home' => 'http://localhost:8881', 'n' => 5, 'deep' => array( 'x' => 'http://localhost:8881/é' ), 'f' => 1.5, 'b' => true, 'nul' => null ) );
$out = $sr->replace( $val );
$un  = @unserialize( $out );
ok( is_array( $un ) && 'https://example.com' === $un['home'] && 'https://example.com/é' === $un['deep']['x'] && 5 === $un['n'], 'serialized array: URLs replaced and string lengths fixed' );

$nested = serialize( array( 'inner' => serialize( array( 'u' => 'http://localhost:8881/in' ) ) ) );
$un     = @unserialize( $sr->replace( $nested ) );
ok( is_array( $un ) && is_array( @unserialize( $un['inner'] ) ) && 'https://example.com/in' === unserialize( $un['inner'] )['u'], 'serialized string inside serialized data is fixed too' );

class Shipcove_Test_Obj {
	public $pub = 'http://localhost:8881/pub';
	protected $prot = 'http://localhost:8881/prot';
	private $priv = 'http://localhost:8881/priv';
	public function get() {
		return array( $this->pub, $this->prot, $this->priv );
	}
}
$obj = serialize( array( 'o' => new Shipcove_Test_Obj() ) );
$un  = @unserialize( $sr->replace( $obj ) );
ok( isset( $un['o'] ) && array( 'https://example.com/pub', 'https://example.com/prot', 'https://example.com/priv' ) === $un['o']->get(), 'object with public, protected and private properties' );

$unknown = str_replace( 'Shipcove_Test_Obj', 'Not_A_Loaded_Clss', $obj ); // Same length, so the serialized data stays valid.
$res     = $sr->replace( $unknown );
ok( false !== strpos( $res, 'O:17:"Not_A_Loaded_Clss"' ) && false !== strpos( $res, 'https://example.com/priv' ) && false !== @unserialize( $res ), 'object of a class that is not loaded keeps its class name and is never instantiated' );

$broken = 's:99:"http://localhost:8881/wrong-length";';
$before = $sr->bad_serialized;
eq( $sr->replace( $broken ), $broken, 'serialized data with a wrong length is left unchanged' );
ok( $sr->bad_serialized === $before + 1, 'and is counted as bad serialized data' );

$json_in_ser = serialize( array( 'j' => json_encode( array( 'u' => 'http://localhost:8881/j' ) ) ) );
$un          = @unserialize( $sr->replace( $json_in_ser ) );
ok( is_array( $un ) && 'https://example.com/j' === json_decode( $un['j'], true )['u'], 'JSON inside serialized data' );

$sr2 = new Shipcove_Search_Replace( 'http://localhost:8881', 'https://example.com/$1\\x' );
eq( $sr2->replace( 'http://localhost:8881/a' ), 'https://example.com/$1\\x/a', 'replacement text with $ and \\ is inserted literally' );

$sr3 = new Shipcove_Search_Replace( 'http://localhost:8881/sub', 'https://example.com' );
eq( $sr3->replace( 'http://localhost:8881/sub/page http://localhost:8881/subway http://localhost:8881/other' ), 'https://example.com/page http://localhost:8881/subway http://localhost:8881/other', 'source URL with a path only replaces that path' );

ok( $sr->might_match( 'xx LOCALHOST:8881 yy' ) && ! $sr->might_match( 'nothing' ), 'quick pre-check finds the host' );

$sr4 = new Shipcove_Search_Replace( 'http://localhost:8881', 'https://example.net/projects/site' );
eq( $sr4->replace( 'http://localhost:8881/wp-content/a.jpg http://localhost:8881' ), 'https://example.net/projects/site/wp-content/a.jpg https://example.net/projects/site', 'target in a subfolder of its domain: plain URLs' );
eq( $sr4->replace( '{"u":"http:\\/\\/localhost:8881\\/p"}' ), '{"u":"https:\\/\\/example.net\\/projects\\/site\\/p"}', 'target in a subfolder: JSON-escaped URLs' );
$un4 = unserialize( $sr4->replace( serialize( array( 'home' => 'http://localhost:8881/', 'img' => '//localhost:8881/x.png' ) ) ) );
ok( is_array( $un4 ) && 'https://example.net/projects/site/' === $un4['home'] && '//example.net/projects/site/x.png' === $un4['img'], 'target in a subfolder: serialized data keeps valid lengths' );

// ---------------------------------------------------------------------------
group( 'Plugin headers (what WordPress sees after an upload)' );
// After Plugins > Add New > Upload Plugin, WordPress points the Activate
// button at the first file, by plugin name, that get_plugins('/<folder>')
// finds: every .php file in the folder and one folder below it that has a
// "Plugin Name:" header. Activation then accepts only files at most one folder
// deep in wp-content/plugins. So the main file must be the only one.
$plugin_dir = dirname( __DIR__, 2 ) . '/shipcove-receiver';
$with_names = array();
foreach ( array_merge( glob( $plugin_dir . '/*.php' ), glob( $plugin_dir . '/*/*.php' ) ) as $file ) {
	$data = file_get_contents( $file, false, null, 0, 8192 );
	$data = str_replace( "\r", "\n", $data );
	// The pattern WordPress' get_file_data() uses for each header.
	if ( preg_match( '/^(?:[ \t]*<\?php)?[ \t\/*#@]*' . preg_quote( 'Plugin Name', '/' ) . ':(.*)$/mi', $data, $m ) && '' !== trim( $m[1] ) ) {
		$with_names[] = substr( $file, strlen( $plugin_dir ) + 1 );
	}
}
eq( $with_names, array( 'shipcove-receiver.php' ), 'only shipcove-receiver.php carries a plugin header' );

preg_match( '/^ \* Version:\s*([0-9.]+)/m', file_get_contents( $plugin_dir . '/shipcove-receiver.php' ), $vm );
define( 'SHIPCOVE_RECEIVER_VERSION', $vm[1] );
ok( false !== strpos( file_get_contents( $plugin_dir . '/shipcove-receiver.php' ), "define( 'SHIPCOVE_RECEIVER_VERSION', '" . $vm[1] . "' );" ), 'version constant matches the header (' . $vm[1] . ')' );
preg_match( '/^Stable tag:\s*([0-9.]+)/m', file_get_contents( $plugin_dir . '/readme.txt' ), $sm );
eq( isset( $sm[1] ) ? $sm[1] : null, $vm[1], 'readme.txt stable tag matches the plugin version' );

group( 'Must-use guard' );
$guard = Shipcove_Maintenance::guard_contents( $plugin_dir . '/mu/shipcove-guard.php' );
ok( is_string( $guard ) && 0 === strpos( $guard, "<?php\n/**\n * Plugin Name: Shipcove Guard\n" ), 'installed guard starts with its plugin header' );
ok( false !== strpos( (string) $guard, ' * Version: ' . SHIPCOVE_RECEIVER_VERSION . "\n" ), 'installed guard carries the receiver version' );
ok( 1 === substr_count( (string) $guard, 'Plugin Name:' ) && false === strpos( (string) $guard, 'has no plugin header on purpose' ), 'source comment is replaced, one header only' );
ok( false !== strpos( (string) $guard, "define( 'SHIPCOVE_GUARD_LOADED', true );" ), 'installed guard keeps the code' );
eq( Shipcove_Maintenance::guard_contents( $plugin_dir . '/no-such-file.php' ), false, 'missing source gives false' );
$gdir = tmpdir();
file_put_contents( $gdir . '/shipcove-guard.php', (string) $guard );
exec( escapeshellarg( PHP_BINARY ) . ' -l ' . escapeshellarg( $gdir . '/shipcove-guard.php' ) . ' 2>&1', $lint_out, $lint_rc );
eq( $lint_rc, 0, 'installed guard is valid PHP' );
// Load it (no flags present, so it does nothing) and check its API test on
// sites at the top of a domain and in a subfolder of one.
define( 'WP_CONTENT_DIR', $gdir );
define( 'WP_PLUGIN_DIR', $gdir . '/plugins' );
require $gdir . '/shipcove-guard.php';
$api_cases = array(
	array( '/wp-json/shipcove/v1/status', array(), true ),
	array( '/projects/site/wp-json/shipcove/v1/status', array(), true ),
	array( '/projects/site/?rest_route=/shipcove/v1/status', array( 'rest_route' => '/shipcove/v1/status' ), true ),
	array( '/projects/site/', array(), false ),
	array( '/projects/site/wp-json/wp/v2/posts', array(), false ),
	// The namespace older WPShip apps call.
	array( '/wp-json/wpship/v1/status', array(), true ),
	array( '/projects/site/?rest_route=/wpship/v1/deployments', array( 'rest_route' => '/wpship/v1/deployments' ), true ),
);
foreach ( $api_cases as $c ) {
	$_SERVER['REQUEST_URI'] = $c[0];
	$_GET                   = $c[1];
	eq( shipcove_guard_is_api_request(), $c[2], 'guard: ' . $c[0] . ( $c[2] ? ' is' : ' is not' ) . ' a Shipcove API request' );
}
$_GET = array();
unset( $_SERVER['REQUEST_URI'] );

group( 'Maintenance mode lets administrators in' );
$kind_cases = array(
	array( '/', 'site' ),
	array( '/about/?x=1', 'site' ),
	array( '/projects/site/wp-login.php', 'login' ),
	array( '/wp-login.php?action=logout', 'login' ),
	array( '/wp-admin', 'admin' ),
	array( '/wp-admin/', 'admin' ),
	array( '/projects/site/wp-admin/options-general.php?page=shipcove-receiver', 'admin' ),
	array( '/wp-admin/admin-ajax.php', 'admin_action' ),
	array( '/projects/site/wp-admin/admin-post.php', 'admin_action' ),
	array( '/wp-json/shipcove/v1/status', 'api' ),
	array( '/xmlrpc.php', 'site' ),
	array( '/wp-cron.php', 'site' ),
	array( '/blog/wp-admin-tips/', 'site' ),
);
foreach ( $kind_cases as $c ) {
	$_SERVER['REQUEST_URI'] = $c[0];
	eq( shipcove_guard_request_kind(), $c[1], 'request kind of ' . $c[0] );
}
unset( $_SERVER['REQUEST_URI'] );

$_COOKIE = array( 'wordpress_test_cookie' => 'WP Cookie check' );
ok( ! shipcove_guard_has_login_cookie(), 'the test cookie is not a login' );
$_COOKIE = array( 'wordpress_logged_in_0123456789abcdef' => 'admin|1|x|y' );
ok( shipcove_guard_has_login_cookie(), 'a wordpress_logged_in_ cookie counts as a possible login' );
$_COOKIE = array();

$decide_cases = array(
	array( 'api', false, 'pass' ),
	array( 'login', false, 'pass' ),
	array( 'site', false, 'block' ),
	array( 'admin_action', false, 'block' ),
	array( 'admin', false, 'login' ),
	array( 'site', true, 'user' ),
	array( 'admin', true, 'user' ),
	array( 'admin_action', true, 'user' ),
);
foreach ( $decide_cases as $c ) {
	eq( shipcove_guard_decide( $c[0], $c[1] ), $c[2], 'during maintenance, ' . $c[0] . ( $c[1] ? ' with' : ' without' ) . ' a login cookie: ' . $c[2] );
}
eq( shipcove_guard_login_url( '/wp-admin/' ), '/wp-login.php?redirect_to=%2Fwp-admin%2F', 'login address for wp-admin at the top of the domain' );
eq( shipcove_guard_login_url( '/projects/site/wp-admin/options-general.php?page=shipcove-receiver' ), '/projects/site/wp-login.php?redirect_to=%2Fprojects%2Fsite%2Fwp-admin%2Foptions-general.php%3Fpage%3Dshipcove-receiver', 'login address for wp-admin in a subfolder, coming back to the same screen' );
ok( 0 === strpos( shipcove_guard_login_url( '/x/..//evil.example/wp-admin/' ), '/x/..//evil.example/wp-login.php' ) && 0 === strpos( shipcove_guard_login_url( '//evil.example/wp-admin/' ), '/wp-login.php?' ), 'login address never points at another host' );
$_SERVER['REQUEST_URI'] = '//evil.example//wp-admin/';
ok( 0 === strpos( shipcove_guard_login_url( $_SERVER['REQUEST_URI'] ), '/' ) && 0 !== strpos( shipcove_guard_login_url( $_SERVER['REQUEST_URI'] ), '//' ), 'login address for a request starting with // stays on this site (' . shipcove_guard_login_url( $_SERVER['REQUEST_URI'] ) . ')' );
unset( $_SERVER['REQUEST_URI'] );
eq( shipcove_guard_login_url( '/projects/site/wp-admin' ), '/projects/site/wp-login.php?redirect_to=%2Fprojects%2Fsite%2Fwp-admin', 'login address for /wp-admin without a slash' );

// The guard as a web server runs it: PHP's built-in server, a stand-in for
// WordPress that loads the installed guard like wp-settings.php loads
// must-use plugins, then fires plugins_loaded with a user taken from a cookie.
$web = tmpdir();
mkdir( $web . '/wp-content' );
mkdir( $web . '/wp-content/mu-plugins' );
file_put_contents( $web . '/wp-content/mu-plugins/shipcove-guard.php', (string) $guard );
file_put_contents(
	$web . '/router.php',
	'<?php
define( "ABSPATH", __DIR__ . "/" );
define( "WP_CONTENT_DIR", __DIR__ . "/wp-content" );
define( "WP_PLUGIN_DIR", __DIR__ . "/wp-content/plugins" );
$GLOBALS["hooks"] = array();
function add_action( $hook, $cb, $prio = 10 ) { $GLOBALS["hooks"][ $hook ][ $prio ][] = $cb; }
function add_filter( $hook, $cb, $prio = 10 ) { add_action( $hook, $cb, $prio ); }
function do_action( $hook ) { if ( empty( $GLOBALS["hooks"][ $hook ] ) ) { return; } ksort( $GLOBALS["hooks"][ $hook ] ); foreach ( $GLOBALS["hooks"][ $hook ] as $cbs ) { foreach ( $cbs as $cb ) { call_user_func( $cb ); } } }
$role = "";
foreach ( $_COOKIE as $k => $v ) { if ( 0 === strpos( $k, "wordpress_logged_in_" ) ) { $role = (string) $v; } }
function is_user_logged_in() { global $role; return "administrator" === $role || "subscriber" === $role; }
function current_user_can( $cap ) { global $role; return "manage_options" === $cap && "administrator" === $role; }
require WP_CONTENT_DIR . "/mu-plugins/shipcove-guard.php";
echo "PLUGINS-LOADING\n";
do_action( "plugins_loaded" );
echo "WORDPRESS-PAGE\n";
'
);
$sock = stream_socket_server( 'tcp://127.0.0.1:0' );
$port = (int) substr( strrchr( stream_socket_get_name( $sock, false ), ':' ), 1 );
fclose( $sock );
$server = proc_open( array( PHP_BINARY, '-S', '127.0.0.1:' . $port, '-t', $web, $web . '/router.php' ), array( array( 'pipe', 'r' ), array( 'file', $web . '/server.log', 'a' ), array( 'file', $web . '/server.log', 'a' ) ), $pipes );
$http = function ( $path, $role = '' ) use ( $port ) {
	$ctx = stream_context_create(
		array(
			'http' => array(
				'ignore_errors'   => true,
				'follow_location' => 0,
				'header'          => '' !== $role ? 'Cookie: wordpress_logged_in_abc=' . $role : '',
			),
		)
	);
	$body = @file_get_contents( 'http://127.0.0.1:' . $port . $path, false, $ctx );
	$hdrs = isset( $http_response_header ) ? $http_response_header : array();
	$code = 0;
	$loc  = '';
	foreach ( $hdrs as $h ) {
		if ( preg_match( '#^HTTP/\S+\s+(\d+)#', $h, $m ) ) {
			$code = (int) $m[1];
		} elseif ( 0 === stripos( $h, 'Location:' ) ) {
			$loc = trim( substr( $h, 9 ) );
		}
	}
	return array( $code, (string) $body, $loc );
};
for ( $i = 0; $i < 50 && 0 === $http( '/' )[0]; $i++ ) {
	usleep( 100000 );
}
eq( $http( '/' )[0], 200, 'test server: no maintenance flag, the site loads' );
file_put_contents( $web . '/wp-content/shipcove-maintenance.flag', (string) time() );
$r = $http( '/' );
ok( 503 === $r[0] && false !== strpos( $r[1], 'We are updating this site.' ) && false === strpos( $r[1], 'PLUGINS-LOADING' ), 'maintenance: a visitor gets the maintenance page before any plugin loads' );
ok( false !== strpos( $r[1], '<svg class="logo"' ) && strpos( $r[1], '<svg class="logo"' ) < strpos( $r[1], '<h1>We are updating this site.</h1>' ), 'maintenance: the Shipcove logo appears above the heading' );
$r = $http( '/wp-admin/admin-ajax.php' );
eq( $r[0], 503, 'maintenance: admin-ajax without a login is blocked' );
$r = $http( '/wp-admin/options-general.php?page=shipcove-receiver' );
ok( 302 === $r[0] && '/wp-login.php?redirect_to=%2Fwp-admin%2Foptions-general.php%3Fpage%3Dshipcove-receiver' === $r[2], 'maintenance: wp-admin without a login goes to the login page (' . $r[0] . ' ' . $r[2] . ')' );
$r = $http( '/wp-login.php' );
ok( 200 === $r[0] && false !== strpos( $r[1], 'WORDPRESS-PAGE' ), 'maintenance: the login page works' );
$r = $http( '/wp-json/shipcove/v1/status' );
ok( 200 === $r[0] && false !== strpos( $r[1], 'WORDPRESS-PAGE' ), 'maintenance: the Shipcove API works' );
$r = $http( '/wp-admin/options-general.php?page=shipcove-receiver', 'administrator' );
ok( 200 === $r[0] && false !== strpos( $r[1], 'WORDPRESS-PAGE' ), 'maintenance: an administrator can open Settings > Shipcove' );
$r = $http( '/wp-admin/admin-ajax.php', 'administrator' );
eq( $r[0], 200, 'maintenance: admin-ajax works for an administrator' );
$r = $http( '/', 'administrator' );
eq( $r[0], 200, 'maintenance: an administrator can view the site' );
$r = $http( '/', 'subscriber' );
ok( 503 === $r[0] && false === strpos( $r[1], 'WORDPRESS-PAGE' ), 'maintenance: a logged-in subscriber gets the maintenance page' );
$r = $http( '/wp-admin/', 'subscriber' );
eq( $r[0], 503, 'maintenance: a subscriber cannot use wp-admin' );
$r = $http( '/wp-admin/', 'expired' );
ok( 302 === $r[0] && 0 === strpos( $r[2], '/wp-login.php?redirect_to=' ), 'maintenance: wp-admin with an expired login cookie goes to the login page' );
file_put_contents( $web . '/wp-content/shipcove-maintenance.flag', (string) ( time() - 1801 ) );
eq( $http( '/' )[0], 200, 'maintenance: a flag older than 30 minutes is ignored' );
unlink( $web . '/wp-content/shipcove-maintenance.flag' );
proc_terminate( $server );
proc_close( $server );

group( 'Updating the plugin updates the installed guard' );
define( 'SHIPCOVE_RECEIVER_DIR', $plugin_dir );
$mu = tmpdir();
file_put_contents( $mu . '/shipcove-guard.php', "<?php\n/**\n * Plugin Name: Shipcove Guard\n * Version: 1.0.1\n */\n// old guard that locks administrators out\n" );
ok( Shipcove_Maintenance::install_guard( $mu ), 'install_guard() over an older guard succeeds' );
eq( file_get_contents( $mu . '/shipcove-guard.php' ), $guard, 'the older guard is replaced with this version' );
ok( Shipcove_Maintenance::install_guard( $mu ), 'installing again when it is current is a no-op' );
eq( glob( $mu . '/.shipcove-guard-*' ), array(), 'no temporary files are left behind' );

// ---------------------------------------------------------------------------
group( 'Data folder for packages and backups' );
eq( Shipcove_Storage::private_data_path( '/var/www/vhosts/example.net/httpdocs/', '' ), array( '/var/www/vhosts/example.net/private', 'shipcove' ), 'site at the top of its domain: private/shipcove next to httpdocs' );
eq( Shipcove_Storage::private_data_path( '/var/www/vhosts/example.net/httpdocs', '/' ), array( '/var/www/vhosts/example.net/private', 'shipcove' ), 'a bare "/" path is the top of the domain' );
$a = Shipcove_Storage::private_data_path( '/var/www/vhosts/example.net/httpdocs/projects/triztek/', '/projects/triztek' );
$b = Shipcove_Storage::private_data_path( '/var/www/vhosts/example.net/httpdocs/projects/other/', '/projects/other' );
ok( is_array( $a ) && '/var/www/vhosts/example.net/private' === $a[0] && 1 === preg_match( '/^shipcove-projects-triztek-[0-9a-f]{6}$/', $a[1] ), 'site in a subfolder: the domain\'s private folder, outside httpdocs (' . ( is_array( $a ) ? $a[1] : 'null' ) . ')' );
ok( is_array( $a ) && is_array( $b ) && $a[0] === $b[0] && $a[1] !== $b[1], 'sites side by side in one domain get separate folders' );
$c1 = Shipcove_Storage::private_data_path( '/srv/h/projects/a-b/', '/projects/a-b' );
$c2 = Shipcove_Storage::private_data_path( '/srv/h/projects-a/b/', '/projects-a/b' );
ok( $c1[1] !== $c2[1], 'paths that look alike as folder names still get separate folders' );
eq( Shipcove_Storage::private_data_path( 'C:\\Inetpub\\vhosts\\example.net\\httpdocs\\projects\\site\\', '/projects/site' )[0], 'C:/Inetpub/vhosts/example.net/private', 'Windows paths' );
eq( Shipcove_Storage::private_data_path( '/var/www/html/', '/projects/site' ), null, 'folder that does not match the address: no private folder' );
eq( Shipcove_Storage::private_data_path( '/site', '/site' ), null, 'no room for a document root: no private folder' );
ok( Shipcove_Storage::is_shared_legacy_dir( '/h/httpdocs/projects/private/shipcove', '/h/httpdocs/projects/site/', '/projects/site' ), '1.0.0 folder of a subfolder site (shared, inside httpdocs) is not reused' );
ok( ! Shipcove_Storage::is_shared_legacy_dir( '/h/private/shipcove', '/h/httpdocs/', '' ), '1.0.0 folder of a site at the top of its domain is kept' );
ok( ! Shipcove_Storage::is_shared_legacy_dir( '/h/private/shipcove-projects-site-abcdef', '/h/httpdocs/projects/site/', '/projects/site' ), 'the new per-site folder is kept' );

// ---------------------------------------------------------------------------
group( 'Moving in from WPShip Receiver (the old name)' );
define( 'WPSHIP_UNIT_ONLY_OLD', 'old value' );
define( 'SHIPCOVE_UNIT_BOTH', 'new value' );
define( 'WPSHIP_UNIT_BOTH', 'old value' );
eq( Shipcove_Util::config( 'UNIT_ONLY_OLD' ), 'old value', 'a WPSHIP_ constant in wp-config.php still counts' );
eq( Shipcove_Util::config( 'UNIT_BOTH' ), 'new value', 'the SHIPCOVE_ constant wins when both are set' );
eq( Shipcove_Util::config( 'UNIT_NEITHER', 42 ), 42, 'the default when neither is set' );

/** Just enough of WP_REST_Request for Shipcove_Auth::auth_headers(). */
class Unit_Fake_Request {
	private $h;
	public function __construct( array $h ) {
		$this->h = $h;
	}
	public function get_header( $name ) {
		return isset( $this->h[ $name ] ) ? $this->h[ $name ] : null;
	}
}
$new_h = array( 'x_shipcove_key' => 'k1', 'x_shipcove_timestamp' => '1', 'x_shipcove_nonce' => 'n1', 'x_shipcove_signature' => 's1' );
$old_h = array( 'x_wpship_key' => 'k2', 'x_wpship_timestamp' => '2', 'x_wpship_nonce' => 'n2', 'x_wpship_signature' => 's2' );
eq( Shipcove_Auth::auth_headers( new Unit_Fake_Request( $new_h ) ), array( 'k1', '1', 'n1', 's1' ), 'X-Shipcove-* headers are read' );
eq( Shipcove_Auth::auth_headers( new Unit_Fake_Request( $old_h ) ), array( 'k2', '2', 'n2', 's2' ), 'X-WPShip-* headers from older apps are read' );
eq( Shipcove_Auth::auth_headers( new Unit_Fake_Request( $new_h + $old_h ) ), array( 'k1', '1', 'n1', 's1' ), 'with both, the new headers are used, never a mix' );
eq( Shipcove_Auth::auth_headers( new Unit_Fake_Request( array( 'x_shipcove_key' => 'k1' ) + $old_h ) ), array( 'k1', '', '', '' ), 'a partial new set is not filled up from the old one' );
eq( Shipcove_Auth::auth_headers( new Unit_Fake_Request( array() ) ), array( '', '', '', '' ), 'no headers' );

ok( Shipcove_REST::is_legacy_route( '/wpship/v1/status' ) && Shipcove_REST::is_legacy_route( '/wpship/v1' ), '/wpship/v1 routes are the old namespace' );
ok( ! Shipcove_REST::is_legacy_route( '/shipcove/v1/status' ) && ! Shipcove_REST::is_legacy_route( '/wpship/v10/x' ), 'others are not' );
eq(
	Shipcove_REST::to_legacy_names(
		array(
			'plugin'   => 'shipcove-receiver',
			'code'     => 'shipcove_busy',
			'data'     => array( 'status' => 409 ),
			'jobs'     => array( array( 'error' => array( 'code' => 'shipcove_disk_full', 'message' => 'Shipcove stays' ) ) ),
			'other'    => array( 'code' => 'rest_no_route' ),
		)
	),
	array(
		'plugin'   => 'wpship-receiver',
		'code'     => 'wpship_busy',
		'data'     => array( 'status' => 409 ),
		'jobs'     => array( array( 'error' => array( 'code' => 'wpship_disk_full', 'message' => 'Shipcove stays' ) ) ),
		'other'    => array( 'code' => 'rest_no_route' ),
	),
	'answers on /wpship/v1 use the names older apps check: plugin and error codes, at any depth'
);

eq( Shipcove_Package_Validator::classify( 'wp-content/plugins/wpship-receiver/wpship-receiver.php' )[0], 'skip', 'a WPShip Receiver folder in a package is not deployed' );
eq( Shipcove_Package_Validator::classify( 'wp-content/mu-plugins/wpship-guard.php' )[0], 'skip', 'nor its must-use guard' );
eq( Shipcove_Package_Validator::classify( 'wp-content/plugins/wpship-receiver-addon/a.php' )[0], 'deploy', 'a different plugin whose name starts the same is deployed' );

// ---------------------------------------------------------------------------
group( 'Request signing (test vector from docs/PROTOCOL.md)' );
$secret = 'cPTR-0rHUg1_yAjM2wEbbcjXWWIOJB2fXKTrTbKNBfg';
$sig    = Shipcove_Auth::sign( $secret, 'POST', '/shipcove/v1/deployments/01m9tehkp66bcrtjgb8hgwy9kc/chunks/0', '1797257733', 'abcdefghijklmnopqrstuvwx', 'hello' );
eq( Shipcove_Auth::string_to_sign( 'POST', '/shipcove/v1/deployments/01m9tehkp66bcrtjgb8hgwy9kc/chunks/0', '1797257733', 'abcdefghijklmnopqrstuvwx', 'hello' ), "POST\n/shipcove/v1/deployments/01m9tehkp66bcrtjgb8hgwy9kc/chunks/0\n1797257733\nabcdefghijklmnopqrstuvwx\n2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", 'string to sign' );
eq( $sig, hash_hmac( 'sha256', "POST\n/shipcove/v1/deployments/01m9tehkp66bcrtjgb8hgwy9kc/chunks/0\n1797257733\nabcdefghijklmnopqrstuvwx\n2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824", $secret ), 'signature is HMAC-SHA256 of the string with the secret as text' );
eq( $sig, '1563e44f72e3b44b7dcd853cfdad77b8e881898045f25afc91ff8925cac2ee8e', 'signature matches the value in docs/PROTOCOL.md' );
echo "  (vector signature: $sig)\n";
$legacy = Shipcove_Auth::sign( $secret, 'POST', '/wpship/v1/deployments/01m9tehkp66bcrtjgb8hgwy9kc/chunks/0', '1797257733', 'abcdefghijklmnopqrstuvwx', 'hello' );
eq( $legacy, '2433e65e342b31258aa6867293bd08e263beedb3723ed6f55c903526675abd6f', 'an older WPShip app signing /wpship/v1 gets the signature it always got (PROTOCOL.md section 8)' );

// ---------------------------------------------------------------------------
group( 'Keeping tables from the live site (options.keepTables)' );
eq( Shipcove_Keep::validate( array( 'commentmeta', 'comments', 'comments' ), false ), array( 'commentmeta', 'comments' ), 'a list of names comes back sorted, without duplicates' );
eq( Shipcove_Keep::validate( array(), false ), array(), 'an empty list keeps nothing' );
ok( is_string( Shipcove_Keep::validate( 'comments', false ) ), 'a single string is refused' );
ok( is_string( Shipcove_Keep::validate( array( 'a' => 'comments' ), false ) ), 'an object is refused' );
ok( is_string( Shipcove_Keep::validate( array( 'wp_comments' . str_repeat( 'x', 60 ) ), false ) ), 'a name over 56 characters is refused' );
foreach ( array( 'Comments', 'comments;', '../comments', 'wp-comments', '', ' comments' ) as $bad ) {
	ok( is_string( Shipcove_Keep::validate( array( $bad ), false ) ), 'refused name: ' . var_export( $bad, true ) );
}
ok( is_string( Shipcove_Keep::validate( array( 42 ), false ) ), 'a number is refused' );
foreach ( array( 'options', 'posts', 'postmeta', 'terms', 'term_taxonomy', 'term_relationships', 'termmeta', 'links' ) as $core ) {
	ok( is_string( Shipcove_Keep::validate( array( $core ), true ) ), 'the site\'s content always comes from the package: ' . $core );
}
ok( false !== strpos( (string) Shipcove_Keep::validate( array( 'users' ), false ), 'preserveUsers' ), 'users are kept with preserveUsers, and the message says so' );
ok( is_string( Shipcove_Keep::validate( array_fill( 0, 65, 'comments' ), false ) ), 'more than 64 names are refused' );
ok( is_string( Shipcove_Keep::validate( array( 'wc_orders', 'wc_orders_meta' ), false ) ), 'orders need preserveUsers' );
eq( Shipcove_Keep::validate( array( 'wc_orders', 'wc_orders_meta' ), true ), array( 'wc_orders', 'wc_orders_meta' ), 'orders with preserveUsers are accepted' );
ok( is_string( Shipcove_Keep::validate( array( 'wc_customer_lookup' ), false ) ), 'the customer list needs preserveUsers too' );
eq( Shipcove_Keep::validate( array( 'gf_entry', 'gf_entry_meta' ), false ), array( 'gf_entry', 'gf_entry_meta' ), 'form entries need nothing else' );

$opts = function ( array $values ) {
	return function ( $name ) use ( $values ) {
		return isset( $values[ $name ] ) ? $values[ $name ] : null;
	};
};
eq( Shipcove_Keep::orders_problem( $opts( array( 'woocommerce_custom_orders_table_enabled' => 'yes', 'woocommerce_custom_orders_table_data_sync_enabled' => 'no' ) ) ), null, 'orders in their own tables, no copies in posts: they can be kept' );
ok( false !== strpos( (string) Shipcove_Keep::orders_problem( $opts( array( 'woocommerce_custom_orders_table_enabled' => 'no' ) ) ), 'as posts' ), 'orders stored as posts cannot be kept' );
ok( null !== Shipcove_Keep::orders_problem( $opts( array() ) ), 'without the setting, orders are posts (older WooCommerce)' );
ok( false !== strpos( (string) Shipcove_Keep::orders_problem( $opts( array( 'woocommerce_custom_orders_table_enabled' => 'yes', 'woocommerce_custom_orders_table_data_sync_enabled' => 'yes' ) ) ), 'compatibility mode' ), 'orders also copied to posts cannot be kept' );

// ---------------------------------------------------------------------------
group( 'Sending only changed files (reuse.sha256)' );

if ( ! function_exists( 'wp_mkdir_p' ) ) {
	function wp_mkdir_p( $d ) { return is_dir( $d ) || mkdir( $d, 0777, true ); }
}
if ( ! function_exists( 'wp_delete_file' ) ) {
	function wp_delete_file( $f ) { @unlink( $f ); }
}
$live_files = array(
	'wp-content/themes/t/style.css' => "/* Theme Name: T */\n",
	'wp-content/uploads/big.jpg'    => str_repeat( 'J', 3000 ),
);
$changed    = array( 'wp-content/themes/t/index.php' => "<?php echo 2;\n" );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta', $changed, array( 'nodb' => true, 'reuse' => $live_files ) ) );
ok( $r['ok'], 'a package that reuses live files is accepted' . ( $r['ok'] ? '' : ': ' . implode( '; ', $v->problems ) ) );
eq( $r['reuse'], 2, 'it counts the reused files' );
eq( $r['files'], 3, 'files counts what goes live: sent and reused' );
eq( $r['bytes'], strlen( $changed['wp-content/themes/t/index.php'] ) + 20 + 3000, 'bytes counts both too, for the disk check' );
eq( $r['dirs'], array( 'themes', 'uploads' ), 'a folder with only reused files is still replaced' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-onlyreuse', array(), array( 'nodb' => true, 'reuse' => $live_files ) ) );
ok( $r['ok'] && 'files' === Shipcove_Package_Validator::scope_of( $r['manifest'], $r['files'] ), 'a files-only package where nothing changed still has something to publish' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-dup', $changed, array( 'reuse' => $live_files + $changed ) ) );
ok( ! $r['ok'] && has_problem( $v, 'also in the zip' ), 'a file both sent and reused is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-escape', $changed, array( 'reuse' => array( 'wp-content/themes/../../wp-config.php' => 'x' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'cannot be published' ), 'a reused path outside the deployable folders is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-dropin', $changed, array( 'reuse' => array( 'wp-content/db.php' => 'x' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'cannot be published' ), 'a reused path the package could not deploy (a drop-in) is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-receiver', $changed, array( 'reuse' => array( 'wp-content/plugins/shipcove-receiver/x.php' => 'x' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'cannot be published' ), 'the receiver plugin cannot be reused into staging' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-media-php', $changed, array( 'reuse' => array( 'wp-content/uploads/shell.php' => 'x' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'cannot be published' ), 'an executable file in uploads cannot be reused either' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-hash', $changed, array( 'reuse' => $live_files, 'reuseList' => "garbage\n" ) ) );
ok( ! $r['ok'] && has_problem( $v, 'reuse.sha256 does not match' ), 'a reuse list that differs from the manifest is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-count', $changed, array( 'reuse' => $live_files, 'manifest' => array( 'files' => array( 'reuseCount' => 9 ) ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'reuseCount' ), 'a reuse count that differs from the list is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-parent', array( 'wp-content/themes/t' => 'file' ), array( 'reuse' => array( 'wp-content/themes/t/a.css' => 'x' ) ) ) );
ok( ! $r['ok'] && has_problem( $v, 'inside a path that is a file' ), 'a reused file under a path the zip has as a file is rejected' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-nolist', $changed, array( 'reuse' => $live_files, 'tweak' => function ( $zip ) { $zip->deleteName( 'reuse.sha256' ); } ) ) );
ok( ! $r['ok'] && has_problem( $v, 'no reuse.sha256' ), 'a manifest that lists reuse.sha256 needs the file' );

list( $r, $v ) = validate_pkg( build_pkg( $dir, 'delta-unannounced', $changed, array( 'tweak' => function ( $zip ) { $zip->addFromString( 'reuse.sha256', '' ); } ) ) );
ok( ! $r['ok'] && has_problem( $v, 'does not mention it' ), 'a reuse.sha256 the manifest does not mention is rejected' );

$m = json_decode( '{"schemaVersion":1,"sourceUrl":"http://localhost:8881","tablePrefix":"wp_","files":{"root":"wp-content/","checksums":"checksums.sha256","checksumsSha256":"' . str_repeat( 'a', 64 ) . '","reuse":"other.txt","reuseSha256":"x","reuseCount":-1}}', true );
eq( count( Shipcove_Package_Validator::validate_manifest( $m ) ), 4, 'the manifest\'s reuse fields are each checked' );

// Copying reused files from the live site into staging.
$live   = tmpdir();
$staged = tmpdir();
foreach ( $live_files as $p => $c ) {
	$f = $live . '/' . substr( $p, strlen( 'wp-content/' ) );
	wp_mkdir_p( dirname( $f ) );
	file_put_contents( $f, $c );
}
$list = array();
foreach ( $live_files as $p => $c ) {
	$list[ $p ] = hash( 'sha256', $c );
}
$state = array();
$calls = 0;
$done  = Shipcove_File_Ops::reuse( $live, $staged, $list, $state, function () use ( &$calls ) { return ++$calls <= 1; } );
ok( ! $done && 1 === $state['ri'], 'copying stops when the time slice is over and remembers where it was' );
$done = Shipcove_File_Ops::reuse( $live, $staged, $list, $state, function () { return true; } );
ok( $done && 2 === $state['reused'] && 3020 === $state['reusedBytes'], 'the next slice finishes the copy' );
eq( file_get_contents( $staged . '/uploads/big.jpg' ), $live_files['wp-content/uploads/big.jpg'], 'the copy matches the live file' );
ok( is_file( $live . '/uploads/big.jpg' ), 'the live file is left where it was' );

$stale = function ( $list, $label ) use ( $live ) {
	$st  = array();
	$err = null;
	try {
		Shipcove_File_Ops::reuse( $live, tmpdir(), $list, $st, function () { return true; } );
	} catch ( Shipcove_Delta_Stale $e ) {
		$err = $e;
	}
	ok( null !== $err && false !== strpos( $err->getMessage(), 'Nothing on the live site was changed' ), $label );
};
$stale( array( 'wp-content/uploads/big.jpg' => hash( 'sha256', 'something else' ) ), 'a live file that changed stops the job with the "send everything" error' );
$stale( array( 'wp-content/uploads/gone.jpg' => hash( 'sha256', 'x' ) ), 'a live file that is gone stops the job the same way' );
if ( function_exists( 'symlink' ) && @symlink( $live . '/uploads/big.jpg', $live . '/uploads/link.jpg' ) ) {
	$stale( array( 'wp-content/uploads/link.jpg' => hash( 'sha256', $live_files['wp-content/uploads/big.jpg'] ) ), 'a symlink on the live site is never followed' );
}
eq( Shipcove_Delta_Stale::CODE, 'shipcove_delta_stale', 'the job reports the error code the app looks for' );
eq( Shipcove_Jobs::to_api( array( 'id' => 'j', 'kind' => 'deploy', 'status' => 'failed', 'step' => 'extract', 'progress' => 0.1, 'message' => '', 'created_at' => 0, 'updated_at' => 0, 'finished_at' => 0, 'total_size' => 1, 'total_chunks' => 0, 'source_url' => '', 'target_url' => '', 'error' => 'x', 'rollback_of' => '', 'rolled_back_by' => '', 'state' => array( 'errorCode' => 'shipcove_delta_stale' ) ) )['errorCode'], 'shipcove_delta_stale', 'the job\'s API answer carries errorCode' );

// ---------------------------------------------------------------------------
group( 'Export for a Studio site: tar archive' );

/** Reads a tar archive the way a reader that knows pax headers does: name => contents. */
function read_tar( $data ) {
	$out = array();
	$pos = 0;
	$pax = array();
	while ( $pos + 512 <= strlen( $data ) ) {
		$h = substr( $data, $pos, 512 );
		if ( str_repeat( "\0", 512 ) === $h ) {
			break;
		}
		$sum = 0;
		for ( $i = 0; $i < 512; $i++ ) {
			$sum += ( $i >= 148 && $i < 156 ) ? 32 : ord( $h[ $i ] );
		}
		if ( octdec( trim( substr( $h, 148, 8 ), "\0 " ) ) !== $sum ) {
			return 'bad checksum at ' . $pos;
		}
		$name   = rtrim( substr( $h, 0, 100 ), "\0" );
		$prefix = rtrim( substr( $h, 345, 155 ), "\0" );
		$size   = octdec( trim( substr( $h, 124, 12 ), "\0 " ) );
		$type   = $h[156];
		$body   = substr( $data, $pos + 512, $size );
		$pos   += 512 + (int) ( ceil( $size / 512 ) * 512 );
		if ( 'x' === $type ) {
			preg_match_all( '/(\d+) ([a-z]+)=([^\n]*)\n/', $body, $m, PREG_SET_ORDER );
			foreach ( $m as $r ) {
				$pax[ $r[2] ] = $r[3];
			}
			continue;
		}
		$full = isset( $pax['path'] ) ? $pax['path'] : ( '' !== $prefix ? $prefix . '/' . $name : $name );
		$out[ $full ] = $body;
		$pax          = array();
	}
	return $out;
}
$long   = 'wp-content/uploads/' . str_repeat( 'deep-folder/', 12 ) . 'image.jpg';
$utf    = 'wp-content/uploads/2026/12/ünïcode file.txt';
$prefix = 'wp-content/themes/' . str_repeat( 'a', 90 ) . '/style.css';
$tar    = '';
foreach ( array( 'database.sql' => "SELECT 1;\n", $long => 'deep', $utf => 'unicode', $prefix => str_repeat( 'x', 1000 ), 'empty.txt' => '' ) as $n => $c ) {
	$tar .= Shipcove_Tar::file_header( $n, strlen( $c ), 1766300000 ) . $c . Shipcove_Tar::padding( strlen( $c ) );
}
$tar   .= Shipcove_Tar::end();
$parsed = read_tar( $tar );
ok( is_array( $parsed ), 'every header has a valid checksum' . ( is_array( $parsed ) ? '' : ': ' . $parsed ) );
eq( is_array( $parsed ) ? array_keys( $parsed ) : array(), array( 'database.sql', $long, $utf, $prefix, 'empty.txt' ), 'long, non-ASCII and prefixed names come back whole' );
eq( is_array( $parsed ) ? $parsed[ $prefix ] : '', str_repeat( 'x', 1000 ), 'contents come back whole across blocks' );
eq( strlen( $tar ) % 512, 0, 'the archive is whole 512-byte blocks' );
if ( '' !== (string) @shell_exec( 'command -v tar' ) ) {
	$tf = tmpdir() . '/t.tar';
	file_put_contents( $tf, $tar );
	$listed = array_values( array_filter( explode( "\n", (string) shell_exec( 'tar --quoting-style=literal -tf ' . escapeshellarg( $tf ) . ' 2>&1' ) ) ) );
	eq( $listed, array( 'database.sql', $long, $utf, $prefix, 'empty.txt' ), 'the system tar reads the same names' );
}
$big = Shipcove_Tar::file_header( 'wp-content/uploads/huge.mov', 9000000000, 0 );
ok( 1536 === strlen( $big ) && false !== strpos( $big, "size=9000000000\n" ), 'a file of 8 GiB or more gets a pax size record' );

group( 'Export for a Studio site: database rows' );

$t     = Shipcove_Exporter::transform( 'live_', 'wp_', 'https://example.com', 'http://localhost:8881', 'shipcove-receiver/shipcove-receiver.php' );
$names = array( 'option_id', 'option_name', 'option_value', 'autoload' );
eq( $t( 'live_options', $names, array( '1', 'siteurl', 'https://example.com', 'yes' ) )[2], 'http://localhost:8881', 'siteurl points at the Studio site' );
eq( $t( 'live_options', $names, array( '2', 'home', 'https://example.com/', 'yes' ) )[2], 'http://localhost:8881', 'home too' );
eq( $t( 'live_options', $names, array( '3', 'shipcove_keys', 'secret', 'no' ) ), null, "the receiver's access keys never leave the server" );
eq( $t( 'live_options', $names, array( '4', 'wpship_keys', 'secret', 'no' ) ), null, 'nor do the old-named ones' );
eq( $t( 'live_options', $names, array( '5', 'rewrite_rules', 'a:0:{}', 'yes' ) ), null, 'rewrite rules are rebuilt by the Studio site' );
eq( $t( 'live_options', $names, array( '6', 'live_user_roles', 'a:0:{}', 'yes' ) )[1], 'wp_user_roles', "the roles option follows the Studio site's prefix" );
$plugins = $t( 'live_options', $names, array( '7', 'active_plugins', serialize( array( 'akismet/akismet.php', 'shipcove-receiver/shipcove-receiver.php', 'wpship-receiver/wpship-receiver.php' ) ), 'yes' ) );
eq( unserialize( $plugins[2] ), array( 'akismet/akismet.php' ), 'the receiver plugin is not active in Studio' );
$umeta = array( 'umeta_id', 'user_id', 'meta_key', 'meta_value' );
eq( $t( 'live_usermeta', $umeta, array( '1', '1', 'live_capabilities', 'a:1:{s:13:"administrator";b:1;}' ) )[2], 'wp_capabilities', "user capabilities follow the Studio site's prefix" );
eq( $t( 'live_usermeta', $umeta, array( '2', '1', 'nickname', 'admin' ) )[2], 'nickname', 'other user meta keys stay' );
$post = $t( 'live_posts', array( 'ID', 'post_content', 'guid' ), array( '9', '<a href="https://example.com/about/">About</a>', 'https://example.com/?p=9' ) );
eq( array( $post[1], $post[2] ), array( '<a href="http://localhost:8881/about/">About</a>', 'http://localhost:8881/?p=9' ), 'live URLs in content become Studio URLs' );
$ser = $t( 'live_postmeta', array( 'meta_id', 'meta_value' ), array( '1', serialize( array( 'url' => 'https://example.com/a.jpg' ) ) ) );
eq( unserialize( $ser[1] ), array( 'url' => 'http://localhost:8881/a.jpg' ), 'serialized values stay valid' );
eq( $t( 'live_posts', array( 'ID', 'post_content' ), array( '10', null ) )[1], null, 'NULL stays NULL' );

// ---------------------------------------------------------------------------
group( 'WordPress.org directory rules and the settings screen' );
$dir    = dirname( __DIR__, 2 ) . '/shipcove-receiver';
$main   = (string) file_get_contents( $dir . '/shipcove-receiver.php' );
$readme = (string) file_get_contents( $dir . '/readme.txt' );
$guard  = (string) file_get_contents( $dir . '/mu/shipcove-guard.php' );
$admin  = (string) file_get_contents( $dir . '/includes/class-admin.php' );
$css    = (string) file_get_contents( $dir . '/assets/admin.css' );
ok( false !== strpos( $main, 'Author URI:        https://github.com/sayandey18' ), 'the author links to their profile' );
ok( (bool) preg_match( '/^Contributors: sayandey18$/m', $readme ), 'the readme names the WordPress.org contributor' );
ok( strlen( $readme ) < 10 * 1024, 'the readme stays under the 10 KB WordPress.org limit' );
ok( ! preg_match( '/^Tags:.*wordpress/i', $readme ), 'the readme tags do not use a WordPress trademark' );
ok( ! preg_match( '/shipcove-receiver-[0-9]+\.[0-9]+\.[0-9]+\.zip/i', $readme ), 'the readme instructions do not name a versioned ZIP' );
ok( false === stripos( $guard, 'Powered by' ) && false !== strpos( $guard, '<svg' ), 'the visitor page shows the Shipcove logo and no credit line' );
$preview = substr( $admin, (int) strpos( $admin, 'class="shipcove-panel shipcove-preview"' ) );
ok( false !== strpos( $preview, 'shipcove-preview__logo' ) && strpos( $preview, 'self::logo(' ) < strpos( $preview, 'shipcove-preview__title' ), 'the settings preview shows the Shipcove logo above the heading' );
ok( 0 === preg_match( '~url\(\s*["\']?(https?:)?//~i', $css ), 'the settings screen loads nothing from another server' );
preg_match_all( '~url\("(fonts/[^"]+\.woff2)"\)~', $css, $fonts );
eq( count( $fonts[1] ), 4, 'the brand fonts are declared' );
foreach ( $fonts[1] as $font ) {
	ok( is_file( $dir . '/assets/' . $font ), $font . ' ships with the plugin' );
}
ok( is_file( $dir . '/assets/fonts/OFL-Inter.txt' ) && is_file( $dir . '/assets/fonts/OFL-JetBrainsMono.txt' ), 'the font licences ship with the fonts' );
ok( 0 === preg_match( '~\.shipcove-copied[^{}]*\{[^}]*!important~', $css ), 'the Copied state does not repaint the text of a blue button' );
ok( false !== strpos( (string) file_get_contents( $dir . '/assets/admin.js' ), 'shipcove-tooltip' ), 'an icon copy button shows a Copied bubble' );
ok( (bool) preg_match( '~\.shipcove-table-wrap \{[^}]*position: relative;~s', $css ), 'hidden text in the tables stays inside the scroll box (no sideways scrolling on phones)' );

echo "\n" . $GLOBALS['passed'] . ' passed, ' . count( $GLOBALS['failed'] ) . " failed\n";
foreach ( $GLOBALS['failed'] as $f ) {
	echo "  FAILED: $f\n";
}
exit( $GLOBALS['failed'] ? 1 : 0 );
