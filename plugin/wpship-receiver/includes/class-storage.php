<?php
/**
 * Where WPShip keeps packages, staging files and backups.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WPShip_Storage {

	const OPTION_DIR = 'wpship_data_dir';

	/** @var string|null */
	private static $dir = null;

	/**
	 * Resolve (and create) the data directory. It must be on the same filesystem
	 * as wp-content so directories can be swapped with rename().
	 *
	 * @return string Absolute path without trailing slash.
	 * @throws RuntimeException When no usable directory exists.
	 */
	public static function data_dir() {
		if ( null !== self::$dir ) {
			return self::$dir;
		}
		$content = untrailingslashit( WP_CONTENT_DIR );

		$candidates = array();
		if ( defined( 'WPSHIP_DATA_DIR' ) && WPSHIP_DATA_DIR ) {
			$candidates[] = array( untrailingslashit( WPSHIP_DATA_DIR ), false );
		} else {
			$saved = get_option( self::OPTION_DIR );
			if ( is_string( $saved ) && '' !== $saved ) {
				$candidates[] = array( $saved, 0 === strpos( $saved, $content . '/' ) );
			}
			$private = dirname( untrailingslashit( ABSPATH ) ) . '/private';
			if ( @is_dir( $private ) && @is_writable( $private ) && self::same_device( $private, $content ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
				$candidates[] = array( $private . '/wpship', false );
			}
			$candidates[] = array( $content . '/wpship-data-' . WPShip_Util::random_token( 12 ), true );
		}

		foreach ( $candidates as $candidate ) {
			list( $path, $in_webroot ) = $candidate;
			if ( ! @is_dir( $path ) && ! @wp_mkdir_p( $path ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
				continue;
			}
			if ( ! @is_writable( $path ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
				continue;
			}
			self::protect_dir( $path, $in_webroot );
			if ( ! defined( 'WPSHIP_DATA_DIR' ) && get_option( self::OPTION_DIR ) !== $path ) {
				update_option( self::OPTION_DIR, $path, false );
			}
			foreach ( array( 'jobs', 'backups' ) as $sub ) {
				if ( ! is_dir( $path . '/' . $sub ) ) {
					wp_mkdir_p( $path . '/' . $sub );
					self::protect_dir( $path . '/' . $sub, $in_webroot );
				}
			}
			self::$dir = $path;
			return $path;
		}
		throw new RuntimeException( 'No writable data directory for WPShip. Define WPSHIP_DATA_DIR in wp-config.php.' );
	}

	/** Write deny rules so the directory is not served even if it sits under the web root. */
	public static function protect_dir( $path, $in_webroot = true ) {
		$files = array(
			'index.php'  => "<?php\n// Silence is golden.\n",
			'index.html' => '',
			'.htaccess'  => "Require all denied\n<IfModule !mod_authz_core.c>\nDeny from all\n</IfModule>\nOptions -Indexes\n",
			'web.config' => "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<configuration><system.webServer><authorization><deny users=\"*\" /></authorization></system.webServer></configuration>\n",
		);
		foreach ( $files as $name => $body ) {
			$file = $path . '/' . $name;
			if ( ! file_exists( $file ) ) {
				@file_put_contents( $file, $body ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
			}
		}
	}

	public static function same_device( $a, $b ) {
		$sa = @stat( $a ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$sb = @stat( $b ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		return $sa && $sb && $sa['dev'] === $sb['dev'];
	}

	public static function job_dir( $id, $create = true ) {
		if ( ! WPShip_Util::is_id( $id ) ) {
			throw new InvalidArgumentException( 'Bad job id' );
		}
		$dir = self::data_dir() . '/jobs/' . $id;
		if ( $create && ! is_dir( $dir ) ) {
			wp_mkdir_p( $dir );
		}
		return $dir;
	}

	public static function backup_dir( $id, $create = true ) {
		if ( ! WPShip_Util::is_id( $id ) ) {
			throw new InvalidArgumentException( 'Bad job id' );
		}
		$dir = self::data_dir() . '/backups/' . $id;
		if ( $create && ! is_dir( $dir ) ) {
			wp_mkdir_p( $dir );
		}
		return $dir;
	}

	public static function disk_free() {
		if ( ! function_exists( 'disk_free_space' ) ) {
			return null;
		}
		try {
			$free = @disk_free_space( self::data_dir() ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		} catch ( Throwable $e ) {
			return null;
		}
		return false === $free ? null : (int) $free;
	}

	/** Recursively delete a directory without following symlinks. */
	public static function rrmdir( $dir ) {
		if ( is_link( $dir ) || is_file( $dir ) ) {
			return @unlink( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		if ( ! is_dir( $dir ) ) {
			return true;
		}
		$items = @scandir( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		if ( false === $items ) {
			return false;
		}
		foreach ( $items as $item ) {
			if ( '.' === $item || '..' === $item ) {
				continue;
			}
			self::rrmdir( $dir . '/' . $item );
		}
		return @rmdir( $dir ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
	}

	/** Recursively copy a directory (symlinks are skipped). */
	public static function rcopy( $src, $dst ) {
		if ( is_link( $src ) ) {
			return true;
		}
		if ( is_file( $src ) ) {
			return @copy( $src, $dst ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		if ( ! is_dir( $dst ) && ! wp_mkdir_p( $dst ) ) {
			return false;
		}
		$ok = true;
		foreach ( scandir( $src ) as $item ) {
			if ( '.' === $item || '..' === $item ) {
				continue;
			}
			$ok = self::rcopy( $src . '/' . $item, $dst . '/' . $item ) && $ok;
		}
		return $ok;
	}

	/** rename() with a copy+delete fallback across filesystems. */
	public static function move( $src, $dst ) {
		if ( @rename( $src, $dst ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
			return true;
		}
		if ( ! file_exists( $src ) ) {
			return false;
		}
		if ( ! self::rcopy( $src, $dst ) ) {
			self::rrmdir( $dst );
			return false;
		}
		self::rrmdir( $src );
		return true;
	}

	public static function dir_size( $dir ) {
		$size = 0;
		if ( ! is_dir( $dir ) ) {
			return 0;
		}
		$it = new RecursiveIteratorIterator( new RecursiveDirectoryIterator( $dir, FilesystemIterator::SKIP_DOTS ) );
		foreach ( $it as $f ) {
			if ( $f->isFile() && ! $f->isLink() ) {
				$size += $f->getSize();
			}
		}
		return $size;
	}
}
