<?php
/**
 * Validates and rewrites one SQL statement of a package or backup dump.
 *
 * Only the subset in docs/PROTOCOL.md §5 is accepted. Table names are moved
 * from the source prefix to a temporary prefix. Executes through a callback so
 * the class has no WordPress dependency and can be unit-tested.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Exception messages are never printed: the runner stores them as plain text in the
// job log, which the API returns as JSON and wp-admin escapes when it shows them.
// phpcs:disable WordPress.Security.EscapeOutput.ExceptionNotEscaped

/**
 * Checks each statement of a package's SQL dump and runs it under a temporary
 * table prefix.
 */
class Shipcove_SQL_Importer {

	/**
	 * Table prefix in the dump.
	 *
	 * @var string
	 */
	private $src;

	/**
	 * Table prefix to import under.
	 *
	 * @var string
	 */
	private $dst;

	/**
	 * Table names, after the prefix, that are not imported.
	 *
	 * @var string[]
	 */
	private $skip_suffixes;

	/**
	 * Collations the server has: lowercase name => true, or null when unknown.
	 *
	 * @var array|null
	 */
	private $collations;

	/**
	 * Runs a statement.
	 *
	 * @var callable
	 */
	private $exec;

	/**
	 * Reports a warning.
	 *
	 * @var callable
	 */
	private $warn;

	/**
	 * Warnings already given, by key.
	 *
	 * @var array
	 */
	private $warned = array();

	/**
	 * Number of statements run.
	 *
	 * @var int
	 */
	public $executed = 0;

	/**
	 * Number of statements left out because they change nothing that matters.
	 *
	 * @var int
	 */
	public $ignored = 0;

	/**
	 * Number of statements for skipped tables.
	 *
	 * @var int
	 */
	public $skipped = 0;

	/**
	 * Trusted input is the plugin's own backup dump (SHOW CREATE TABLE output of
	 * production), used for rollback: production's own table definitions are
	 * restored as they were, without the package restrictions on table options.
	 *
	 * @var bool
	 */
	private $trusted = false;

	/**
	 * Sets up an import.
	 *
	 * @param array $opts src_prefix, dst_prefix, skip_suffixes (array), collations (array|null),
	 *                    execute (callable(string)), warn (callable(string)).
	 *
	 * @throws InvalidArgumentException For a table prefix that is not usable.
	 */
	public function __construct( array $opts ) {
		$this->src           = $opts['src_prefix'];
		$this->dst           = $opts['dst_prefix'];
		$this->skip_suffixes = isset( $opts['skip_suffixes'] ) ? $opts['skip_suffixes'] : array( 'shipcove_jobs', 'shipcove_log', 'shipcove_nonces', 'shipcove_hits' );
		$this->collations    = isset( $opts['collations'] ) && is_array( $opts['collations'] ) ? array_change_key_case( array_fill_keys( $opts['collations'], true ) ) : null;
		$this->exec          = $opts['execute'];
		$this->warn          = isset( $opts['warn'] ) ? $opts['warn'] : function () {};
		$this->trusted       = ! empty( $opts['trusted'] );
		if ( ! preg_match( '/^[A-Za-z0-9_]{1,20}$/', $this->src ) || ! preg_match( '/^[A-Za-z0-9_]{1,24}$/', $this->dst ) ) {
			throw new InvalidArgumentException( 'Bad table prefix.' );
		}
	}

	/**
	 * Stops the import with an error that quotes the statement.
	 *
	 * @param string $msg What is wrong.
	 * @param string $sql The statement, for the error message.
	 * @throws Shipcove_SQL_Exception Always.
	 */
	private function fail( $msg, $sql ) {
		throw new Shipcove_SQL_Exception( $msg . ' Statement: ' . self::excerpt( $sql ) );
	}

	/**
	 * Reports a warning, once per key.
	 *
	 * @param string $key Identifies the warning.
	 * @param string $msg The warning.
	 */
	private function warn_once( $key, $msg ) {
		if ( ! isset( $this->warned[ $key ] ) ) {
			$this->warned[ $key ] = true;
			call_user_func( $this->warn, $msg );
		}
	}

