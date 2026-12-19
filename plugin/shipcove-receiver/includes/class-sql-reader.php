<?php
/**
 * Streams SQL statements from a file, honouring quotes and comments, and
 * reports the byte offset after each statement so an import can resume.
 * No WordPress dependency.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Reads SQL files of any size 1 MiB at a time, so it uses PHP's file streams
// (WP_Filesystem can only read a whole file into memory). It has no WordPress
// dependency and is unit-tested on its own. Exception messages are never printed:
// the runner stores them as plain text in the job log.
// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_fopen, WordPress.WP.AlternativeFunctions.file_system_operations_fclose, WordPress.WP.AlternativeFunctions.file_system_operations_fread, WordPress.Security.EscapeOutput.ExceptionNotEscaped

/**
 * Reads a SQL dump one statement at a time.
 */
class Shipcove_SQL_Reader {

	const BLOCK = 1048576;

	/**
	 * The open SQL file.
	 *
	 * @var resource
	 */
	private $fh;

	/**
	 * Text read from the file and not yet returned.
	 *
	 * @var string
	 */
	private $buf = '';

	/**
	 * File offset of $buf[0].
	 *
	 * @var int
	 */
	private $base = 0;

	/**
	 * Whether the whole file has been read.
	 *
	 * @var bool
	 */
	private $eof = false;

	/**
	 * Largest statement accepted, in bytes.
	 *
	 * @var int
	 */
	private $max;

	/**
	 * Size of the file in bytes.
	 *
	 * @var int
	 */
	private $size;

	/**
	 * Opens a SQL file for reading.
	 *
	 * @param string $file        Path.
	 * @param int    $offset      Byte offset to start at (a statement boundary).
	 * @param int    $max_stmt    Largest statement accepted, in bytes.
	 * @param bool   $php_header  Skip a first line starting with "<?php" (Shipcove's own dumps).
	 *
	 * @throws RuntimeException When the file cannot be opened.
	 */
	public function __construct( $file, $offset = 0, $max_stmt = 16777216, $php_header = false ) {
		$this->fh = fopen( $file, 'rb' );
		if ( ! $this->fh ) {
			throw new RuntimeException( 'Cannot open SQL file.' );
		}
		$this->size = filesize( $file );
		$this->max  = $max_stmt;
		if ( 0 === (int) $offset && $php_header ) {
			$first = fgets( $this->fh, 4096 );
			if ( false !== $first && 0 === strpos( $first, '<?php' ) ) {
				$offset = strlen( $first );
			}
		}
		fseek( $this->fh, (int) $offset );
		$this->base = (int) $offset;
	}

	/**
	 * Closes the file.
	 */
	public function __destruct() {
		if ( is_resource( $this->fh ) ) {
			fclose( $this->fh );
		}
	}

	/**
	 * The size of the file in bytes.
	 *
	 * @return int
	 */
	public function size() {
		return $this->size;
	}

	/** Offset of the next unread statement. */
	public function offset() {
		return $this->base;
	}

	/**
	 * Reads the next block of the file into the buffer.
	 *
	 * @return bool False at the end of the file.
	 */
	private function fill() {
		if ( $this->eof ) {
			return false;
		}
		$data = fread( $this->fh, self::BLOCK );
		if ( false === $data || '' === $data ) {
			$this->eof = true;
			return false;
		}
		$this->buf .= $data;
		return true;
	}

	/**
	 * Next statement without its terminating ";" (comments are kept), or null at the end.
	 *
	 * @return string|null
	 */
	public function next() {
		while ( true ) {
			$stmt = $this->scan();
			if ( null === $stmt ) {
				return null;
			}
			if ( '' !== self::strip_leading_comments( $stmt ) ) {
				return $stmt;
			}
		}
	}

