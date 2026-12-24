<?php
/**
 * Resumable SQL dump of the production tables, written in the same SQL subset
 * the importer accepts, so a backup is restored with the same code path.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// The dump streams tables of any size into a file in Shipcove's data folder, so it
// uses PHP's file functions and reads rows through Shipcove_DB's mysqli connection
// (see class-db.php for why). WP_Filesystem cannot append to a file, and it may need
// FTP details that a REST request does not have.
// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents, WordPress.WP.AlternativeFunctions.file_system_operations_fopen, WordPress.WP.AlternativeFunctions.file_system_operations_fclose, WordPress.WP.AlternativeFunctions.file_system_operations_fwrite, WordPress.DB.RestrictedFunctions

/**
 * Writes a resumable SQL backup of production tables.
 */
class Shipcove_SQL_Dumper {

	const HEADER     = "<?php exit; ?>\n";
	const ROW_BATCH  = 500;
	const INSERT_MAX = 1048576;

	/**
	 * Start a dump.
	 *
	 * @param string   $file    The dump file.
	 * @param string[] $tables  The tables to dump.
	 * @param string   $charset The connection character set.
	 * @param array    $options names: table name to the name to write it
	 *                          under; plain: true for a .sql file without the
	 *                          PHP guard line (an export, not a backup).
	 * @return array State to pass to step().
	 * @throws RuntimeException When the file cannot be written.
	 */
	public static function start( $file, array $tables, $charset, array $options = array() ) {
		$plain = ! empty( $options['plain'] );
		$head  = ( $plain ? '' : self::HEADER )
			. ( $plain ? '-- Shipcove export' : '-- Shipcove backup dump' ) . "\n"
			. '-- Created: ' . gmdate( 'c' ) . "\n"
			. '-- Tables: ' . count( $tables ) . "\n"
			. "SET NAMES {$charset};\n";
		if ( false === file_put_contents( $file, $head ) ) {
			throw new RuntimeException( 'Cannot write the backup file.' );
		}
		return array(
			'tables' => array_values( $tables ),
			'ti'     => 0,
			'phase'  => 'schema',
			'last'   => null,
			'offset' => 0,
			'bytes'  => strlen( $head ),
			'rows'   => 0,
			'names'  => isset( $options['names'] ) && is_array( $options['names'] ) ? $options['names'] : array(),
		);
	}

	/**
	 * The name a table is written under.
	 *
	 * @param array  $state Dump state.
	 * @param string $table The table.
	 * @return string
	 */
	private static function out_name( array $state, $table ) {
		return isset( $state['names'][ $table ] ) ? (string) $state['names'][ $table ] : $table;
	}

	/**
	 * Dump until $has_time() returns false. Returns true when the dump is complete.
	 *
	 * @param string        $file      The dump file.
	 * @param array         $state     State from start(), updated as the dump goes on.
	 * @param callable      $has_time  Returns false when the slice is over.
	 * @param callable|null $transform Called with the table, the column names
	 *                                 and one row (a list of values); returns the
	 *                                 row to write, or null to leave it out.
	 * @return bool
	 * @throws RuntimeException When the file cannot be written or a table cannot be read.
	 */
	public static function step( $file, array &$state, callable $has_time, $transform = null ) {
		// Discard anything a crashed slice wrote after the last saved point.
		clearstatcache( true, $file );
		if ( filesize( $file ) > $state['bytes'] ) {
			$fh = fopen( $file, 'r+b' );
			ftruncate( $fh, $state['bytes'] );
			fclose( $fh );
		}
		$fh = fopen( $file, 'ab' );
		if ( ! $fh ) {
			throw new RuntimeException( 'Cannot append to the backup file.' );
		}
		$table_count = count( $state['tables'] );
		try {
			while ( $state['ti'] < $table_count ) {
				if ( ! $has_time() ) {
					return false;
				}
				$table = $state['tables'][ $state['ti'] ];
				$qt    = Shipcove_DB::ident( $table );
				if ( 'schema' === $state['phase'] ) {
					$row    = Shipcove_DB::rows( 'SHOW CREATE TABLE ' . $qt );
					$create = isset( $row[0]['Create Table'] ) ? $row[0]['Create Table'] : null;
					if ( ! $create ) {
						throw new RuntimeException( 'Cannot read the structure of ' . $table . '.' );
					}
					$out  = self::out_name( $state, $table );
					$lead = 'CREATE TABLE ' . $qt;
					if ( $out !== $table ) {
						if ( 0 !== strpos( $create, $lead ) ) {
							throw new RuntimeException( 'Unexpected structure for ' . $table . '.' );
						}
						$create = 'CREATE TABLE ' . Shipcove_DB::ident( $out ) . substr( $create, strlen( $lead ) );
					}
					$qo = Shipcove_DB::ident( $out );
					self::write( $fh, $state, "\nDROP TABLE IF EXISTS {$qo};\n{$create};\n" );
					$state['phase']  = 'rows';
					$state['last']   = null;
					$state['offset'] = 0;
					$state['pk']     = self::single_pk( $table );
					unset( $state['order'] );
					continue;
				}
				$done = self::dump_rows( $fh, $state, $table, $has_time, $transform );
				if ( $done ) {
					++$state['ti'];
					$state['phase'] = 'schema';
				}
			}
			return true;
		} finally {
			fclose( $fh );
		}
	}