	/**
	 * The start of a statement on one line, with other characters replaced, for
	 * messages.
	 *
	 * @param string $sql The statement.
	 * @param int    $len The most characters to keep.
	 * @return string
	 */
	public static function excerpt( $sql, $len = 120 ) {
		$s = preg_replace( '/\s+/', ' ', substr( (string) $sql, 0, $len * 2 ) );
		$s = preg_replace( '/[^\x20-\x7e]/', '?', $s );
		return strlen( $s ) > $len ? substr( $s, 0, $len ) . '...' : $s;
	}

	/**
	 * Handle one statement (without ";"). Returns executed|ignored|skipped.
	 *
	 * @param string $raw The statement, as read from the dump.
	 *
	 * @throws Shipcove_SQL_Exception When the statement is not allowed.
	 */
	public function handle( $raw ) {
		$sql = Shipcove_SQL_Reader::strip_leading_comments( $raw );
		if ( '' === $sql ) {
			++$this->ignored;
			return 'ignored';
		}
		if ( 0 === strpos( $sql, '/*!' ) ) {
			if ( ! preg_match( '#^/\*!\d{0,6}\s*(.*?)\s*\*/\s*$#s', $sql, $m ) ) {
				$this->fail( 'Unsupported conditional comment.', $sql );
			}
			$inner = $m[1];
			if ( preg_match( '/^SET\s/i', $inner ) ) {
				$this->check_set( $inner, $sql );
			} elseif ( ! preg_match( '/^ALTER\s+TABLE\s+`?[A-Za-z0-9_$]+`?\s+(DISABLE|ENABLE)\s+KEYS$/i', $inner ) ) {
				$this->fail( 'Unsupported statement inside a conditional comment.', $sql );
			}
			++$this->ignored;
			return 'ignored';
		}

		if ( preg_match( '/^SET\s/i', $sql ) ) {
			$this->check_set( $sql, $sql );
			++$this->ignored;
			return 'ignored';
		}
		if ( preg_match( '/^(UNLOCK\s+TABLES|LOCK\s+TABLES\s+[^;]*|START\s+TRANSACTION|BEGIN|COMMIT)\s*$/i', $sql ) ) {
			if ( preg_match( '/^LOCK/i', $sql ) && ! preg_match( '/^LOCK\s+TABLES\s+(`?[A-Za-z0-9_$]+`?(\s+AS\s+`?\w+`?)?\s+(READ|WRITE)(\s+LOCAL)?\s*,?\s*)+$/i', $sql ) ) {
				$this->fail( 'Unsupported LOCK statement.', $sql );
			}
			++$this->ignored;
			return 'ignored';
		}
		if ( preg_match( '/^ALTER\s+TABLE\s+`?[A-Za-z0-9_$]+`?\s+(DISABLE|ENABLE)\s+KEYS\s*$/i', $sql ) ) {
			++$this->ignored;
			return 'ignored';
		}
		if ( preg_match( '/^DROP\s+TABLE\s/i', $sql ) ) {
			return $this->drop( $sql );
		}
		if ( preg_match( '/^CREATE\s+TABLE\s/i', $sql ) ) {
			return $this->create( $sql );
		}
		if ( preg_match( '/^(INSERT|REPLACE)\s/i', $sql ) ) {
			return $this->insert( $sql );
		}
		$this->fail( 'Statement type is not allowed in a Shipcove package.', $sql );
	}

	/**
	 * Allows only SET statements that change this session harmlessly.
	 *
	 * @param string $set What follows SET.
	 * @param string $sql The statement, for the error message.
	 */
	private function check_set( $set, $sql ) {
		if ( preg_match( '/\b(GLOBAL|PERSIST|PERSIST_ONLY|PASSWORD|ROLE|TRANSACTION)\b|@@GLOBAL|sql_log_bin|\bsql_safe_updates\b/i', $set ) ) {
			$this->fail( 'This SET statement is not allowed.', $sql );
		}
		if ( preg_match( '/[;]|\bSELECT\b/i', $set ) ) {
			$this->fail( 'This SET statement is not allowed.', $sql );
		}
	}

