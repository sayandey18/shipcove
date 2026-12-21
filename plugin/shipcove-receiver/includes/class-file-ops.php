<?php
/**
 * Extracting a validated package into a staging directory, entry by entry,
 * verifying every SHA-256 on the way.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Entries are streamed from the ZIP to disk 1 MiB at a time while their SHA-256 is
// checked, so this uses PHP's file streams: WP_Filesystem can only write a whole file
// from memory, and it may need FTP details that a REST request does not have.
// Exception messages are never printed: the runner stores them as plain text in the
// job log, which the API returns as JSON and wp-admin escapes when it shows them.
// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_fopen, WordPress.WP.AlternativeFunctions.file_system_operations_fclose, WordPress.WP.AlternativeFunctions.file_system_operations_fread, WordPress.WP.AlternativeFunctions.file_system_operations_fwrite, WordPress.WP.AlternativeFunctions.file_system_operations_chmod, WordPress.Security.EscapeOutput.ExceptionNotEscaped

/**
 * Extracts a validated package into the staging folder.
 */
class Shipcove_File_Ops {

	/**
	 * Extract entries starting at $state['ei'] until time runs out.
	 *
	 * @param string   $zip_path   Package.
	 * @param string   $staged     Staging root (receives what is under wp-content/).
	 * @param string   $meta_dir   Where database.sql goes.
	 * @param array    $checksums  path => sha256.
	 * @param array    $state      ei (next index), files, bytes.
	 * @param callable $has_time   Returns false when the slice is over.
	 * @param string   $receiver   Receiver plugin directory name.
	 * @return bool True when all entries are done.
	 * @throws RuntimeException When the package cannot be read or an entry cannot be extracted.
	 */
	public static function extract( $zip_path, $staged, $meta_dir, array $checksums, array &$state, callable $has_time, $receiver ) {
		$zip = new ZipArchive();
		if ( true !== $zip->open( $zip_path ) ) {
			throw new RuntimeException( 'Cannot open the package.' );
		}
		try {
			$n = $zip->numFiles; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- ZipArchive's own property.
			if ( ! isset( $state['ei'] ) ) {
				$state['ei'] = 0;
			}
			while ( $state['ei'] < $n ) {
				if ( ! $has_time() ) {
					return false;
				}
				$i  = $state['ei'];
				$st = $zip->statIndex( $i, ZipArchive::FL_UNCHANGED );
				if ( false === $st ) {
					throw new RuntimeException( "Cannot read zip entry #$i." );
				}
				$name           = $st['name'];
				list( $action ) = Shipcove_Package_Validator::classify( $name, $receiver );
				if ( 'reject' === $action ) {
					throw new RuntimeException( 'Package entry rejected during extraction: ' . substr( $name, 0, 200 ) );
				}
				if ( 'dir' === $action && 0 === strpos( $name, 'wp-content/' ) && strlen( $name ) > strlen( 'wp-content/' ) ) {
					$dir = $staged . '/' . rtrim( substr( $name, strlen( 'wp-content/' ) ), '/' );
					if ( ! is_dir( $dir ) && ! wp_mkdir_p( $dir ) ) {
						throw new RuntimeException( 'Cannot create directory ' . $dir );
					}
				} elseif ( 'deploy' === $action ) {
					$dest = $staged . '/' . substr( $name, strlen( 'wp-content/' ) );
					self::extract_one( $zip, $name, $dest, (int) $st['size'], $checksums );
					$state['files'] = ( isset( $state['files'] ) ? $state['files'] : 0 ) + 1;
					$state['bytes'] = ( isset( $state['bytes'] ) ? $state['bytes'] : 0 ) + (int) $st['size'];
				} elseif ( 'meta' === $action && 'database.sql' === $name ) {
					self::extract_one( $zip, $name, $meta_dir . '/database.sql', (int) $st['size'], $checksums );
				}
				$state['ei'] = $i + 1;
			}
			return true;
		} finally {
			$zip->close();
		}
	}

