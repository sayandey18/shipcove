<?php
/**
 * Validates a deployment package (zip) without extracting it.
 * Pure PHP + ZipArchive, no WordPress calls, so it can be unit-tested.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Checks a deployment package before anything is extracted.
 */
class Shipcove_Package_Validator {

	const MANAGED_DIRS     = array( 'themes', 'plugins', 'mu-plugins', 'uploads', 'languages', 'fonts' );
	const MEDIA_DIRS       = array( 'uploads', 'languages', 'fonts' );
	const SKIP_DROPINS     = array( 'db.php', 'object-cache.php', 'advanced-cache.php' );
	const SKIP_DIRS        = array( 'database', 'cache', 'upgrade' );
	const META_FILES       = array( 'manifest.json', 'checksums.sha256', 'database.sql', 'reuse.sha256' );
	const EXEC_EXT_PATTERN = '/\.(php[0-9]?|phtml|phar|pht|phps|shtml|cgi|pl|py|sh|asp|aspx|jsp)$/i';
	const MAX_MANIFEST     = 1048576;
	const MAX_CHECKSUMS    = 67108864;
	const MAX_RATIO        = 200;

	/** The receiver's folder under its old name, WPShip Receiver. Never deployed. */
	const LEGACY_RECEIVER_DIR = 'wpship-receiver';

	/**
	 * The package.
	 *
	 * @var string
	 */
	private $path;

	/**
	 * Size and count limits.
	 *
	 * @var array
	 */
	private $limits;

	/**
	 * The receiver plugin's folder name.
	 *
	 * @var string
	 */
	private $receiver_dir;

	/**
	 * What makes the package unusable.
	 *
	 * @var string[]
	 */
	public $problems = array();

	/**
	 * What is worth knowing but does not stop the deployment.
	 *
	 * @var string[]
	 */
	public $warnings = array();

	/**
	 * Skipped entries by reason: count and first name.
	 *
	 * @var array
	 */
	private $skip_counts = array();

	/**
	 * Sets up a check of one package.
	 *
	 * @param string $path         The package.
	 * @param array  $limits       Size and count limits, over the defaults.
	 * @param string $receiver_dir The receiver plugin's folder name.
	 */
	public function __construct( $path, array $limits, $receiver_dir = 'shipcove-receiver' ) {
		$this->path         = $path;
		$this->limits       = array_merge(
			array(
				'maxEntries'           => 200000,
				'maxUncompressedBytes' => 8589934592,
			),
			$limits
		);
		$this->receiver_dir = $receiver_dir;
	}

