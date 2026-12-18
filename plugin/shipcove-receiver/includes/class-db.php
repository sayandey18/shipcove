<?php
/**
 * Direct mysqli access. wpdb::query() rejects queries with bytes that are not
 * valid in the connection charset and keeps a copy of every query, which is
 * wrong for imports of binary data, so heavy work goes straight to mysqli.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Shipcove_DB {

	public static function prefix() {
		global $wpdb;
		return $wpdb->base_prefix;
	}

	/**
	 * The plugin's own tables (suffix after the table prefix), kept out of
	 * backups and swaps. The wpship_* tables are the ones the plugin used as
	 * WPShip Receiver: they are kept as they are, never replaced by a publish.
	 */
	const OWN_TABLES = array( 'shipcove_jobs', 'shipcove_log', 'shipcove_nonces', 'shipcove_hits', 'wpship_jobs', 'wpship_log', 'wpship_nonces', 'wpship_hits' );

	/** The plugin's own options, kept from production on every deployment (the wpship_* ones are from WPShip Receiver). */
	const OWN_OPTIONS = array( 'shipcove_keys', 'shipcove_data_dir', 'shipcove_db_version', 'shipcove_legacy_migration', 'wpship_keys', 'wpship_data_dir', 'wpship_db_version' );

	public static function table( $name ) {
		return self::prefix() . 'shipcove_' . $name;
	}

	/** @return mysqli */
	public static function dbh() {
		global $wpdb;
		$wpdb->check_connection( false );
		$dbh = $wpdb->dbh;
		if ( ! ( $dbh instanceof mysqli ) ) {
			throw new RuntimeException( 'Shipcove needs the mysqli database driver.' );
		}
		return $dbh;
	}

	/**
	 * Run a query and throw on error.
	 *
	 * @return mysqli_result|bool
	 */
	public static function q( $sql ) {
		$dbh = self::dbh();
		try {
			$res = mysqli_query( $dbh, $sql );
		} catch ( mysqli_sql_exception $e ) {
			throw new RuntimeException( 'Database error: ' . $e->getMessage() . ' [' . self::excerpt( $sql ) . ']' );
		}
		if ( false === $res ) {
			throw new RuntimeException( 'Database error: ' . mysqli_error( $dbh ) . ' [' . self::excerpt( $sql ) . ']' );
		}
		return $res;
	}

	public static function rows( $sql ) {
		$res  = self::q( $sql );
		$rows = array();
		if ( $res instanceof mysqli_result ) {
			while ( $row = mysqli_fetch_assoc( $res ) ) { // phpcs:ignore WordPress.CodeAnalysis.AssignmentInCondition
				$rows[] = $row;
			}
			mysqli_free_result( $res );
		}
		return $rows;
	}

	public static function value( $sql ) {
		$res = self::q( $sql );
		if ( ! ( $res instanceof mysqli_result ) ) {
			return null;
		}
		$row = mysqli_fetch_row( $res );
		mysqli_free_result( $res );
		return $row ? $row[0] : null;
	}

	public static function esc( $value ) {
		return mysqli_real_escape_string( self::dbh(), (string) $value );
	}

	public static function quote( $value ) {
		if ( null === $value ) {
			return 'NULL';
		}
		return "'" . self::esc( $value ) . "'";
	}

	public static function ident( $name ) {
		if ( ! is_string( $name ) || ! preg_match( '/^[A-Za-z0-9_$]{1,64}$/', $name ) ) {
			throw new InvalidArgumentException( 'Unsafe identifier: ' . substr( (string) $name, 0, 80 ) );
		}
		return '`' . $name . '`';
	}

	public static function like_prefix( $prefix ) {
		return addcslashes( $prefix, '_%\\' ) . '%';
	}

	/** Base tables in the current database whose name starts with $prefix. */
	public static function tables_with_prefix( $prefix ) {
		$rows   = self::rows( "SHOW FULL TABLES LIKE '" . self::esc( self::like_prefix( $prefix ) ) . "'" );
		$tables = array();
		foreach ( $rows as $row ) {
			$vals = array_values( $row );
			if ( isset( $vals[1] ) && 'BASE TABLE' !== $vals[1] ) {
				continue;
			}
			if ( 0 === strpos( $vals[0], $prefix ) ) {
				$tables[] = $vals[0];
			}
		}
		sort( $tables );
		return $tables;
	}

	public static function table_exists( $table ) {
		return in_array( $table, self::tables_with_prefix( $table ), true );
	}

	public static function session_for_import( $charset = 'utf8mb4' ) {
		$charset = in_array( $charset, array( 'utf8mb4', 'utf8' ), true ) ? $charset : 'utf8mb4';
		self::q( 'SET NAMES ' . $charset );
		self::q( "SET SESSION sql_mode = 'NO_AUTO_VALUE_ON_ZERO'" );
		self::q( 'SET SESSION FOREIGN_KEY_CHECKS = 0' );
		self::q( 'SET SESSION UNIQUE_CHECKS = 0' );
	}

	public static function max_allowed_packet() {
		$v = (int) self::value( 'SELECT @@max_allowed_packet' );
		return $v > 0 ? $v : 1048576;
	}

	public static function server_info() {
		$version = (string) self::value( 'SELECT VERSION()' );
		return array(
			'server'  => false !== stripos( $version, 'mariadb' ) ? 'MariaDB' : 'MySQL',
			'version' => preg_replace( '/-.*/', '', $version ),
		);
	}

	public static function excerpt( $sql, $len = 160 ) {
		$sql = preg_replace( '/\s+/', ' ', substr( (string) $sql, 0, $len * 2 ) );
		return strlen( $sql ) > $len ? substr( $sql, 0, $len ) . '…' : $sql;
	}

	/** Create/upgrade the plugin's own tables. */
	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$charset = $wpdb->get_charset_collate();
		$jobs    = self::table( 'jobs' );
		$log     = self::table( 'log' );
		$nonces  = self::table( 'nonces' );
		$hits    = self::table( 'hits' );

		dbDelta(
			"CREATE TABLE {$jobs} (
  id char(26) NOT NULL,
  kind varchar(16) NOT NULL DEFAULT 'deploy',
  status varchar(20) NOT NULL DEFAULT 'uploading',
  step varchar(32) NOT NULL DEFAULT '',
  progress float NOT NULL DEFAULT 0,
  message varchar(255) NOT NULL DEFAULT '',
  key_id varchar(40) NOT NULL DEFAULT '',
  total_size bigint(20) unsigned NOT NULL DEFAULT 0,
  sha256 char(64) NOT NULL DEFAULT '',
  chunk_size int(10) unsigned NOT NULL DEFAULT 0,
  total_chunks int(10) unsigned NOT NULL DEFAULT 0,
  source_url varchar(2048) NOT NULL DEFAULT '',
  target_url varchar(2048) NOT NULL DEFAULT '',
  rollback_of char(26) NOT NULL DEFAULT '',
  rolled_back_by char(26) NOT NULL DEFAULT '',
  manifest longtext NULL,
  state longtext NULL,
  error text NULL,
  created_at bigint(20) unsigned NOT NULL DEFAULT 0,
  updated_at bigint(20) unsigned NOT NULL DEFAULT 0,
  finished_at bigint(20) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (id),
  KEY status (status),
  KEY created_at (created_at)
) {$charset};"
		);
		dbDelta(
			"CREATE TABLE {$log} (
  id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
  job_id char(26) NOT NULL,
  ts bigint(20) unsigned NOT NULL DEFAULT 0,
  level varchar(10) NOT NULL DEFAULT 'info',
  message text NOT NULL,
  PRIMARY KEY  (id),
  KEY job_id (job_id,id)
) {$charset};"
		);
		dbDelta(
			"CREATE TABLE {$nonces} (
  nonce_hash char(64) NOT NULL,
  expires_at bigint(20) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (nonce_hash),
  KEY expires_at (expires_at)
) {$charset};"
		);
		dbDelta(
			"CREATE TABLE {$hits} (
  bucket char(64) NOT NULL,
  window_start bigint(20) unsigned NOT NULL DEFAULT 0,
  hits int(10) unsigned NOT NULL DEFAULT 0,
  blocked_until bigint(20) unsigned NOT NULL DEFAULT 0,
  PRIMARY KEY  (bucket)
) {$charset};"
		);
		update_option( 'shipcove_db_version', SHIPCOVE_RECEIVER_VERSION, false );
	}
}