	/**
	 * Takes the next statement from the file, reading more as needed. A ";"
	 * inside quoted text or a comment does not end a statement.
	 *
	 * @return string|null The statement without its ";", or null at the end.
	 * @throws RuntimeException For a statement over the size limit, or unclosed
	 *                          quotes or comments at the end of the file.
	 */
	private function scan() {
		$i     = 0;
		$state = '';
		while ( true ) {
			$len = strlen( $this->buf );
			if ( $i > $this->max ) {
				throw new RuntimeException( 'An SQL statement at byte ' . $this->base . ' is larger than the limit of ' . $this->max . ' bytes.' );
			}
			if ( $i >= $len ) {
				if ( $this->fill() ) {
					continue;
				}
				// End of file: the remainder is a last statement without ";".
				$rest        = $this->buf;
				$this->base += strlen( $rest );
				$this->buf   = '';
				if ( '' !== $state && '-' !== $state && '*' !== $state ) {
					throw new RuntimeException( 'Unterminated string or identifier at the end of the SQL file.' );
				}
				return '' === trim( $rest ) ? null : $rest;
			}
			switch ( $state ) {
				case '':
					$i += strcspn( $this->buf, ";'\"`-#/", $i );
					if ( $i >= $len ) {
						continue 2;
					}
					$c = $this->buf[ $i ];
					if ( ';' === $c ) {
						$stmt        = substr( $this->buf, 0, $i );
						$this->base += $i + 1;
						$this->buf   = (string) substr( $this->buf, $i + 1 );
						return $stmt;
					}
					if ( "'" === $c || '"' === $c || '`' === $c ) {
						$state = $c;
						++$i;
						continue 2;
					}
					if ( '#' === $c ) {
						$state = '-';
						++$i;
						continue 2;
					}
					// '-' or '/': need a lookahead character.
					if ( $i + 2 >= $len && ! $this->eof && $this->fill() ) {
						continue 2;
					}
					$n1 = isset( $this->buf[ $i + 1 ] ) ? $this->buf[ $i + 1 ] : '';
					$n2 = isset( $this->buf[ $i + 2 ] ) ? $this->buf[ $i + 2 ] : '';
					if ( '-' === $c && '-' === $n1 && ( '' === $n2 || ord( $n2 ) <= 32 ) ) {
						$state = '-';
						$i    += 2;
					} elseif ( '/' === $c && '*' === $n1 ) {
						$state = '*';
						$i    += 2;
					} else {
						++$i;
					}
					break;
				case '-':
					$p = strpos( $this->buf, "\n", $i );
					if ( false === $p ) {
						$i = $len;
					} else {
						$i     = $p + 1;
						$state = '';
					}
					break;
				case '*':
					$p = strpos( $this->buf, '*/', $i );
					if ( false === $p ) {
						$i = max( $i, $len - 1 );
						if ( $i < $len && ! $this->fill() ) {
							throw new RuntimeException( 'Unterminated comment at the end of the SQL file.' );
						}
					} else {
						$i     = $p + 2;
						$state = '';
					}
					break;
				default: // Inside a quote: ' " or `.
					$stops = '`' === $state ? '`' : $state . '\\';
					$i    += strcspn( $this->buf, $stops, $i );
					if ( $i >= $len ) {
						continue 2;
					}
					if ( '\\' === $this->buf[ $i ] ) {
						if ( $i + 1 >= $len && ! $this->fill() ) {
							++$i;
							continue 2;
						}
						$i += 2;
					} else {
						$state = '';
						++$i;
					}
			}
		}
	}

	/**
	 * Remove leading whitespace and plain comments (keeps /*! conditional
	 * comments).
	 *
	 * @param string $sql A statement.
	 */
	public static function strip_leading_comments( $sql ) {
		while ( true ) {
			$sql = ltrim( $sql );
			if ( '' === $sql ) {
				return '';
			}
			if ( 0 === strpos( $sql, '#' ) || ( 0 === strpos( $sql, '--' ) && ( strlen( $sql ) === 2 || ord( $sql[2] ) <= 32 ) ) ) {
				$p   = strpos( $sql, "\n" );
				$sql = false === $p ? '' : substr( $sql, $p + 1 );
				continue;
			}
			if ( 0 === strpos( $sql, '/*' ) && 0 !== strpos( $sql, '/*!' ) ) {
				$p   = strpos( $sql, '*/', 2 );
				$sql = false === $p ? '' : substr( $sql, $p + 2 );
				continue;
			}
			return $sql;
		}
	}
}