	/**
	 * Decide what happens to one zip entry.
	 *
	 * @param string $name         The entry name.
	 * @param string $receiver_dir The receiver plugin's folder name.
	 *
	 * @return array{0:string,1:string} [action, detail] where action is one of
	 *   meta | deploy | dir | skip | reject. For skip/reject, detail is the reason.
	 */
	public static function classify( $name, $receiver_dir = 'shipcove-receiver' ) {
		if ( ! is_string( $name ) || '' === $name ) {
			return array( 'reject', 'empty name' );
		}
		if ( strlen( $name ) > 1024 ) {
			return array( 'reject', 'path too long' );
		}
		if ( preg_match( '/[\x00-\x1f\x7f\\\\]/', $name ) ) {
			return array( 'reject', 'control character or backslash in path' );
		}
		if ( ! preg_match( '//u', $name ) ) {
			return array( 'reject', 'path is not valid UTF-8' );
		}
		if ( '/' === $name[0] || preg_match( '/^[A-Za-z]:/', $name ) ) {
			return array( 'reject', 'absolute path' );
		}
		$is_dir = '/' === substr( $name, -1 );
		$trim   = $is_dir ? substr( $name, 0, -1 ) : $name;
		$segs   = explode( '/', $trim );
		foreach ( $segs as $seg ) {
			if ( '' === $seg || '.' === $seg || '..' === $seg ) {
				return array( 'reject', 'empty, "." or ".." path segment' );
			}
			if ( strlen( $seg ) > 255 ) {
				return array( 'reject', 'path segment too long' );
			}
		}
		$depth = count( $segs );

		if ( 1 === $depth ) {
			if ( in_array( $trim, self::META_FILES, true ) ) {
				return $is_dir ? array( 'reject', 'reserved name used as a directory' ) : array( 'meta', $trim );
			}
			if ( 'wp-content' === $trim && $is_dir ) {
				return array( 'dir', '' );
			}
			return array( 'reject', 'only manifest.json, checksums.sha256, database.sql, reuse.sha256 and wp-content/ are allowed at the top level' );
		}
		if ( 'wp-content' !== $segs[0] ) {
			return array( 'reject', 'only manifest.json, checksums.sha256, database.sql, reuse.sha256 and wp-content/ are allowed at the top level' );
		}
		$top = $segs[1];

		if ( 2 === $depth && ! $is_dir ) {
			if ( 'index.php' === $top ) {
				return array( 'deploy', '' );
			}
			if ( in_array( $top, self::SKIP_DROPINS, true ) ) {
				return array( 'skip', 'drop-in wp-content/' . $top . ' (SQLite or cache drop-in)' );
			}
			return array( 'skip', 'file wp-content/' . $top . ' is not deployed' );
		}
		if ( in_array( $top, self::SKIP_DIRS, true ) ) {
			return array( 'skip', 'wp-content/' . $top . '/ is not deployed' );
		}
		if ( ! in_array( $top, self::MANAGED_DIRS, true ) ) {
			return array( 'skip', 'wp-content/' . $top . '/ is not a deployable directory' );
		}
		if ( 'plugins' === $top && $depth >= 3 && $segs[2] === $receiver_dir ) {
			return array( 'skip', 'the Shipcove receiver plugin is kept from production' );
		}
		if ( 'plugins' === $top && $depth >= 3 && self::LEGACY_RECEIVER_DIR === $segs[2] ) {
			return array( 'skip', 'WPShip Receiver (the old name of the Shipcove receiver) is not deployed' );
		}
		if ( 'mu-plugins' === $top && 3 === $depth && ( 0 === strpos( $segs[2], 'shipcove-' ) || 0 === strpos( $segs[2], 'wpship-' ) ) ) {
			return array( 'skip', 'Shipcove must-use files are kept from production' );
		}
		if ( $is_dir ) {
			return array( 'dir', '' );
		}
		if ( in_array( $top, self::MEDIA_DIRS, true ) ) {
			$base = strtolower( $segs[ $depth - 1 ] );
			if ( '.htaccess' === $base || '.user.ini' === $base || 'web.config' === $base || preg_match( self::EXEC_EXT_PATTERN, $base ) ) {
				return array( 'skip', 'executable or server config file in wp-content/' . $top . '/' );
			}
		}
		return array( 'deploy', '' );
	}