	/**
	 * Read an identifier at $pos (backticked or bare). Returns [name, endPos] or null.
	 *
	 * @param string $sql The statement.
	 * @param int    $pos Where the identifier starts.
	 */
	public static function read_ident( $sql, $pos ) {
		$len = strlen( $sql );
		if ( $pos < $len && '`' === $sql[ $pos ] ) {
			$name = '';
			$i    = $pos + 1;
			while ( $i < $len ) {
				$c = $sql[ $i ];
				if ( '`' === $c ) {
					if ( $i + 1 < $len && '`' === $sql[ $i + 1 ] ) {
						$name .= '`';
						$i    += 2;
						continue;
					}
					return array( $name, $i + 1 );
				}
				$name .= $c;
				++$i;
			}
			return null;
		}
		if ( preg_match( '/\G[A-Za-z0-9_$]+/', $sql, $m, 0, $pos ) ) {
			return array( $m[0], $pos + strlen( $m[0] ) );
		}
		return null;
	}

	/**
	 * The position after any whitespace at $pos.
	 *
	 * @param string $sql The statement.
	 * @param int    $pos The position.
	 * @return int
	 */
	private static function skip_ws( $sql, $pos ) {
		return $pos + strspn( $sql, " \t\r\n", $pos );
	}

	/**
	 * Map a source table name to the destination. Returns null when the table must
	 * be skipped.
	 *
	 * @param string $name The table name in the dump.
	 * @param string $sql  The statement, for the error message.
	 */
	private function map_table( $name, $sql ) {
		if ( ! preg_match( '/^[A-Za-z0-9_$]{1,64}$/', $name ) ) {
			$this->fail( 'Table names may only contain letters, digits, "_" and "$".', $sql );
		}
		if ( 0 !== strpos( $name, $this->src ) || strlen( $name ) === strlen( $this->src ) ) {
			$this->fail( 'Table "' . $name . '" does not start with the package table prefix "' . $this->src . '".', $sql );
		}
		$suffix = substr( $name, strlen( $this->src ) );
		foreach ( $this->skip_suffixes as $skip ) {
			if ( $suffix === $skip ) {
				return null;
			}
		}
		$new = $this->dst . $suffix;
		if ( strlen( $new ) > 64 ) {
			$this->fail( 'Table name "' . $name . '" becomes longer than 64 characters with the production prefix.', $sql );
		}
		return $new;
	}

	/**
	 * Handles DROP TABLE for tables under the source prefix.
	 *
	 * @param string $sql The statement.
	 * @return string executed, ignored or skipped.
	 */
	private function drop( $sql ) {
		if ( ! preg_match( '/^DROP\s+TABLE\s+(IF\s+EXISTS\s+)?(.+)$/is', $sql, $m ) ) {
			$this->fail( 'Bad DROP TABLE.', $sql );
		}
		$list = trim( $m[2] );
		$pos  = 0;
		$out  = array();
		while ( true ) {
			$id = self::read_ident( $list, $pos );
			if ( ! $id ) {
				$this->fail( 'Bad table name in DROP TABLE.', $sql );
			}
			$new = $this->map_table( $id[0], $sql );
			if ( null !== $new ) {
				$out[] = '`' . $new . '`';
			}
			$pos = self::skip_ws( $list, $id[1] );
			if ( $pos >= strlen( $list ) ) {
				break;
			}
			if ( ',' !== $list[ $pos ] ) {
				$this->fail( 'Bad DROP TABLE list.', $sql );
			}
			$pos = self::skip_ws( $list, $pos + 1 );
		}
		if ( ! $out ) {
			++$this->skipped;
			return 'skipped';
		}
		call_user_func( $this->exec, 'DROP TABLE IF EXISTS ' . implode( ', ', $out ) );
		++$this->executed;
		return 'executed';
	}

	/**
	 * Index of the parenthesis that closes the one at $open, honouring quotes.
	 *
	 * @param string $sql  The text.
	 * @param int    $open Position of the opening parenthesis.
	 */
	public static function matching_paren( $sql, $open ) {
		$len   = strlen( $sql );
		$depth = 0;
		for ( $i = $open; $i < $len; $i++ ) {
			$c = $sql[ $i ];
			if ( "'" === $c || '"' === $c || '`' === $c ) {
				$q = $c;
				++$i;
				while ( $i < $len ) {
					$i += strcspn( $sql, '`' === $q ? '`' : $q . '\\', $i );
					if ( $i >= $len ) {
						return -1;
					}
					if ( '\\' === $sql[ $i ] ) {
						$i += 2;
						continue;
					}
					break;
				}
				continue;
			}
			if ( '(' === $c ) {
				++$depth;
			} elseif ( ')' === $c ) {
				--$depth;
				if ( 0 === $depth ) {
					return $i;
				}
			}
		}
		return -1;
	}

