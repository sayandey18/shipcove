<?php
/**
 * Where Shipcove keeps packages, staging files and backups.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Shipcove_Storage {

	const OPTION_DIR = 'shipcove_data_dir';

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
		$fixed = Shipcove_Util::config( 'DATA_DIR' );
		if ( $fixed ) {
			$candidates[] = array( untrailingslashit( $fixed ), false );
		} else {
			$site_path = (string) wp_parse_url( site_url(), PHP_URL_PATH );
			$saved     = get_option( self::OPTION_DIR );
			if ( is_string( $saved ) && '' !== $saved && ! self::is_shared_legacy_dir( $saved, ABSPATH, $site_path ) ) {
				$candidates[] = array( $saved, 0 === strpos( $saved, $content . '/' ) );
			}
			$spot = self::private_data_path( ABSPATH, $site_path );
			if ( $spot ) {
				list( $private, $name ) = $spot;
				if ( @is_dir( $private ) && @is_writable( $private ) && self::same_device( $private, $content ) ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
					$candidates[] = array( $private . '/' . $name, false );
				}
			}
			$candidates[] = array( $content . '/shipcove-data-' . Shipcove_Util::random_token( 12 ), true );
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
			if ( ! $fixed && get_option( self::OPTION_DIR ) !== $path ) {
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
		throw new RuntimeException( 'No writable data directory for Shipcove. Define SHIPCOVE_DATA_DIR in wp-config.php.' );
	}

	/**
	 * Where Shipcove's data goes inside the hosting account's "private" folder,
	 * which Plesk (and some other panels) create next to the domain's document root (httpdocs) and the
	 * web server never serves.
	 *
	 * WordPress at the top of the domain (site address with no path): the
	 * folder next to WordPress' own folder, private/shipcove, as before.
	 * WordPress in a subfolder of the domain (https://example.com/projects/site),
	 * often one of several sites side by side: the domain's private folder,
	 * with one folder per site (private/shipcove-projects-site-1a2b3c), so sites
	 * never share packages or backups.
	 *
	 * @param string $abspath   WordPress' folder (ABSPATH).
	 * @param string $site_path Path part of the site address, '' or '/projects/site'.
	 * @return array|null array( private folder, folder name inside it ), or null
	 *                    when WordPress' folder does not match its address, so the
	 *                    document root cannot be worked out.
	 */
	public static function private_data_path( $abspath, $site_path ) {
		$abspath   = rtrim( str_replace( '\\', '/', (string) $abspath ), '/' );
		$site_path = trim( str_replace( '\\', '/', (string) $site_path ), '/' );
		if ( '' === $abspath ) {
			return null;
		}
		if ( '' === $site_path ) {
			return array( dirname( $abspath ) . '/private', 'shipcove' );
		}
		$suffix = '/' . rawurldecode( $site_path );
		if ( strlen( $abspath ) <= strlen( $suffix ) || substr( $abspath, -strlen( $suffix ) ) !== $suffix ) {
			return null;
		}
		$docroot = substr( $abspath, 0, -strlen( $suffix ) );
		$slug    = strtolower( trim( (string) preg_replace( '/[^A-Za-z0-9]+/', '-', $site_path ), '-' ) );
		$slug    = substr( $slug, 0, 60 );
		$name    = 'shipcove-' . ( '' !== $slug ? $slug . '-' : '' ) . substr( md5( strtolower( $site_path ) ), 0, 6 );
		return array( dirname( $docroot ) . '/private', $name );
	}

	/**
	 * True for the data folder that version 1.0.0 picked for a WordPress in a
	 * subfolder of its domain: a "private" folder next to WordPress' folder.
	 * That folder is inside the domain's document root and shared by every
	 * site beside it, so it is not used again.
	 */
	public static function is_shared_legacy_dir( $dir, $abspath, $site_path ) {
		if ( '' === trim( (string) $site_path, '/' ) ) {
			return false;
		}
		$legacy = dirname( rtrim( str_replace( '\\', '/', (string) $abspath ), '/' ) ) . '/private/shipcove';
		return rtrim( str_replace( '\\', '/', (string) $dir ), '/' ) === $legacy;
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
		if ( ! Shipcove_Util::is_id( $id ) ) {
			throw new InvalidArgumentException( 'Bad job id' );
		}
		$dir = self::data_dir() . '/jobs/' . $id;
		if ( $create && ! is_dir( $dir ) ) {
			wp_mkdir_p( $dir );
		}
		return $dir;
	}

	public static function backup_dir( $id, $create = true ) {
		if ( ! Shipcove_Util::is_id( $id ) ) {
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
