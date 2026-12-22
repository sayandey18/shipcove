<?php
/**
 * Job (deployment / rollback) records and their logs.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// Jobs and their logs live in the plugin's own tables (see Shipcove_DB::install()),
// which WordPress has no API for. They are read fresh on every request on purpose:
// a cached job could hand two requests the same step of a deployment.
// Exception messages are never printed: they end up as plain text in the job log.
// phpcs:disable WordPress.DB.DirectDatabaseQuery, WordPress.Security.EscapeOutput.ExceptionNotEscaped

/**
 * Reads and writes job records and their log lines.
 */
class Shipcove_Jobs {

	const OPEN_STATUSES = array( 'uploading', 'uploaded', 'ready', 'applying', 'exporting' );
	const STALE_SECONDS = 3600;

	/**
	 * The jobs table.
	 *
	 * @return string
	 */
	private static function t() {
		return Shipcove_DB::table( 'jobs' );
	}

	/**
	 * A job row with its JSON columns decoded.
	 *
	 * @param array|null $row A row from the jobs table.
	 * @return array|null
	 */
	private static function decode( $row ) {
		if ( ! $row ) {
			return null;
		}
		$row['manifest'] = $row['manifest'] ? json_decode( $row['manifest'], true ) : null;
		$row['state']    = $row['state'] ? json_decode( $row['state'], true ) : array();
		if ( ! is_array( $row['state'] ) ) {
			$row['state'] = array();
		}
		foreach ( array( 'total_size', 'chunk_size', 'total_chunks', 'created_at', 'updated_at', 'finished_at' ) as $int ) {
			$row[ $int ] = (int) $row[ $int ];
		}
		$row['progress'] = (float) $row['progress'];
		return $row;
	}

	/**
	 * Adds a job.
	 *
	 * @param array $fields Columns to set, over the defaults.
	 * @return array The new job.
	 * @throws RuntimeException When the job cannot be saved.
	 */
	public static function create( array $fields ) {
		global $wpdb;
		$now  = time();
		$data = array_merge(
			array(
				'id'         => Shipcove_Util::new_id(),
				'kind'       => 'deploy',
				'status'     => 'uploading',
				'step'       => '',
				'created_at' => $now,
				'updated_at' => $now,
			),
			$fields
		);
		foreach ( array( 'manifest', 'state' ) as $json ) {
			if ( isset( $data[ $json ] ) && ! is_string( $data[ $json ] ) ) {
				$data[ $json ] = wp_json_encode( $data[ $json ], JSON_UNESCAPED_SLASHES );
			}
		}
		if ( false === $wpdb->insert( self::t(), $data ) ) {
			throw new RuntimeException( 'Could not create job: ' . $wpdb->last_error );
		}
		return self::get( $data['id'] );
	}