	/**
	 * Split on commas at parenthesis depth 0, outside quotes.
	 *
	 * @param string $s The text.
	 */
	public static function split_top_level( $s ) {
		$parts = array();
		$len   = strlen( $s );
		$depth = 0;
		$start = 0;
		for ( $i = 0; $i < $len; $i++ ) {
			$c = $s[ $i ];
			if ( "'" === $c || '"' === $c || '`' === $c ) {
				$q = $c;
				++$i;
				while ( $i < $len ) {
					$i += strcspn( $s, '`' === $q ? '`' : $q . '\\', $i );
					if ( $i < $len && '\\' === $s[ $i ] ) {
						$i += 2;
						continue;
					}
					break;
				}
				continue;
			}
			if ( '(' === $c ) {
				++$depth;
			} elseif ( ')' === $c ) {
				--$depth;
			} elseif ( ',' === $c && 0 === $depth ) {
				$parts[] = substr( $s, $start, $i - $start );
				$start   = $i + 1;
			}
		}
		$parts[] = substr( $s, $start );
		return $parts;
	}

	/**
	 * Replaces collations the server does not have with one it has.
	 *
	 * @param string $text The table definition.
	 * @return string
	 */
	private function map_collations( $text ) {
		if ( null === $this->collations ) {
			return $text;
		}
		$self = $this;
		return preg_replace_callback(
			'/\b(COLLATE)(\s*=\s*|\s+)([A-Za-z0-9_]+)/i',
			function ( $m ) use ( $self ) {
				return $m[1] . $m[2] . $self->collation_for( $m[3] );
			},
			$text
		);
	}

	/**
	 * The collation to use for one from the dump: the same one, or the server's
	 * closest one for that character set.
	 *
	 * @param string $name The collation in the dump.
	 * @return string
	 * @throws Shipcove_SQL_Exception When the server has no collation for that character set.
	 */
	public function collation_for( $name ) {
		$lower = strtolower( $name );
		if ( null === $this->collations || isset( $this->collations[ $lower ] ) ) {
			return $name;
		}
		$charset = substr( $lower, 0, (int) strpos( $lower, '_' ) );
		$map     = 'utf8mb4' === $charset ? 'utf8mb4_unicode_ci' : ( in_array( $charset, array( 'utf8', 'utf8mb3' ), true ) ? 'utf8_unicode_ci' : null );
		if ( null === $map || ! isset( $this->collations[ $map ] ) ) {
			throw new Shipcove_SQL_Exception( 'The database server does not support the collation ' . $name . '.' );
		}
		$this->warn_once( 'coll-' . $lower, 'Collation ' . $name . ' is not available on this server; using ' . $map . '.' );
		return $map;
	}