	/**
	 * Extracts one entry to its path and checks its SHA-256.
	 *
	 * @param ZipArchive $zip       The open package.
	 * @param string     $name      The entry name.
	 * @param string     $dest      Where to write it.
	 * @param int        $size      The size the package lists.
	 * @param array      $checksums Path to sha256.
	 * @throws RuntimeException When the entry cannot be written or its checksum
	 *         differs.
	 */
	private static function extract_one( ZipArchive $zip, $name, $dest, $size, array $checksums ) {
		if ( ! isset( $checksums[ $name ] ) ) {
			throw new RuntimeException( 'No checksum for ' . substr( $name, 0, 200 ) );
		}
		$dir = dirname( $dest );
		if ( ! is_dir( $dir ) && ! wp_mkdir_p( $dir ) ) {
			throw new RuntimeException( 'Cannot create directory ' . $dir );
		}
		if ( is_link( $dest ) || is_dir( $dest ) ) {
			throw new RuntimeException( 'Unexpected existing path at ' . $dest );
		}
		$in = $zip->getStream( $name );
		if ( ! $in ) {
			throw new RuntimeException( 'Cannot read ' . substr( $name, 0, 200 ) . ' from the package.' );
		}
		$out = fopen( $dest, 'wb' );
		if ( ! $out ) {
			fclose( $in );
			throw new RuntimeException( 'Cannot write ' . $dest );
		}
		$ctx     = hash_init( 'sha256' );
		$written = 0;
		try {
			while ( ! feof( $in ) ) {
				$buf = fread( $in, 1048576 );
				if ( false === $buf ) {
					throw new RuntimeException( 'Read error in ' . substr( $name, 0, 200 ) );
				}
				if ( '' === $buf ) {
					continue;
				}
				$written += strlen( $buf );
				if ( $written > $size ) {
					throw new RuntimeException( 'Entry ' . substr( $name, 0, 200 ) . ' is larger than its declared size.' );
				}
				hash_update( $ctx, $buf );
				if ( fwrite( $out, $buf ) !== strlen( $buf ) ) {
					throw new RuntimeException( 'Write error (disk full?) at ' . $dest );
				}
			}
		} finally {
			fclose( $in );
			fclose( $out );
		}
		if ( $written !== $size ) {
			wp_delete_file( $dest );
			throw new RuntimeException( 'Entry ' . substr( $name, 0, 200 ) . ' is shorter than its declared size.' );
		}
		if ( ! hash_equals( $checksums[ $name ], hash_final( $ctx ) ) ) {
			wp_delete_file( $dest );
			throw new RuntimeException( 'Checksum mismatch for ' . substr( $name, 0, 200 ) );
		}
		if ( defined( 'FS_CHMOD_FILE' ) ) {
			@chmod( $dest, FS_CHMOD_FILE ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
	}

	/**
	 * Copies files that the package reuses from the live site into the staging
	 * folder, starting at $state['ri'], checking each one's SHA-256 as it is
	 * read. A live file that is missing or differs means the live site changed
	 * since the package was made: the job stops before anything goes live.
	 *
	 * @param string   $live     The live wp-content folder.
	 * @param string   $staged   Staging root.
	 * @param array    $reuse    Path (wp-content/...) to sha256, in order.
	 * @param array    $state    ri (next index), reused, reusedBytes.
	 * @param callable $has_time Returns false when the slice is over.
	 * @return bool True when all files are copied.
	 * @throws Shipcove_Delta_Stale When a live file is missing or differs.
	 * @throws RuntimeException When a file cannot be written.
	 */
	public static function reuse( $live, $staged, array $reuse, array &$state, callable $has_time ) {
		$names = array_keys( $reuse );
		$n     = count( $names );
		if ( ! isset( $state['ri'] ) ) {
			$state['ri'] = 0;
		}
		while ( $state['ri'] < $n ) {
			if ( ! $has_time() ) {
				return false;
			}
			$name = (string) $names[ $state['ri'] ];
			$rel  = substr( $name, strlen( 'wp-content/' ) );
			$src  = $live . '/' . $rel;
			$dest = $staged . '/' . $rel;
			if ( is_link( $src ) || ! is_file( $src ) ) {
				throw new Shipcove_Delta_Stale( $name, 'is no longer on the live site' );
			}
			$dir = dirname( $dest );
			if ( ! is_dir( $dir ) && ! wp_mkdir_p( $dir ) ) {
				throw new RuntimeException( 'Cannot create directory ' . $dir );
			}
			if ( is_link( $dest ) || file_exists( $dest ) ) {
				throw new RuntimeException( 'Unexpected existing path at ' . $dest );
			}
			$in = @fopen( $src, 'rb' ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			if ( ! $in ) {
				throw new Shipcove_Delta_Stale( $name, 'cannot be read on the live site' );
			}
			$out = fopen( $dest, 'wb' );
			if ( ! $out ) {
				fclose( $in );
				throw new RuntimeException( 'Cannot write ' . $dest );
			}
			$ctx   = hash_init( 'sha256' );
			$bytes = 0;
			try {
				while ( ! feof( $in ) ) {
					$buf = fread( $in, 1048576 );
					if ( false === $buf ) {
						throw new Shipcove_Delta_Stale( $name, 'cannot be read on the live site' );
					}
					if ( '' === $buf ) {
						continue;
					}
					$bytes += strlen( $buf );
					hash_update( $ctx, $buf );
					if ( fwrite( $out, $buf ) !== strlen( $buf ) ) {
						throw new RuntimeException( 'Write error (disk full?) at ' . $dest );
					}
				}
			} finally {
				fclose( $in );
				fclose( $out );
			}
			if ( ! hash_equals( $reuse[ $name ], hash_final( $ctx ) ) ) {
				wp_delete_file( $dest );
				throw new Shipcove_Delta_Stale( $name, 'changed on the live site' );
			}
			if ( defined( 'FS_CHMOD_FILE' ) ) {
				@chmod( $dest, FS_CHMOD_FILE ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			}
			$state['reused']      = ( isset( $state['reused'] ) ? $state['reused'] : 0 ) + 1;
			$state['reusedBytes'] = ( isset( $state['reusedBytes'] ) ? $state['reusedBytes'] : 0 ) + $bytes;
			++$state['ri'];
		}
		return true;
	}

	/**
	 * Read reuse.sha256 from the zip.
	 *
	 * @param string $zip_path The package.
	 * @return array Path to sha256.
	 * @throws RuntimeException When the package or the list cannot be read.
	 */
	public static function read_reuse( $zip_path ) {
		$zip = new ZipArchive();
		if ( true !== $zip->open( $zip_path ) ) {
			throw new RuntimeException( 'Cannot open the package.' );
		}
		$raw = $zip->getFromName( 'reuse.sha256' );
		$zip->close();
		$v   = new Shipcove_Package_Validator( $zip_path, array() );
		$out = $v->parse_checksums( (string) $raw, 'reuse.sha256' );
		if ( null === $out ) {
			throw new RuntimeException( implode( ' ', $v->problems ) );
		}
		return $out;
	}

	/**
	 * Read checksums.sha256 from the zip.
	 *
	 * @param string $zip_path The package.
	 * @return array Path to sha256.
	 * @throws RuntimeException When the package or its checksums cannot be read.
	 */
	public static function read_checksums( $zip_path ) {
		$zip = new ZipArchive();
		if ( true !== $zip->open( $zip_path ) ) {
			throw new RuntimeException( 'Cannot open the package.' );
		}
		$raw = $zip->getFromName( 'checksums.sha256' );
		$zip->close();
		$v   = new Shipcove_Package_Validator( $zip_path, array() );
		$out = $v->parse_checksums( (string) $raw );
		if ( null === $out ) {
			throw new RuntimeException( implode( ' ', $v->problems ) );
		}
		return $out;
	}
}