	/**
	 * A job by id.
	 *
	 * @param string $id The job id.
	 * @return array|null Null when there is no such job.
	 */
	public static function get( $id ) {
		global $wpdb;
		if ( ! Shipcove_Util::is_id( $id ) ) {
			return null;
		}
		return self::decode( $wpdb->get_row( $wpdb->prepare( 'SELECT * FROM ' . esc_sql( self::t() ) . ' WHERE id = %s', $id ), ARRAY_A ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	}

	/**
	 * Changes columns of a job. Arrays for state and manifest are stored as JSON.
	 *
	 * @param string $id     The job id.
	 * @param array  $fields Columns to set.
	 *
	 * @throws RuntimeException When the job cannot be saved.
	 */
	public static function update( $id, array $fields ) {
		global $wpdb;
		if ( isset( $fields['state'] ) && ! is_string( $fields['state'] ) ) {
			$fields['state'] = wp_json_encode( $fields['state'], JSON_UNESCAPED_SLASHES );
		}
		if ( isset( $fields['manifest'] ) && ! is_string( $fields['manifest'] ) ) {
			$fields['manifest'] = wp_json_encode( $fields['manifest'], JSON_UNESCAPED_SLASHES );
		}
		if ( isset( $fields['message'] ) ) {
			$fields['message'] = substr( (string) $fields['message'], 0, 250 );
		}
		$fields['updated_at'] = time();
		if ( false === $wpdb->update( self::t(), $fields, array( 'id' => $id ) ) ) {
			throw new RuntimeException( 'Could not update job: ' . $wpdb->last_error );
		}
	}

	/**
	 * Adds a line to a job's log.
	 *
	 * @param string $id      The job id.
	 * @param string $level   info, warning or error.
	 * @param string $message The text.
	 */
	public static function log( $id, $level, $message ) {
		global $wpdb;
		$wpdb->insert(
			Shipcove_DB::table( 'log' ),
			array(
				'job_id'  => $id,
				'ts'      => time(),
				'level'   => $level,
				'message' => substr( (string) $message, 0, 4000 ),
			)
		);
	}

	/**
	 * A job's log lines, oldest first.
	 *
	 * @param string $id    The job id.
	 * @param int    $after Only lines after this log id.
	 * @param int    $limit The most lines to return.
	 * @return array[]
	 */
	public static function logs( $id, $after = 0, $limit = 200 ) {
		global $wpdb;
		$rows = $wpdb->get_results(
			$wpdb->prepare(
				'SELECT id, ts, level, message FROM ' . esc_sql( Shipcove_DB::table( 'log' ) ) . ' WHERE job_id = %s AND id > %d ORDER BY id ASC LIMIT %d', // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
				$id,
				max( 0, (int) $after ),
				max( 1, min( 1000, (int) $limit ) )
			),
			ARRAY_A
		);
		$out  = array();
		foreach ( (array) $rows as $r ) {
			$out[] = array(
				'id'      => (int) $r['id'],
				'time'    => Shipcove_Util::iso( $r['ts'] ),
				'level'   => $r['level'],
				'message' => $r['message'],
			);
		}
		return $out;
	}

	/**
	 * The id of a job's newest log line, or 0.
	 *
	 * @param string $id The job id.
	 * @return int
	 */
	public static function last_log_id( $id ) {
		global $wpdb;
		return (int) $wpdb->get_var( $wpdb->prepare( 'SELECT MAX(id) FROM ' . esc_sql( Shipcove_DB::table( 'log' ) ) . ' WHERE job_id = %s', $id ) ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
	}

	/**
	 * One page of jobs, newest first.
	 *
	 * @param int      $page          The page number, from 1.
	 * @param int      $per_page      Jobs per page, up to 100.
	 * @param string[] $without_kinds Kinds of job to leave out.
	 * @return array[]
	 */
	public static function page( $page, $per_page, array $without_kinds = array() ) {
		global $wpdb;
		$per_page = max( 1, min( 100, (int) $per_page ) );
		$page     = max( 1, (int) $page );
		$where    = '';
		foreach ( $without_kinds as $kind ) {
			$where .= ( '' === $where ? ' WHERE ' : ' AND ' ) . $wpdb->prepare( 'kind <> %s', $kind );
		}
		$rows     = $wpdb->get_results(
			$wpdb->prepare( 'SELECT * FROM ' . esc_sql( self::t() ) . $where . ' ORDER BY created_at DESC, id DESC LIMIT %d OFFSET %d', $per_page, ( $page - 1 ) * $per_page ), // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- $where is built from prepare() pieces above.
			ARRAY_A
		);
		$total    = (int) $wpdb->get_var( 'SELECT COUNT(*) FROM ' . esc_sql( self::t() ) . $where ); // phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared, PluginCheck.Security.DirectDB.UnescapedDBParameter -- $where is built from prepare() pieces above.
		return array( array_map( array( __CLASS__, 'decode' ), (array) $rows ), $total );
	}

	/**
	 * All jobs with one of the given statuses, newest first.
	 *
	 * @param string[] $statuses The statuses.
	 * @return array[]
	 */
	public static function all_with_status( array $statuses ) {
		global $wpdb;
		$in   = implode( ',', array_fill( 0, count( $statuses ), '%s' ) );
		$rows = $wpdb->get_results( $wpdb->prepare( 'SELECT * FROM ' . esc_sql( self::t() ) . " WHERE status IN ($in) ORDER BY created_at DESC, id DESC", $statuses ), ARRAY_A ); // phpcs:ignore WordPress.DB.PreparedSQL, WordPress.DB.PreparedSQLPlaceholders.UnfinishedPrepare -- One %s per status, built above.
		return array_map( array( __CLASS__, 'decode' ), (array) $rows );
	}

	/**
	 * The one open job, if any. Idle uploads are cancelled so a crashed client
	 * cannot block the site forever. Applying jobs are never auto-cancelled.
	 */
	public static function active() {
		$open = self::all_with_status( self::OPEN_STATUSES );
		$act  = null;
		foreach ( $open as $job ) {
			if ( 'applying' !== $job['status'] && time() - $job['updated_at'] > self::STALE_SECONDS ) {
				self::cancel( $job, 'Cancelled automatically after 60 minutes without activity.' );
				continue;
			}
			if ( null === $act ) {
				$act = $job;
			}
		}
		return $act;
	}

	/**
	 * Marks a job as cancelled.
	 *
	 * @param array  $job The job.
	 * @param string $why The reason, shown with the job.
	 */
	public static function cancel( array $job, $why = 'Cancelled.' ) {
		self::update(
			$job['id'],
			array(
				'status'      => 'cancelled',
				'message'     => $why,
				'finished_at' => time(),
			)
		);
		self::log( $job['id'], 'info', $why );
		try {
			Shipcove_Storage::rrmdir( Shipcove_Storage::job_dir( $job['id'], false ) );
		} catch ( Throwable $e ) {
			unset( $e );
		}
	}

	/**
	 * What a job replaces on the live site: "full", "files" (the database is
	 * left as it is) or "database" (the wp-content folders are). Jobs made
	 * before plugin 1.3.0 have no scope and were full.
	 *
	 * @param array $job The job.
	 * @return string
	 */
	public static function scope( array $job ) {
		$scope = isset( $job['state']['scope'] ) ? $job['state']['scope'] : 'full';
		return in_array( $scope, array( 'full', 'files', 'database' ), true ) ? $scope : 'full';
	}

	/**
	 * What restoring a backup puts back: no database dump means files only,
	 * no folders means the database only. Backups made before plugin 1.3.0
	 * always have a database dump.
	 *
	 * @param array $backup The job's backup record.
	 * @return string
	 */
	public static function backup_scope( array $backup ) {
		if ( isset( $backup['database'] ) && false === $backup['database'] ) {
			return 'files';
		}
		$dirs = ( isset( $backup['dirs'] ) ? (array) $backup['dirs'] : array() );
		$made = ( isset( $backup['createdDirs'] ) ? (array) $backup['createdDirs'] : array() );
		return ( ! $dirs && ! $made && empty( $backup['index'] ) ) ? 'database' : 'full';
	}

	/**
	 * A job as the REST API returns it.
	 *
	 * @param array $job        The job.
	 * @param bool  $with_logs  Whether to include log lines.
	 * @param int   $logs_after Only log lines after this log id.
	 * @param int   $log_limit  The most log lines to include.
	 * @return array
	 */
	public static function to_api( array $job, $with_logs = false, $logs_after = 0, $log_limit = 200 ) {
		$state    = $job['state'];
		$received = isset( $state['received'] ) ? (int) $state['received'] : 0;
		$missing  = array();
		if ( 'uploading' === $job['status'] && $job['total_chunks'] > 0 ) {
			$dir = Shipcove_Storage::job_dir( $job['id'], false ) . '/chunks';
			for ( $i = 0; $i < $job['total_chunks']; $i++ ) {
				if ( ! file_exists( $dir . '/' . $i . '.ok' ) ) {
					$missing[] = $i;
				}
			}
			$received = $job['total_chunks'] - count( $missing );
		} elseif ( $job['total_chunks'] > 0 && 'cancelled' !== $job['status'] ) {
			$received = $job['total_chunks'];
		}
		$backup = isset( $state['backup'] ) && is_array( $state['backup'] ) ? $state['backup'] : null;
		$out    = array(
			'id'             => $job['id'],
			'kind'           => $job['kind'],
			'scope'          => self::scope( $job ),
			'status'         => $job['status'],
			'step'           => $job['step'],
			'progress'       => round( $job['progress'], 4 ),
			'message'        => $job['message'],
			'createdAt'      => Shipcove_Util::iso( $job['created_at'] ),
			'updatedAt'      => Shipcove_Util::iso( $job['updated_at'] ),
			'finishedAt'     => Shipcove_Util::iso( $job['finished_at'] ),
			'totalSize'      => $job['total_size'],
			'receivedChunks' => $received,
			'totalChunks'    => $job['total_chunks'],
			'missingChunks'  => $missing,
			'sourceUrl'      => $job['source_url'],
			'targetUrl'      => $job['target_url'],
			'options'        => isset( $state['options'] ) ? (object) $state['options'] : (object) array(),
			'error'          => $job['error'] ? $job['error'] : null,
			'errorCode'      => isset( $state['errorCode'] ) && is_string( $state['errorCode'] ) ? $state['errorCode'] : null,
			'reverted'       => ! empty( $state['reverted'] ),
			'untouched'      => ! empty( $state['untouched'] ),
			'backup'         => $backup ? array(
				'available'      => ! empty( $backup['available'] ),
				'filesAvailable' => ! empty( $backup['filesAvailable'] ),
				'database'       => ! ( isset( $backup['database'] ) && false === $backup['database'] ),
				'dbBytes'        => isset( $backup['dbBytes'] ) ? (int) $backup['dbBytes'] : 0,
				'dirs'           => isset( $backup['dirs'] ) ? array_values( $backup['dirs'] ) : array(),
			) : null,
			'rollbackOf'     => $job['rollback_of'] ? $job['rollback_of'] : null,
			'rolledBackBy'   => $job['rolled_back_by'] ? $job['rolled_back_by'] : null,
			'warnings'       => isset( $state['warnings'] ) ? array_values( array_slice( $state['warnings'], 0, 200 ) ) : array(),
		);
		if ( $with_logs ) {
			$out['logs'] = self::logs( $job['id'], $logs_after, $log_limit );
		}
		return $out;
	}
}
