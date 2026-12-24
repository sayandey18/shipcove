<?php
/**
 * Writing tar (ustar) archive headers, for the export a Studio site pulls.
 * Pure PHP with no WordPress calls, so it can be unit-tested.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Builds tar headers. A name longer than ustar allows, or a size of 8 GiB or
 * more, gets a pax extended header first (POSIX.1-2001), which every tar
 * reader in use today understands.
 */
class Shipcove_Tar {

	const BLOCK = 512;

	/**
	 * The header block(s) for one regular file.
	 *
	 * @param string $name  The path inside the archive, with "/".
	 * @param int    $size  The file's size in bytes.
	 * @param int    $mtime Modification time (Unix).
	 * @return string One or more 512-byte blocks.
	 */
	public static function file_header( $name, $size, $mtime ) {
		$pax                         = array();
		list( $ustar_name, $prefix ) = self::split_name( $name );
		if ( null === $ustar_name ) {
			$pax['path'] = $name;
			$ustar_name  = substr( self::ascii( basename( $name ) ), 0, 99 );
			$prefix      = '';
		}
		if ( $size > 077777777777 ) {
			$pax['size'] = (string) $size;
		}
		$out = '';
		if ( $pax ) {
			$body = '';
			foreach ( $pax as $key => $value ) {
				$body .= self::pax_record( $key, $value );
			}
			$out .= self::header( 'PaxHeader/' . substr( self::ascii( basename( $name ) ), 0, 80 ), strlen( $body ), $mtime, 'x', '' );
			$out .= $body . self::padding( strlen( $body ) );
		}
		return $out . self::header( $ustar_name, $size > 077777777777 ? 0 : $size, $mtime, '0', $prefix );
	}

	/**
	 * Zero bytes that fill the last block of an entry of this size.
	 *
	 * @param int $size The entry's size.
	 * @return string
	 */
	public static function padding( $size ) {
		$rest = $size % self::BLOCK;
		return 0 === $rest ? '' : str_repeat( "\0", self::BLOCK - $rest );
	}

	/**
	 * The two zero blocks that end an archive.
	 *
	 * @return string
	 */
	public static function end() {
		return str_repeat( "\0", 2 * self::BLOCK );
	}

	/**
	 * Splits a name into ustar's name (100) and prefix (155) fields, or
	 * returns [null, null] when it needs a pax header.
	 *
	 * @param string $name The path.
	 * @return array
	 */
	private static function split_name( $name ) {
		if ( ! preg_match( '/^[\x20-\x7e]+$/', $name ) ) {
			return array( null, null );
		}
		if ( strlen( $name ) <= 100 ) {
			return array( $name, '' );
		}
		$cut = strrpos( substr( $name, 0, 156 ), '/' );
		if ( false === $cut || strlen( $name ) - $cut - 1 > 100 || 0 === $cut ) {
			return array( null, null );
		}
		return array( substr( $name, $cut + 1 ), substr( $name, 0, $cut ) );
	}

	/**
	 * One pax record: "<length> <key>=<value>\n", where the length counts itself.
	 *
	 * @param string $key   The keyword.
	 * @param string $value The value.
	 * @return string
	 */
	private static function pax_record( $key, $value ) {
		$rest      = ' ' . $key . '=' . $value . "\n";
		$len       = strlen( $rest ) + 1;
		$line      = $len . $rest;
		$line_size = strlen( $line );
		while ( $line_size !== $len ) {
			++$len;
			$line      = $len . $rest;
			$line_size = strlen( $line );
		}
		return $line;
	}

	/**
	 * One ustar header block.
	 *
	 * @param string $name   The name field.
	 * @param int    $size   The size.
	 * @param int    $mtime  Modification time.
	 * @param string $type   The type flag ('0' file, 'x' pax header).
	 * @param string $prefix The prefix field.
	 * @return string
	 */
	private static function header( $name, $size, $mtime, $type, $prefix ) {
		$h   = str_pad( $name, 100, "\0" );
		$h  .= self::octal( 0644, 8 );
		$h  .= self::octal( 0, 8 );
		$h  .= self::octal( 0, 8 );
		$h  .= self::octal( $size, 12 );
		$h  .= self::octal( max( 0, (int) $mtime ), 12 );
		$h  .= str_repeat( ' ', 8 ); // Checksum, filled in below.
		$h  .= $type;
		$h  .= str_repeat( "\0", 100 ); // Link name.
		$h  .= "ustar\0" . '00';
		$h  .= str_repeat( "\0", 32 ) . str_repeat( "\0", 32 ); // User and group names.
		$h  .= self::octal( 0, 8 ) . self::octal( 0, 8 ); // Device numbers.
		$h  .= str_pad( $prefix, 155, "\0" );
		$h   = str_pad( $h, self::BLOCK, "\0" );
		$sum = 0;
		for ( $i = 0; $i < self::BLOCK; $i++ ) {
			$sum += ord( $h[ $i ] );
		}
		return substr( $h, 0, 148 ) . sprintf( '%06o', $sum ) . "\0 " . substr( $h, 156 );
	}

	/**
	 * A number as a NUL-terminated octal field.
	 *
	 * @param int $n     The number.
	 * @param int $width The field width.
	 * @return string
	 */
	private static function octal( $n, $width ) {
		return str_pad( decoct( $n ), $width - 1, '0', STR_PAD_LEFT ) . "\0";
	}

	/**
	 * Only printable ASCII, for the name field of a header that a pax record
	 * overrides.
	 *
	 * @param string $s The text.
	 * @return string
	 */
	private static function ascii( $s ) {
		$out = preg_replace( '/[^\x20-\x7e]/', '_', $s );
		return '' === $out ? 'file' : $out;
	}
}