	/**
	 * Handles CREATE TABLE: checks the definition and creates the table under the
	 * destination prefix.
	 *
	 * @param string $sql The statement.
	 * @return string executed, ignored or skipped.
	 */
	private function create( $sql ) {
		if ( ! preg_match( '/^CREATE\s+TABLE\s+(IF\s+NOT\s+EXISTS\s+)?/i', $sql, $m ) ) {
			$this->fail( 'Bad CREATE TABLE.', $sql );
		}
		$pos = strlen( $m[0] );
		$id  = self::read_ident( $sql, $pos );
		if ( ! $id ) {
			$this->fail( 'Bad table name in CREATE TABLE.', $sql );
		}
		$new  = $this->map_table( $id[0], $sql );
		$open = self::skip_ws( $sql, $id[1] );
		if ( $open >= strlen( $sql ) || '(' !== $sql[ $open ] ) {
			$this->fail( 'CREATE TABLE must have a column list (LIKE and AS SELECT are not allowed).', $sql );
		}
		$close = self::matching_paren( $sql, $open );
		if ( $close < 0 ) {
			$this->fail( 'Unbalanced parentheses in CREATE TABLE.', $sql );
		}
		if ( null === $new ) {
			++$this->skipped;
			return 'skipped';
		}
		if ( $this->trusted ) {
			$body    = substr( $sql, $open + 1, $close - $open - 1 );
			$options = substr( $sql, $close + 1 );
		} else {
			$body    = $this->strip_comments( substr( $sql, $open + 1, $close - $open - 1 ), $sql );
			$options = $this->strip_comments( substr( $sql, $close + 1 ), $sql );
			$this->check_expressions( $body, $sql );
		}

		if ( $this->trusted ) {
			if ( preg_match( '/\b(SELECT|UNION)\b/i', $options ) ) {
				$this->fail( 'Table options are not allowed.', $sql );
			}
		} elseif ( preg_match( '/\b(SELECT|UNION|DATA\s+DIRECTORY|INDEX\s+DIRECTORY|CONNECTION|TABLESPACE|PARTITION|ENCRYPTION)\b/i', $options ) ) {
			$this->fail( 'Table options are not allowed.', $sql );
		}
		if ( ! $this->trusted && preg_match( '/\bENGINE\s*=?\s*`?([A-Za-z]+)`?/i', $options, $em ) && ! in_array( strtolower( $em[1] ), array( 'innodb', 'myisam', 'aria' ), true ) ) {
			$this->fail( 'Storage engine ' . $em[1] . ' is not allowed (use InnoDB, MyISAM or Aria).', $sql );
		}
		$defs = self::split_top_level( $body );
		$keep = array();
		foreach ( $defs as $def ) {
			$t = ltrim( $def );
			if ( preg_match( '/^(CONSTRAINT\s+(`[^`]*`|\w+)?\s*)?FOREIGN\s+KEY\b/i', $t ) ) {
				$this->warn_once( 'fk-' . $new, 'Removed a FOREIGN KEY constraint from table ' . $id[0] . '.' );
				continue;
			}
			if ( preg_match( '/\bREFERENCES\b/i', preg_replace( "/'(?:[^'\\\\]|\\\\.|'')*'/s", "''", $t ) ) ) {
				$this->fail( 'Column-level REFERENCES clauses are not allowed.', $sql );
			}
			$keep[] = $def;
		}
		if ( ! $keep ) {
			$this->fail( 'CREATE TABLE without columns.', $sql );
		}
		$out = 'CREATE TABLE `' . $new . '` (' . $this->map_collations( implode( ',', $keep ) ) . ')' . $this->map_collations( $options );
		call_user_func( $this->exec, $out );
		++$this->executed;
		return 'executed';
	}

	/**
	 * Remove comments that sit outside quoted text in a CREATE TABLE.
	 * MySQL/MariaDB execute the content of version comments, so those are not
	 * allowed, apart from a few harmless table options dumps contain.
	 *
	 * @param string $text The table definition.
	 * @param string $sql  The statement, for the error message.
	 */
	private function strip_comments( $text, $sql ) {
		$out = '';
		$len = strlen( $text );
		$i   = 0;
		while ( $i < $len ) {
			$c = $text[ $i ];
			if ( "'" === $c || '"' === $c || '`' === $c ) {
				$j = $i + 1;
				while ( $j < $len ) {
					$j += strcspn( $text, '`' === $c ? '`' : $c . '\\', $j );
					if ( $j < $len && '\\' === $text[ $j ] && '`' !== $c ) {
						$j += 2;
						continue;
					}
					break;
				}
				if ( $j >= $len ) {
					$this->fail( 'Unterminated quoted text in CREATE TABLE.', $sql );
				}
				$out .= substr( $text, $i, $j - $i + 1 );
				$i    = $j + 1;
				continue;
			}
			if ( '/' === $c && $i + 1 < $len && '*' === $text[ $i + 1 ] ) {
				$end = strpos( $text, '*/', $i + 2 );
				if ( false === $end ) {
					$this->fail( 'Unterminated comment in CREATE TABLE.', $sql );
				}
				$comment = substr( $text, $i, $end + 2 - $i );
				if ( preg_match( '#^/\*(M?!)\d*\s*(.*?)\s*\*/$#s', $comment, $cm ) ) {
					if ( ! preg_match( "/^(DEFAULT\s+ENCRYPTION\s*=\s*'N'|INVISIBLE|STATS_PERSISTENT\s*=\s*[01])$/i", $cm[2] ) ) {
						$this->fail( 'Version comments ("/*!" or "/*M!") are not allowed inside CREATE TABLE.', $sql );
					}
				}
				$out .= ' ';
				$i    = $end + 2;
				continue;
			}
			if ( ( '#' === $c ) || ( '-' === $c && $i + 2 < $len && '-' === $text[ $i + 1 ] && ord( $text[ $i + 2 ] ) <= 32 ) ) {
				$end  = strpos( $text, "\n", $i );
				$out .= ' ';
				$i    = false === $end ? $len : $end + 1;
				continue;
			}
			$out .= $c;
			++$i;
		}
		return $out;
	}