	/**
	 * Checks manifest.json.
	 *
	 * @param mixed $m The decoded manifest.
	 * @return string[] Problems found, empty when it is fine.
	 */
	public static function validate_manifest( $m ) {
		$p = array();
		if ( ! is_array( $m ) ) {
			return array( 'manifest.json is not a JSON object' );
		}
		if ( ! isset( $m['schemaVersion'] ) || 1 !== $m['schemaVersion'] ) {
			$p[] = 'schemaVersion must be 1';
		}
		if ( ! isset( $m['sourceUrl'] ) || ! is_string( $m['sourceUrl'] ) || null === self::normalize_url( $m['sourceUrl'] ) ) {
			$p[] = 'sourceUrl must be an absolute http(s) URL without query or fragment';
		}
		if ( ! isset( $m['tablePrefix'] ) || ! is_string( $m['tablePrefix'] ) || ! preg_match( '/^[A-Za-z0-9_]{1,20}$/', $m['tablePrefix'] ) ) {
			$p[] = 'tablePrefix must match ^[A-Za-z0-9_]{1,20}$';
		}
		foreach ( array( 'wpVersion', 'phpVersion' ) as $k ) {
			if ( isset( $m[ $k ] ) && ( ! is_string( $m[ $k ] ) || ! preg_match( '/^[0-9][0-9A-Za-z.\-+]{0,30}$/', $m[ $k ] ) ) ) {
				$p[] = $k . ' is not a version string';
			}
		}
		// A files-only package has no db key at all (PROTOCOL.md §4.1).
		$db = isset( $m['db'] ) && is_array( $m['db'] ) ? $m['db'] : null;
		if ( ! $db && array_key_exists( 'db', $m ) ) {
			$p[] = 'db must be an object, or be left out for a package without a database';
		} elseif ( $db ) {
			if ( ! isset( $db['format'] ) || 'mysql-sql' !== $db['format'] ) {
				$p[] = 'db.format must be "mysql-sql"';
			}
			if ( ! isset( $db['file'] ) || 'database.sql' !== $db['file'] ) {
				$p[] = 'db.file must be "database.sql"';
			}
			$charset = isset( $db['charset'] ) ? $db['charset'] : 'utf8mb4';
			if ( ! in_array( $charset, array( 'utf8mb4', 'utf8' ), true ) ) {
				$p[] = 'db.charset must be utf8mb4 or utf8';
			}
			if ( isset( $db['collation'] ) && ( ! is_string( $db['collation'] ) || 0 !== strpos( $db['collation'], $charset . '_' ) || ! preg_match( '/^[a-z0-9_]{1,64}$/', $db['collation'] ) ) ) {
				$p[] = 'db.collation must belong to db.charset';
			}
			if ( ! isset( $db['sha256'] ) || ! is_string( $db['sha256'] ) || ! preg_match( '/^[0-9a-f]{64}$/', $db['sha256'] ) ) {
				$p[] = 'db.sha256 must be a lowercase hex SHA-256';
			}
			if ( ! isset( $db['bytes'] ) || ! is_int( $db['bytes'] ) || $db['bytes'] < 0 ) {
				$p[] = 'db.bytes must be a non-negative integer';
			}
		}
		$f = isset( $m['files'] ) && is_array( $m['files'] ) ? $m['files'] : null;
		if ( ! $f ) {
			$p[] = 'files object is missing';
		} else {
			if ( ! isset( $f['root'] ) || 'wp-content/' !== $f['root'] ) {
				$p[] = 'files.root must be "wp-content/"';
			}
			if ( ! isset( $f['checksums'] ) || 'checksums.sha256' !== $f['checksums'] ) {
				$p[] = 'files.checksums must be "checksums.sha256"';
			}
			if ( ! isset( $f['checksumsSha256'] ) || ! is_string( $f['checksumsSha256'] ) || ! preg_match( '/^[0-9a-f]{64}$/', $f['checksumsSha256'] ) ) {
				$p[] = 'files.checksumsSha256 must be a lowercase hex SHA-256';
			}
			// A package that reuses files already on the live site (PROTOCOL.md §4.5).
			if ( array_key_exists( 'reuse', $f ) ) {
				if ( 'reuse.sha256' !== $f['reuse'] ) {
					$p[] = 'files.reuse must be "reuse.sha256"';
				}
				if ( ! isset( $f['reuseSha256'] ) || ! is_string( $f['reuseSha256'] ) || ! preg_match( '/^[0-9a-f]{64}$/', $f['reuseSha256'] ) ) {
					$p[] = 'files.reuseSha256 must be a lowercase hex SHA-256';
				}
				foreach ( array( 'reuseCount', 'reuseBytes' ) as $k ) {
					if ( ! isset( $f[ $k ] ) || ! is_int( $f[ $k ] ) || $f[ $k ] < 0 ) {
						$p[] = 'files.' . $k . ' must be a non-negative integer';
					}
				}
			}
		}
		return $p;
	}

	/**
	 * Whether a (validated) manifest describes a database. A files-only
	 * package leaves db out.
	 *
	 * @param array $m The manifest.
	 * @return bool
	 */
	public static function has_database( array $m ) {
		return isset( $m['db'] ) && is_array( $m['db'] );
	}

	/**
	 * Whether a (validated) manifest reuses files that are already on the
	 * live site.
	 *
	 * @param array $m The manifest.
	 * @return bool
	 */
	public static function has_reuse( array $m ) {
		return isset( $m['files']['reuse'] ) && 'reuse.sha256' === $m['files']['reuse'];
	}

	/**
	 * What a package replaces on the live site: "files" (no database),
	 * "database" (no wp-content files) or "full".
	 *
	 * @param array $manifest The manifest.
	 * @param int   $files    How many wp-content files it deploys.
	 * @return string
	 */
	public static function scope_of( array $manifest, $files ) {
		if ( ! self::has_database( $manifest ) ) {
			return 'files';
		}
		return 0 === (int) $files ? 'database' : 'full';
	}

