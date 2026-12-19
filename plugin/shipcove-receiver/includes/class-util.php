<?php
/**
 * Small helpers with no WordPress dependency (unit-testable).
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Small helpers shared by the receiver.
 */
class Shipcove_Util {

	const ID_ALPHABET = '0123456789abcdefghjkmnpqrstvwxyz'; // Crockford base32, lowercase.

	/**
	 * A setting from wp-config.php: SHIPCOVE_<NAME>, or else the name the
	 * plugin used before it was renamed, WPSHIP_<NAME>, so sites that set the
	 * old constants keep working.
	 *
	 * @param string $name     Name without the prefix, e.g. 'DATA_DIR'.
	 * @param mixed  $fallback Returned when neither constant is defined.
	 * @return mixed
	 */
	public static function config( $name, $fallback = null ) {
		foreach ( array( 'SHIPCOVE_', 'WPSHIP_' ) as $prefix ) {
			if ( defined( $prefix . $name ) ) {
				return constant( $prefix . $name );
			}
		}
		return $fallback;
	}

	/** Time-sortable 26-char id (ULID layout), lowercase [0-9a-z]. */
	public static function new_id() {
		$ms   = (int) floor( microtime( true ) * 1000 );
		$time = '';
		for ( $i = 0; $i < 10; $i++ ) {
			$time = self::ID_ALPHABET[ $ms % 32 ] . $time;
			$ms   = intdiv( $ms, 32 );
		}
		$rand  = '';
		$bytes = random_bytes( 16 );
		for ( $i = 0; $i < 16; $i++ ) {
			$rand .= self::ID_ALPHABET[ ord( $bytes[ $i ] ) % 32 ];
		}
		return $time . $rand;
	}

	/**
	 * Whether a value is an id made by new_id().
	 *
	 * @param mixed $id The value to check.
	 * @return bool
	 */
	public static function is_id( $id ) {
		return is_string( $id ) && 1 === preg_match( '/^[0-9a-z]{26}$/', $id );
	}

	/**
	 * A random token in lowercase hex.
	 *
	 * @param int $bytes How many random bytes to use.
	 * @return string
	 */
	public static function random_token( $bytes = 16 ) {
		return bin2hex( random_bytes( $bytes ) );
	}

	/**
	 * Base64url encoding without padding.
	 *
	 * @param string $bin The bytes to encode.
	 * @return string
	 */
	public static function b64url_encode( $bin ) {
		return rtrim( strtr( base64_encode( $bin ), '+/', '-_' ), '=' ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- base64url for key secrets and ids, not code.
	}

	/**
	 * Decodes base64url, with or without padding.
	 *
	 * @param string $str The text to decode.
	 * @return string|false False when the text is not valid base64.
	 */
	public static function b64url_decode( $str ) {
		$str = strtr( $str, '-_', '+/' );
		$pad = strlen( $str ) % 4;
		if ( $pad ) {
			$str .= str_repeat( '=', 4 - $pad );
		}
		return base64_decode( $str, true ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_decode -- base64url for key secrets and ids, not code.
	}

	/**
	 * A Unix time as an ISO 8601 UTC time, or null for none.
	 *
	 * @param int|string|null $ts The Unix time.
	 * @return string|null
	 */
	public static function iso( $ts ) {
		if ( null === $ts || '' === $ts || 0 === (int) $ts ) {
			return null;
		}
		return gmdate( 'Y-m-d\TH:i:s\Z', (int) $ts );
	}

	/**
	 * Parse php.ini size strings like "64M". Returns bytes, 0 for
	 * unlimited/unknown.
	 *
	 * @param string $value The php.ini value.
	 */
	public static function ini_bytes( $value ) {
		$value = trim( (string) $value );
		if ( '' === $value || '-1' === $value ) {
			return 0;
		}
		$num  = (float) $value;
		$unit = strtolower( substr( $value, -1 ) );
		switch ( $unit ) {
			case 'g':
				$num *= 1024;
				// fall through.
			case 'm':
				$num *= 1024;
				// fall through.
			case 'k':
				$num *= 1024;
		}
		return (int) $num;
	}

	/**
	 * A size in bytes as readable text, like "1.5 MB".
	 *
	 * @param int|float $bytes The size in bytes.
	 * @return string
	 */
	public static function human_bytes( $bytes ) {
		$bytes = (float) $bytes;
		$units = array( 'B', 'KB', 'MB', 'GB', 'TB' );
		$i     = 0;
		$last  = count( $units ) - 1;
		while ( $bytes >= 1024 && $i < $last ) {
			$bytes /= 1024;
			++$i;
		}
		return ( $i ? number_format( $bytes, 1 ) : (string) (int) $bytes ) . ' ' . $units[ $i ];
	}

	/**
	 * Strict sha256 hex check.
	 *
	 * @param mixed $v The value to check.
	 */
	public static function is_sha256( $v ) {
		return is_string( $v ) && 1 === preg_match( '/^[0-9a-f]{64}$/', $v );
	}

	/**
	 * Normalise a site URL: scheme://host[:port][/path] without trailing slash.
	 * Returns null when invalid.
	 *
	 * @param mixed $url The URL to normalise.
	 */
	public static function normalize_url( $url ) {
		if ( ! is_string( $url ) || strlen( $url ) > 2048 ) {
			return null;
		}
		$url   = trim( $url );
		$parts = parse_url( $url ); // phpcs:ignore WordPress.WP.AlternativeFunctions.parse_url_parse_url -- No WordPress here (unit-tested on its own); full URLs only.
		if ( ! $parts || empty( $parts['scheme'] ) || empty( $parts['host'] ) ) {
			return null;
		}
		$scheme = strtolower( $parts['scheme'] );
		if ( 'http' !== $scheme && 'https' !== $scheme ) {
			return null;
		}
		if ( isset( $parts['query'] ) || isset( $parts['fragment'] ) || isset( $parts['user'] ) || isset( $parts['pass'] ) ) {
			return null;
		}
		if ( ! preg_match( '/^[A-Za-z0-9.\-\[\]:]+$/', $parts['host'] ) ) {
			return null;
		}
		$out = $scheme . '://' . strtolower( $parts['host'] );
		if ( isset( $parts['port'] ) ) {
			$out .= ':' . (int) $parts['port'];
		}
		if ( isset( $parts['path'] ) ) {
			$path = rtrim( $parts['path'], '/' );
			if ( '' !== $path ) {
				if ( preg_match( '/[\s"\'<>\\\\]/', $path ) ) {
					return null;
				}
				$out .= $path;
			}
		}
		return $out;
	}
}