	/**
	 * Writes to the dump and records the new end in the state.
	 *
	 * @param resource $fh    The open dump file.
	 * @param array    $state Dump state.
	 * @param string   $data  What to write.
	 * @throws RuntimeException When the write fails.
	 */
	private static function write( $fh, array &$state, $data ) {
		$len = strlen( $data );
		if ( fwrite( $fh, $data ) !== $len ) {
			throw new RuntimeException( 'Writing the backup failed (disk full?).' );
		}
		fflush( $fh );
		$state['bytes'] += $len;
	}

	/**
	 * Columns that give a stable row order for LIMIT/OFFSET paging: the primary
	 * key columns, or every column when the table has no primary key.
	 *
	 * @param string $table The table.
	 */
	public static function order_columns( $table ) {
		$cols = array();
		foreach ( Shipcove_DB::rows( 'SHOW KEYS FROM ' . Shipcove_DB::ident( $table ) . " WHERE Key_name = 'PRIMARY'" ) as $k ) {
			$cols[ (int) $k['Seq_in_index'] ] = $k['Column_name'];
		}
		ksort( $cols );
		if ( ! $cols ) {
			foreach ( Shipcove_DB::rows( 'SHOW COLUMNS FROM ' . Shipcove_DB::ident( $table ) ) as $c ) {
				$cols[] = $c['Field'];
			}
		}
		return array_values( $cols );
	}

	/**
	 * Name of a single-column primary key, or null.
	 *
	 * @param string $table The table.
	 */
	public static function single_pk( $table ) {
		$keys = Shipcove_DB::rows( 'SHOW KEYS FROM ' . Shipcove_DB::ident( $table ) . " WHERE Key_name = 'PRIMARY'" );
		return 1 === count( $keys ) ? $keys[0]['Column_name'] : null;
	}