	/**
	 * Column definitions may only use constant defaults. Generated columns,
	 * CHECK constraints and expression defaults could call functions.
	 *
	 * @param string $body The column and key definitions.
	 * @param string $sql  The statement, for the error message.
	 */
	private function check_expressions( $body, $sql ) {
		$allowed = array( 'current_timestamp', 'now', 'localtimestamp', 'localtime', 'curdate', 'curtime', 'current_date', 'current_time', 'utc_timestamp' );
		foreach ( self::split_top_level( $body ) as $def ) {
			// Blank out quoted text so keywords inside strings or names do not count.
			$bare = preg_replace( "/'(?:[^'\\\\]|\\\\.|'')*'|\"(?:[^\"\\\\]|\\\\.|\"\")*\"|`[^`]*`/s", "''", $def );
			$bare = ltrim( $bare );
			if ( preg_match( '/^(PRIMARY|KEY|INDEX|UNIQUE|FULLTEXT|SPATIAL|CONSTRAINT)\b/i', $bare ) ) {
				if ( preg_match( '/\bCHECK\s*\(/i', $bare ) ) {
					$this->fail( 'CHECK constraints are not allowed.', $sql );
				}
				continue;
			}
			if ( preg_match( '/\b(GENERATED\s+ALWAYS|AS\s*\(|CHECK\s*\(|PERSISTENT|VIRTUAL|STORED)\b/i', $bare ) ) {
				$this->fail( 'Generated columns and CHECK constraints are not allowed.', $sql );
			}
			// Skip the column name and its type with arguments, e.g. "'' varchar(255)" or "'' enum('','')".
			$attrs = preg_replace( '/^(\'\'|[A-Za-z0-9_$]+)\s+[A-Za-z]+(\s+[A-Za-z]+)?\s*(\([^()]*\))?/', '', $bare );
			if ( preg_match_all( '/\b([A-Za-z_][A-Za-z0-9_]*)\s*\(/', $attrs, $mm ) ) {
				foreach ( $mm[1] as $fn ) {
					if ( ! in_array( strtolower( $fn ), $allowed, true ) ) {
						$this->fail( 'Function calls are not allowed in column definitions (' . $fn . ').', $sql );
					}
				}
			}
			if ( preg_match( '/\bDEFAULT\s*\(/i', $attrs ) ) {
				$this->fail( 'Expression defaults are not allowed.', $sql );
			}
		}
	}

