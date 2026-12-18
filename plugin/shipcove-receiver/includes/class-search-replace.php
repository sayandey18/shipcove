<?php
/**
 * Serialization-safe URL replacement.
 *
 * Serialized PHP is parsed by hand (never unserialize()), so no object is ever
 * instantiated and classes that are not loaded keep their data. String lengths
 * are recomputed after replacement. No WordPress dependency.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Replaces the source site URL with the production URL in database values.
 */
class Shipcove_Search_Replace {

	/**
	 * A match must not continue the host or port: not followed by a letter,
	 * digit or "-", nor by "." plus a letter or digit (localhost:8881.example).
	 * A sentence-ending full stop ("… http://localhost:8881.") is fine.
	 */
	const BOUNDARY  = '(?![A-Za-z0-9\-]|\.[A-Za-z0-9])';
	const MAX_DEPTH = 256;

	/**
	 * Regular expressions for each form of the source URL.
	 *
	 * @var string[]
	 */
	private $patterns = array();

	/**
	 * The replacement for each pattern.
	 *
	 * @var string[]
	 */
	private $replacements = array();

	/**
	 * Text that any value needing a change must contain.
	 *
	 * @var string[]
	 */
	private $needles = array();

	/**
	 * Number of values that looked serialized but could not be parsed (left unchanged).
	 *
	 * @var int
	 */
	public $bad_serialized = 0;

	/**
	 * Number of values changed.
	 *
	 * @var int
	 */
	public $changed = 0;