	/**
	 * Writes a table's rows as INSERT statements until time runs out.
	 *
	 * @param resource      $fh       The open dump file.
	 * @param array         $state    Dump state.
	 * @param string        $table    The table.
	 * @param callable      $has_time  Returns false when the slice is over.
	 * @param callable|null $transform See step().
	 * @return bool True when the table is done.
	 */
	private static function dump_rows( $fh, array &$state, $table, callable $has_time, $transform = null ) {
		$qt  = Shipcove_DB::ident( $table );
		$pk  = isset( $state['pk'] ) ? $state['pk'] : null;
		$dbh = Shipcove_DB::dbh();
		while ( true ) {
			if ( ! $has_time() ) {
				return false;
			}
			if ( $pk ) {
				$where = null === $state['last'] ? '' : ' WHERE ' . Shipcove_DB::ident( $pk ) . ' > ' . Shipcove_DB::quote( $state['last'] );
				$sql   = 'SELECT * FROM ' . $qt . $where . ' ORDER BY ' . Shipcove_DB::ident( $pk ) . ' LIMIT ' . self::ROW_BATCH;
			} else {
				if ( ! isset( $state['order'] ) ) {
					$state['order'] = self::order_columns( $table );
				}
				$order = implode( ', ', array_map( array( 'Shipcove_DB', 'ident' ), $state['order'] ) );
				$sql   = 'SELECT * FROM ' . $qt . ( $order ? ' ORDER BY ' . $order : '' ) . ' LIMIT ' . self::ROW_BATCH . ' OFFSET ' . (int) $state['offset'];
			}
			$res = Shipcove_DB::q( $sql );
			if ( ! ( $res instanceof mysqli_result ) ) {
				return true;
			}
			$fields = mysqli_fetch_fields( $res );
			$cols   = array();
			foreach ( $fields as $f ) {
				$cols[] = '`' . str_replace( '`', '``', $f->name ) . '`';
			}
			$names = array();
			foreach ( $fields as $f ) {
				$names[] = $f->name;
			}
			$head    = 'INSERT INTO ' . Shipcove_DB::ident( self::out_name( $state, $table ) ) . ' (' . implode( ', ', $cols ) . ') VALUES ';
			$values  = array();
			$size    = 0;
			$count   = 0;
			$last_pk = $state['last'];
			while ( $row = mysqli_fetch_row( $res ) ) { // phpcs:ignore Generic.CodeAnalysis.AssignmentInCondition.FoundInWhileCondition
				++$count;
				if ( $pk ) {
					foreach ( $fields as $k => $f ) {
						if ( $f->name === $pk ) {
							$last_pk = $row[ $k ];
						}
					}
				}
				if ( null !== $transform ) {
					$row = $transform( $table, $names, $row );
					if ( null === $row ) {
						continue;
					}
				}
				$vals = array();
				foreach ( $row as $k => $v ) {
					$vals[] = self::literal( $v, $fields[ $k ], $dbh );
				}
				$tuple    = '(' . implode( ',', $vals ) . ')';
				$values[] = $tuple;
				$size    += strlen( $tuple ) + 1;
				if ( $size >= self::INSERT_MAX ) {
					self::write( $fh, $state, $head . implode( ",\n", $values ) . ";\n" );
					$values = array();
					$size   = 0;
				}
			}
			mysqli_free_result( $res );
			if ( $values ) {
				self::write( $fh, $state, $head . implode( ",\n", $values ) . ";\n" );
			}
			$state['rows']   += $count;
			$state['last']    = $last_pk;
			$state['offset'] += $count;
			if ( $count < self::ROW_BATCH ) {
				return true;
			}
		}
	}

	/**
	 * A value as a SQL literal for its column type.
	 *
	 * @param string|null $v     The value.
	 * @param object      $field Column information from mysqli.
	 * @param mysqli      $dbh   The connection.
	 * @return string
	 */
	private static function literal( $v, $field, $dbh ) {
		if ( null === $v ) {
			return 'NULL';
		}
		$numeric = array( MYSQLI_TYPE_TINY, MYSQLI_TYPE_SHORT, MYSQLI_TYPE_LONG, MYSQLI_TYPE_LONGLONG, MYSQLI_TYPE_INT24, MYSQLI_TYPE_FLOAT, MYSQLI_TYPE_DOUBLE, MYSQLI_TYPE_DECIMAL, MYSQLI_TYPE_NEWDECIMAL, MYSQLI_TYPE_YEAR );
		if ( in_array( $field->type, $numeric, true ) && is_numeric( $v ) ) {
			return (string) $v;
		}
		if ( 63 === (int) $field->charsetnr && ( $field->flags & MYSQLI_BINARY_FLAG ) && '' !== $v
			&& in_array( $field->type, array( MYSQLI_TYPE_BLOB, MYSQLI_TYPE_TINY_BLOB, MYSQLI_TYPE_MEDIUM_BLOB, MYSQLI_TYPE_LONG_BLOB, MYSQLI_TYPE_STRING, MYSQLI_TYPE_VAR_STRING, MYSQLI_TYPE_BIT, MYSQLI_TYPE_GEOMETRY ), true ) ) {
			return '0x' . bin2hex( $v );
		}
		return "'" . mysqli_real_escape_string( $dbh, $v ) . "'";
	}
}