	/**
	 * Handles INSERT and REPLACE: checks that the values are constants and inserts
	 * under the destination prefix.
	 *
	 * @param string $sql The statement.
	 * @return string executed, ignored or skipped.
	 */
	private function insert( $sql ) {
		if ( ! preg_match( '/^(INSERT(\s+IGNORE)?|REPLACE)\s+INTO\s+/i', $sql, $m ) ) {
			$this->fail( 'Bad INSERT.', $sql );
		}
		$verb = strtoupper( preg_replace( '/\s+/', ' ', $m[1] ) );
		$pos  = strlen( $m[0] );
		$id   = self::read_ident( $sql, $pos );
		if ( ! $id ) {
			$this->fail( 'Bad table name in INSERT.', $sql );
		}
		$new = $this->map_table( $id[0], $sql );
		$pos = self::skip_ws( $sql, $id[1] );
		$len = strlen( $sql );

		if ( $pos < $len && '(' === $sql[ $pos ] ) {
			++$pos;
			while ( true ) {
				$pos = self::skip_ws( $sql, $pos );
				$col = self::read_ident( $sql, $pos );
				if ( ! $col ) {
					$this->fail( 'Bad column list in INSERT.', $sql );
				}
				$pos = self::skip_ws( $sql, $col[1] );
				if ( $pos < $len && ',' === $sql[ $pos ] ) {
					++$pos;
					continue;
				}
				if ( $pos < $len && ')' === $sql[ $pos ] ) {
					++$pos;
					break;
				}
				$this->fail( 'Bad column list in INSERT.', $sql );
			}
			$pos = self::skip_ws( $sql, $pos );
		}
		if ( ! preg_match( '/\GVALUES?\b/i', $sql, $vm, 0, $pos ) ) {
			$this->fail( 'INSERT must use VALUES with literal values.', $sql );
		}
		$values_at = $pos;
		$pos      += strlen( $vm[0] );
		while ( true ) {
			$pos = self::skip_ws( $sql, $pos );
			if ( $pos >= $len || '(' !== $sql[ $pos ] ) {
				$this->fail( 'Expected "(" in VALUES.', $sql );
			}
			++$pos;
			while ( true ) {
				$pos = self::skip_ws( $sql, $pos );
				$end = self::literal_end( $sql, $pos );
				if ( $end < 0 ) {
					$this->fail( 'Only literal values are allowed in INSERT (no expressions or functions).', $sql );
				}
				$pos = self::skip_ws( $sql, $end );
				if ( $pos < $len && ',' === $sql[ $pos ] ) {
					++$pos;
					continue;
				}
				if ( $pos < $len && ')' === $sql[ $pos ] ) {
					++$pos;
					break;
				}
				$this->fail( 'Bad value list in INSERT.', $sql );
			}
			$pos = self::skip_ws( $sql, $pos );
			if ( $pos < $len && ',' === $sql[ $pos ] ) {
				++$pos;
				continue;
			}
			break;
		}
		if ( '' !== trim( Shipcove_SQL_Reader::strip_leading_comments( substr( $sql, $pos ) ) ) ) {
			$this->fail( 'Unexpected text after INSERT values (ON DUPLICATE KEY and SELECT are not allowed).', $sql );
		}
		if ( null === $new ) {
			++$this->skipped;
			return 'skipped';
		}
		$cols = substr( $sql, $id[1], $values_at - $id[1] );
		call_user_func( $this->exec, $verb . ' INTO `' . $new . '`' . $cols . substr( $sql, $values_at, $pos - $values_at ) );
		++$this->executed;
		return 'executed';
	}

	/**
	 * End position of the literal at $pos, or -1 if it is not an allowed literal.
	 *
	 * @param string $sql The statement.
	 * @param int    $pos Where the literal starts.
	 */
	public static function literal_end( $sql, $pos ) {
		$len = strlen( $sql );
		if ( $pos >= $len ) {
			return -1;
		}
		// Charset introducer (_binary, _utf8mb4 …) or national string prefix N.
		if ( preg_match( '/\G(_[A-Za-z0-9]+\s*|[Nn](?=\'))/', $sql, $m, 0, $pos ) ) {
			$pos += strlen( $m[0] );
			if ( $pos >= $len || ( "'" !== $sql[ $pos ] && '"' !== $sql[ $pos ] && ! preg_match( '/\G(0x|[xXbB]\')/', $sql, $mm, 0, $pos ) ) ) {
				return -1;
			}
		}
		$c = $sql[ $pos ];
		if ( "'" === $c || '"' === $c ) {
			$i = $pos + 1;
			while ( $i < $len ) {
				$i += strcspn( $sql, $c . '\\', $i );
				if ( $i >= $len ) {
					return -1;
				}
				if ( '\\' === $sql[ $i ] ) {
					$i += 2;
					continue;
				}
				if ( $i + 1 < $len && $sql[ $i + 1 ] === $c ) { // Doubled quote.
					$i += 2;
					continue;
				}
				return $i + 1;
			}
			return -1;
		}
		if ( preg_match( '/\G(?:0x[0-9A-Fa-f]+|0b[01]+|[xX]\'[0-9A-Fa-f]*\'|[bB]\'[01]*\'|[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?|NULL\b|TRUE\b|FALSE\b)/i', $sql, $m, 0, $pos ) ) {
			return $pos + strlen( $m[0] );
		}
		return -1;
	}
}