	/**
	 * Same rules as Shipcove_Util::normalize_url (duplicated to keep this class
	 * standalone).
	 *
	 * @param string $url The URL to normalise.
	 */
	public static function normalize_url( $url ) {
		$parts = parse_url( trim( $url ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.parse_url_parse_url -- No WordPress here (unit-tested on its own); full URLs only.
		if ( ! $parts || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
			return null;
		}
		$scheme = strtolower( $parts['scheme'] );
		if ( ( 'http' !== $scheme && 'https' !== $scheme ) || isset( $parts['query'] ) || isset( $parts['fragment'] ) || isset( $parts['user'] ) ) {
			return null;
		}
		if ( ! preg_match( '/^[A-Za-z0-9.\-\[\]:]+$/', $parts['host'] ) ) {
			return null;
		}
		$out = $scheme . '://' . strtolower( $parts['host'] ) . ( isset( $parts['port'] ) ? ':' . (int) $parts['port'] : '' );
		if ( isset( $parts['path'] ) && '' !== rtrim( $parts['path'], '/' ) ) {
			if ( preg_match( '/[\s"\'<>\\\\]/', $parts['path'] ) ) {
				return null;
			}
			$out .= rtrim( $parts['path'], '/' );
		}
		return $out;
	}

	/**
	 * Parse checksums.sha256 content into path => hash, or null with problems
	 * recorded.
	 *
	 * @param string $content The file content.
	 * @param string $file    The file's name, for messages.
	 */
	public function parse_checksums( $content, $file = 'checksums.sha256' ) {
		$out   = array();
		$lines = explode( "\n", $content );
		foreach ( $lines as $i => $line ) {
			$line = rtrim( $line, "\r" );
			if ( '' === $line ) {
				continue;
			}
			if ( ! preg_match( '/^([0-9a-f]{64}) [ *](.+)$/', $line, $m ) ) {
				$this->problems[] = $file . ' line ' . ( $i + 1 ) . ' is malformed';
				return null;
			}
			if ( isset( $out[ $m[2] ] ) ) {
				$this->problems[] = $file . ' lists ' . $this->clip( $m[2] ) . ' twice';
				return null;
			}
			$out[ $m[2] ] = $m[1];
		}
		return $out;
	}

	/**
	 * Counts a skipped entry, keeping the first name for each reason.
	 *
	 * @param string $reason Why it was skipped.
	 * @param string $name   The entry name.
	 */
	private function skip_note( $reason, $name ) {
		if ( ! isset( $this->skip_counts[ $reason ] ) ) {
			$this->skip_counts[ $reason ] = array( 0, $name );
		}
		++$this->skip_counts[ $reason ][0];
	}

	/**
	 * Validate the zip. Returns an array with ok, manifest, checksums and stats.
	 */
	public function validate() {
		$result = array(
			'ok'        => false,
			'manifest'  => null,
			'checksums' => null,
			'dirs'      => array(),
			'files'     => 0,
			'bytes'     => 0,
			'reuse'     => 0,
		);
		if ( ! class_exists( 'ZipArchive' ) ) {
			$this->problems[] = 'The PHP zip extension (ZipArchive) is not available on this server.';
			return $result;
		}
		$zip = new ZipArchive();
		$rc  = $zip->open( $this->path, ZipArchive::CHECKCONS );
		if ( true !== $rc ) {
			$this->problems[] = 'The package is not a valid zip file (code ' . $rc . ').';
			return $result;
		}
		$n = $zip->numFiles; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- ZipArchive's own property.
		if ( $n > $this->limits['maxEntries'] ) {
			$this->problems[] = "The package has $n entries; the limit is {$this->limits['maxEntries']}.";
			$zip->close();
			return $result;
		}

		$names        = array();
		$file_entries = array();
		$total        = 0;
		$dirs         = array();
		$deploy_files = 0;
		$deploy_bytes = 0;

		for ( $i = 0; $i < $n; $i++ ) {
			$st = $zip->statIndex( $i, ZipArchive::FL_UNCHANGED );
			if ( false === $st ) {
				$this->problems[] = "Cannot read zip entry #$i.";
				continue;
			}
			$name = $st['name'];
			if ( isset( $names[ $name ] ) ) {
				$this->problems[] = 'Duplicate entry: ' . $this->clip( $name );
				continue;
			}
			$names[ $name ] = true;

			list( $action, $detail ) = self::classify( $name, $this->receiver_dir );
			if ( 'reject' === $action ) {
				$this->problems[] = 'Rejected entry ' . $this->clip( $name ) . ': ' . $detail;
				continue;
			}

			$opsys = 0;
			$attr  = 0;
			if ( method_exists( $zip, 'getExternalAttributesIndex' ) && $zip->getExternalAttributesIndex( $i, $opsys, $attr, ZipArchive::FL_UNCHANGED ) && ZipArchive::OPSYS_UNIX === $opsys ) {
				$type = ( $attr >> 16 ) & 0170000;
				if ( 0 !== $type && 0100000 !== $type && 0040000 !== $type ) {
					$this->problems[] = 'Symlink or special file not allowed: ' . $this->clip( $name );
					continue;
				}
			}
			if ( ! empty( $st['encryption_method'] ) ) {
				$this->problems[] = 'Encrypted entry not allowed: ' . $this->clip( $name );
				continue;
			}
			$is_dir = '/' === substr( $name, -1 );
			if ( ! $is_dir && ! in_array( (int) $st['comp_method'], array( 0, 8 ), true ) ) {
				$this->problems[] = 'Unsupported compression method for ' . $this->clip( $name ) . ' (use deflate or store).';
				continue;
			}
			$size  = (int) $st['size'];
			$csize = (int) $st['comp_size'];
			if ( $is_dir ) {
				if ( $size > 0 ) {
					$this->problems[] = 'Directory entry with data: ' . $this->clip( $name );
				}
				$parts = explode( '/', rtrim( $name, '/' ) );
				if ( 'dir' === $action && count( $parts ) >= 2 && in_array( $parts[1], self::MANAGED_DIRS, true ) ) {
					$dirs[ $parts[1] ] = true;
				}
				continue;
			}
			if ( $size > 1048576 && ( $csize <= 0 || $size / $csize > self::MAX_RATIO ) ) {
				$this->problems[] = 'Suspicious compression ratio (zip bomb?) for ' . $this->clip( $name );
				continue;
			}
			$total                += $size;
			$file_entries[ $name ] = $size;

			if ( 'skip' === $action ) {
				$this->skip_note( $detail, $name );
			} elseif ( 'deploy' === $action ) {
				++$deploy_files;
				$deploy_bytes += $size;
				$parts         = explode( '/', $name );
				if ( count( $parts ) > 2 ) {
					$dirs[ $parts[1] ] = true;
				}
			}
		}

		if ( $total > $this->limits['maxUncompressedBytes'] ) {
			$this->problems[] = 'Uncompressed size ' . $total . ' bytes exceeds the limit of ' . $this->limits['maxUncompressedBytes'] . '.';
		}

		// A file may not also be the parent directory of another entry.
		foreach ( array_keys( $names ) as $name ) {
			$parts = explode( '/', rtrim( $name, '/' ) );
			array_pop( $parts );
			$prefix = '';
			foreach ( $parts as $part ) {
				$prefix .= ( '' === $prefix ? '' : '/' ) . $part;
				if ( isset( $file_entries[ $prefix ] ) ) {
					$this->problems[] = 'Entry ' . $this->clip( $name ) . ' is inside a path that is a file.';
					break 2;
				}
			}
		}

		foreach ( array( 'manifest.json', 'checksums.sha256' ) as $meta ) {
			if ( ! isset( $file_entries[ $meta ] ) ) {
				$this->problems[] = "The package has no $meta.";
			}
		}

		$manifest = null;
		if ( isset( $file_entries['manifest.json'] ) ) {
			if ( $file_entries['manifest.json'] > self::MAX_MANIFEST ) {
				$this->problems[] = 'manifest.json is larger than 1 MiB.';
			} else {
				$raw      = $zip->getFromName( 'manifest.json' );
				$manifest = json_decode( (string) $raw, true );
				$mp       = self::validate_manifest( $manifest );
				foreach ( $mp as $msg ) {
					$this->problems[] = 'manifest.json: ' . $msg;
				}
				if ( $mp ) {
					$manifest = null;
				}
			}
		}

		$checksums = null;
		if ( isset( $file_entries['checksums.sha256'] ) ) {
			if ( $file_entries['checksums.sha256'] > self::MAX_CHECKSUMS ) {
				$this->problems[] = 'checksums.sha256 is larger than 64 MiB.';
			} else {
				$raw = (string) $zip->getFromName( 'checksums.sha256' );
				if ( $manifest && hash( 'sha256', $raw ) !== $manifest['files']['checksumsSha256'] ) {
					$this->problems[] = 'checksums.sha256 does not match files.checksumsSha256 in the manifest.';
				}
				$checksums = $this->parse_checksums( $raw );
			}
		}

		if ( null !== $checksums ) {
			$expected = $file_entries;
			unset( $expected['manifest.json'], $expected['checksums.sha256'], $expected['reuse.sha256'] );
			$missing = array_diff_key( $expected, $checksums );
			$extra   = array_diff_key( $checksums, $expected );
			if ( $missing ) {
				$this->problems[] = count( $missing ) . ' file(s) are not listed in checksums.sha256, e.g. ' . $this->clip( (string) key( $missing ) );
			}
			if ( $extra ) {
				$this->problems[] = count( $extra ) . ' file(s) in checksums.sha256 are not in the zip, e.g. ' . $this->clip( (string) key( $extra ) );
			}
			if ( $manifest && self::has_database( $manifest ) && isset( $checksums['database.sql'] ) && $checksums['database.sql'] !== $manifest['db']['sha256'] ) {
				$this->problems[] = 'database.sql checksum differs between manifest.json and checksums.sha256.';
			}
		}
		if ( $manifest ) {
			$has_db = self::has_database( $manifest );
			if ( $has_db && ! isset( $file_entries['database.sql'] ) ) {
				$this->problems[] = 'The package has no database.sql.';
			} elseif ( ! $has_db && isset( $file_entries['database.sql'] ) ) {
				$this->problems[] = 'The package has a database.sql, but manifest.json describes no database.';
			}
			if ( $has_db && isset( $file_entries['database.sql'] ) && $file_entries['database.sql'] !== $manifest['db']['bytes'] ) {
				$this->problems[] = 'database.sql size differs from db.bytes in the manifest.';
			}
		} elseif ( ! isset( $file_entries['database.sql'] ) && ! isset( $file_entries['manifest.json'] ) ) {
			$this->problems[] = 'The package has no database.sql.';
		}
		$reuse_files = 0;
		$reuse_bytes = 0;
		if ( $manifest && self::has_reuse( $manifest ) ) {
			$reuse = $this->check_reuse( $zip, $file_entries, $manifest['files'], $dirs );
			if ( null !== $reuse ) {
				$reuse_files = count( $reuse );
				$reuse_bytes = (int) $manifest['files']['reuseBytes'];
			}
		} elseif ( isset( $file_entries['reuse.sha256'] ) ) {
			$this->problems[] = 'The package has a reuse.sha256, but manifest.json does not mention it.';
		}
		if ( $manifest && isset( $manifest['files']['count'] ) && is_int( $manifest['files']['count'] ) ) {
			$wp_files = 0;
			foreach ( $file_entries as $name => $unused ) {
				if ( 0 === strpos( $name, 'wp-content/' ) ) {
					++$wp_files;
				}
			}
			if ( $wp_files !== $manifest['files']['count'] ) {
				$this->warnings[] = "manifest files.count is {$manifest['files']['count']} but the zip has $wp_files files under wp-content/.";
			}
		}
		$zip->close();

		foreach ( $this->skip_counts as $reason => $info ) {
			$this->warnings[] = 'Skipped ' . $info[0] . ' file(s): ' . $reason . ' (e.g. ' . $this->clip( $info[1] ) . ')';
		}
		if ( 0 === $deploy_files + $reuse_files ) {
			if ( $manifest && ! self::has_database( $manifest ) ) {
				$this->problems[] = 'The package has neither a database nor wp-content files, so there is nothing to publish.';
			} else {
				$this->warnings[] = 'The package contains no wp-content files to deploy; only the database will change.';
			}
		}

		$result['manifest']  = $manifest;
		$result['checksums'] = $checksums;
		$result['dirs']      = array_values( array_intersect( self::MANAGED_DIRS, array_keys( $dirs ) ) );
		$result['files']     = $deploy_files + $reuse_files;
		$result['bytes']     = $deploy_bytes + $reuse_bytes;
		$result['reuse']     = $reuse_files;
		$result['total']     = $total;
		$result['ok']        = empty( $this->problems );
		return $result;
	}

	/**
	 * Checks reuse.sha256: the files the package leaves out because the live
	 * site already has them. Each must be a file the package could deploy, and
	 * none may also be in the zip.
	 *
	 * @param ZipArchive $zip          The open package.
	 * @param array      $file_entries Zip file entries, name to size.
	 * @param array      $files        The manifest's files object.
	 * @param array      $dirs         Top folders the package replaces; reused
	 *                                 files add theirs.
	 * @return array|null Path to sha256, or null with problems recorded.
	 */
	private function check_reuse( ZipArchive $zip, array $file_entries, array $files, array &$dirs ) {
		if ( ! isset( $file_entries['reuse.sha256'] ) ) {
			$this->problems[] = 'The package has no reuse.sha256, but manifest.json lists one.';
			return null;
		}
		if ( $file_entries['reuse.sha256'] > self::MAX_CHECKSUMS ) {
			$this->problems[] = 'reuse.sha256 is larger than 64 MiB.';
			return null;
		}
		$raw = (string) $zip->getFromName( 'reuse.sha256' );
		if ( hash( 'sha256', $raw ) !== $files['reuseSha256'] ) {
			$this->problems[] = 'reuse.sha256 does not match files.reuseSha256 in the manifest.';
			return null;
		}
		$before = count( $this->problems );
		$reuse  = $this->parse_checksums( $raw, 'reuse.sha256' );
		if ( null === $reuse ) {
			return null;
		}
		if ( count( $reuse ) !== $files['reuseCount'] ) {
			$this->problems[] = 'reuse.sha256 lists ' . count( $reuse ) . ' files but files.reuseCount is ' . $files['reuseCount'] . '.';
		}
		if ( count( $reuse ) > $this->limits['maxEntries'] ) {
			$this->problems[] = 'reuse.sha256 lists more files than the limit of ' . $this->limits['maxEntries'] . '.';
			return null;
		}
		foreach ( $reuse as $name => $unused ) {
			list( $action, $detail ) = self::classify( (string) $name, $this->receiver_dir );
			if ( 'deploy' !== $action || 0 !== strpos( (string) $name, 'wp-content/' ) ) {
				$this->problems[] = 'reuse.sha256 lists ' . $this->clip( (string) $name ) . ', which cannot be published' . ( 'deploy' === $action ? '' : ' (' . $detail . ')' ) . '.';
				break;
			}
			if ( isset( $file_entries[ $name ] ) ) {
				$this->problems[] = 'reuse.sha256 lists ' . $this->clip( (string) $name ) . ', which is also in the zip.';
				break;
			}
			$parts  = explode( '/', (string) $name );
			$prefix = '';
			foreach ( array_slice( $parts, 0, -1 ) as $part ) {
				$prefix .= ( '' === $prefix ? '' : '/' ) . $part;
				if ( isset( $file_entries[ $prefix ] ) || isset( $reuse[ $prefix ] ) ) {
					$this->problems[] = 'reuse.sha256 lists ' . $this->clip( (string) $name ) . ', which is inside a path that is a file.';
					break 2;
				}
			}
			if ( count( $parts ) > 2 ) {
				$dirs[ $parts[1] ] = true;
			}
		}
		return count( $this->problems ) === $before ? $reuse : null;
	}

	/**
	 * An entry name made safe to show and cut to 200 characters.
	 *
	 * @param string $s The name.
	 * @return string
	 */
	private function clip( $s ) {
		$s = preg_replace( '/[\x00-\x1f\x7f]/', '?', (string) $s );
		return strlen( $s ) > 200 ? substr( $s, 0, 200 ) . '…' : $s;
	}
}