	/**
	 * Prepares the replacements for one pair of URLs.
	 *
	 * @param string $from Source site URL, e.g. http://localhost:8881 (no trailing slash).
	 * @param string $to   Production URL, e.g. https://example.com.
	 *
	 * @throws InvalidArgumentException When either URL is not usable.
	 */
	public function __construct( $from, $to ) {
		$from = rtrim( $from, '/' );
		$to   = rtrim( $to, '/' );
		$fp   = preg_replace( '#^https?://#i', '', $from ); // Host, port and path.
		$tp   = preg_replace( '#^https?://#i', '', $to );
		$ts   = strtolower( (string) parse_url( $to, PHP_URL_SCHEME ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.parse_url_parse_url -- No WordPress here (unit-tested on its own).
		if ( '' === $fp || '' === $tp || ! in_array( $ts, array( 'http', 'https' ), true ) ) {
			throw new InvalidArgumentException( 'Bad URLs for search/replace.' );
		}
		$to_full = $ts . '://' . $tp;
		$pairs   = array();
		foreach ( array( 'http', 'https' ) as $scheme ) {
			$pairs[] = array( $scheme . '://' . $fp, $to_full );
			$pairs[] = array( str_replace( '/', '\\/', $scheme . '://' . $fp ), str_replace( '/', '\\/', $to_full ) );
			$pairs[] = array( rawurlencode( $scheme . '://' . $fp ), rawurlencode( $to_full ) );
		}
		// Protocol-relative forms (after the full forms are gone).
		$pairs[] = array( '//' . $fp, '//' . $tp );
		$pairs[] = array( str_replace( '/', '\\/', '//' . $fp ), str_replace( '/', '\\/', '//' . $tp ) );
		$pairs[] = array( rawurlencode( '//' . $fp ), rawurlencode( '//' . $tp ) );

		foreach ( $pairs as $pair ) {
			$this->patterns[]     = '~' . preg_quote( $pair[0], '~' ) . self::BOUNDARY . '~i';
			$this->replacements[] = str_replace( array( '\\', '$' ), array( '\\\\', '\\$' ), $pair[1] );
		}
		$hostport      = explode( '/', $fp )[0];
		$this->needles = array_values( array_unique( array( strtolower( $hostport ), strtolower( rawurlencode( $hostport ) ) ) ) );
	}

	/** SQL LIKE needles that any value needing a change must contain. */
	public function needles() {
		return $this->needles;
	}

	/**
	 * Whether a value contains the source host at all.
	 *
	 * @param string $s The value.
	 * @return bool
	 */
	public function might_match( $s ) {
		foreach ( $this->needles as $n ) {
			if ( false !== stripos( $s, $n ) ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Replaces the URLs in plain text.
	 *
	 * @param string $s The text.
	 * @return string
	 */
	public function plain( $s ) {
		$out = preg_replace( $this->patterns, $this->replacements, $s );
		return null === $out ? $s : $out; // null on invalid UTF-8 is impossible (no /u), but be safe.
	}

	/**
	 * Whether a value looks like PHP serialized data.
	 *
	 * @param string $s The value.
	 * @return bool
	 */
	public static function looks_serialized( $s ) {
		$s = trim( $s );
		if ( strlen( $s ) < 4 ) {
			return 'N;' === $s;
		}
		$last = substr( $s, -1 );
		if ( ';' !== $last && '}' !== $last ) {
			return false;
		}
		return 1 === preg_match( '/^(?:[aOC]:\d+:[{"]|s:\d+:"|[id]:-?[0-9.eE+\-INFA]+;|b:[01];|N;|E:\d+:")/', $s );
	}

	/**
	 * Replace in one database value. Returns the new value (same string when
	 * unchanged).
	 *
	 * @param mixed $s The value.
	 */
	public function replace( $s ) {
		if ( ! is_string( $s ) || '' === $s || ! $this->might_match( $s ) ) {
			return $s;
		}
		$out = $this->value( $s, 0 );
		if ( $out !== $s ) {
			++$this->changed;
		}
		return $out;
	}

	/**
	 * Replaces in a value, parsing it first when it looks serialized.
	 *
	 * @param string $s     The value.
	 * @param int    $depth How deep in serialized data this value is.
	 * @return string
	 */
	private function value( $s, $depth ) {
		if ( ! $this->might_match( $s ) ) {
			return $s;
		}
		if ( $depth < self::MAX_DEPTH && self::looks_serialized( $s ) ) {
			$lead  = strlen( $s ) - strlen( ltrim( $s ) );
			$body  = trim( $s );
			$trail = substr( $s, $lead + strlen( $body ) );
			$i     = 0;
			try {
				$new = $this->ser( $body, $i, $depth + 1 );
			} catch ( UnexpectedValueException $e ) {
				$new = null;
			}
			if ( null === $new || strlen( $body ) !== $i ) {
				++$this->bad_serialized;
				return $s;
			}
			return substr( $s, 0, $lead ) . $new . $trail;
		}
		return $this->plain( $s );
	}

	/**
	 * Moves past fixed text in serialized data.
	 *
	 * @param string $s   The serialized data.
	 * @param int    $i   The position, moved past the text.
	 * @param string $lit The text that must come next.
	 * @throws UnexpectedValueException When other text comes next.
	 */
	private static function expect( $s, &$i, $lit ) {
		if ( substr( $s, $i, strlen( $lit ) ) !== $lit ) {
			throw new UnexpectedValueException( 'bad serialized data' );
		}
		$i += strlen( $lit );
	}

	/**
	 * Reads a whole number in serialized data, up to an end mark.
	 *
	 * @param string $s   The serialized data.
	 * @param int    $i   The position, moved past the end mark.
	 * @param string $end The end mark.
	 * @return int
	 * @throws UnexpectedValueException When there is no whole number there.
	 */
	private static function int_until( $s, &$i, $end ) {
		$p = strpos( $s, $end, $i );
		if ( false === $p ) {
			throw new UnexpectedValueException( 'bad serialized data' );
		}
		$num = substr( $s, $i, $p - $i );
		if ( ! preg_match( '/^\d{1,10}$/', $num ) ) {
			throw new UnexpectedValueException( 'bad serialized data' );
		}
		$i = $p + strlen( $end );
		return (int) $num;
	}

	/**
	 * Parse one serialized value at $i and return it rewritten.
	 *
	 * @param string $s     The serialized data.
	 * @param int    $i     The position, moved past the value.
	 * @param int    $depth How deep in serialized data this value is.
	 * @return string
	 * @throws UnexpectedValueException For data that is not valid.
	 */
	private function ser( $s, &$i, $depth ) {
		if ( $depth > self::MAX_DEPTH || ! isset( $s[ $i ] ) ) {
			throw new UnexpectedValueException( 'bad serialized data' );
		}
		$t     = $s[ $i ];
		$start = $i;
		switch ( $t ) {
			case 'N':
				self::expect( $s, $i, 'N;' );
				return 'N;';
			case 'b':
			case 'i':
			case 'd':
			case 'r':
			case 'R':
				$p = strpos( $s, ';', $i );
				if ( false === $p || ':' !== ( isset( $s[ $i + 1 ] ) ? $s[ $i + 1 ] : '' ) ) {
					throw new UnexpectedValueException( 'bad serialized data' );
				}
				$tok = substr( $s, $i + 2, $p - $i - 2 );
				if ( ! preg_match( '/^[-+0-9.eEINFA]{1,64}$/', $tok ) ) {
					throw new UnexpectedValueException( 'bad serialized data' );
				}
				$i = $p + 1;
				return substr( $s, $start, $i - $start );
			case 's':
				self::expect( $s, $i, 's:' );
				$len = self::int_until( $s, $i, ':"' );
				if ( $i + $len + 2 > strlen( $s ) ) {
					throw new UnexpectedValueException( 'bad serialized data' );
				}
				$str = substr( $s, $i, $len );
				$i  += $len;
				self::expect( $s, $i, '";' );
				$new = $this->value( $str, $depth );
				return 's:' . strlen( $new ) . ':"' . $new . '";';
			case 'E':
				self::expect( $s, $i, 'E:' );
				$len = self::int_until( $s, $i, ':"' );
				$i  += $len;
				self::expect( $s, $i, '";' );
				return substr( $s, $start, $i - $start );
			case 'a':
				self::expect( $s, $i, 'a:' );
				$n   = self::int_until( $s, $i, ':{' );
				$out = 'a:' . $n . ':{';
				for ( $k = 0; $k < $n; $k++ ) {
					$out .= $this->key( $s, $i );
					$out .= $this->ser( $s, $i, $depth + 1 );
				}
				self::expect( $s, $i, '}' );
				return $out . '}';
			case 'O':
				self::expect( $s, $i, 'O:' );
				$clen  = self::int_until( $s, $i, ':"' );
				$class = substr( $s, $i, $clen );
				$i    += $clen;
				self::expect( $s, $i, '":' );
				$n   = self::int_until( $s, $i, ':{' );
				$out = 'O:' . $clen . ':"' . $class . '":' . $n . ':{';
				for ( $k = 0; $k < $n; $k++ ) {
					$out .= $this->key( $s, $i );
					$out .= $this->ser( $s, $i, $depth + 1 );
				}
				self::expect( $s, $i, '}' );
				return $out . '}';
			case 'C':
				// Custom serialization: opaque payload, copied unchanged.
				self::expect( $s, $i, 'C:' );
				$clen = self::int_until( $s, $i, ':"' );
				$i   += $clen;
				self::expect( $s, $i, '":' );
				$dlen = self::int_until( $s, $i, ':{' );
				$i   += $dlen;
				self::expect( $s, $i, '}' );
				return substr( $s, $start, $i - $start );
		}
		throw new UnexpectedValueException( 'bad serialized data' );
	}

	/**
	 * Array/object keys are ints or strings; keys are never rewritten (lengths
	 * stay valid).
	 *
	 * @param string $s The serialized data.
	 * @param int    $i The position, moved past the key.
	 * @return string
	 * @throws UnexpectedValueException For data that is not valid.
	 */
	private function key( $s, &$i ) {
		$start = $i;
		if ( isset( $s[ $i ] ) && 'i' === $s[ $i ] ) {
			$p = strpos( $s, ';', $i );
			if ( false === $p || ! preg_match( '/^i:-?\d{1,20}$/', substr( $s, $i, $p - $i ) ) ) {
				throw new UnexpectedValueException( 'bad serialized data' );
			}
			$i = $p + 1;
			return substr( $s, $start, $i - $start );
		}
		self::expect( $s, $i, 's:' );
		$len = self::int_until( $s, $i, ':"' );
		$i  += $len;
		self::expect( $s, $i, '";' );
		return substr( $s, $start, $i - $start );
	}
}
