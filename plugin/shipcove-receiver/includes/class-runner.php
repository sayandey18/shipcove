<?php
/**
 * Runs deploy and rollback jobs in resumable time slices.
 *
 * Each call to POST /deployments/{id}/apply runs one slice. All progress is
 * stored in the job record, so a slice that dies (timeout, fatal error) is
 * resumed by the next call. Production is only touched in the `swap` step,
 * which keeps a journal so it can be reversed.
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
 * Runs the steps of a deployment or rollback, one time slice per request.
 */
class Shipcove_Runner {

	const STEPS_DEPLOY   = array( 'preflight', 'extract', 'db_import', 'db_prepare', 'db_replace', 'backup_db', 'swap', 'cleanup' );
	const STEPS_ROLLBACK = array( 'preflight', 'db_import', 'db_prepare', 'backup_db', 'swap', 'cleanup' );
	// Files only (PROTOCOL.md §3.5): the live database is neither imported nor backed up nor switched.
	const STEPS_DEPLOY_FILES   = array( 'preflight', 'extract', 'swap', 'cleanup' );
	const STEPS_ROLLBACK_FILES = array( 'preflight', 'swap', 'cleanup' );
	const WEIGHTS              = array(
		'preflight'  => 2,
		'extract'    => 25,
		'db_import'  => 25,
		'db_prepare' => 2,
		'db_replace' => 15,
		'backup_db'  => 20,
		'swap'       => 5,
		'cleanup'    => 6,
	);
	const MAX_CRASHES          = 3;
	const SQLITE_PLUGIN        = 'sqlite-database-integration/load.php';

	/**
	 * The job record.
	 *
	 * @var array
	 */
	private $job;

	/**
	 * The job's progress, saved as its state.
	 *
	 * @var array
	 */
	private $st;

	/**
	 * Unix time at which this slice stops.
	 *
	 * @var float
	 */
	private $deadline;

	/**
	 * When the state was last saved (Unix time).
	 *
	 * @var float
	 */
	private $last_save = 0;

	/**
	 * How long one slice may run, in seconds, from the PHP time limit.
	 *
	 * @return int
	 */
	public static function step_seconds() {
		if ( null !== Shipcove_Util::config( 'STEP_SECONDS' ) ) {
			return max( 3, (int) Shipcove_Util::config( 'STEP_SECONDS' ) );
		}
		$max = (int) ini_get( 'max_execution_time' );
		if ( $max <= 0 ) {
			return 20;
		}
		return max( 5, min( 20, $max - 10 ) );
	}

	/**
	 * The receiver plugin's basename, like
	 * shipcove-receiver/shipcove-receiver.php.
	 *
	 * @return string
	 */
	public static function receiver_basename() {
		return plugin_basename( SHIPCOVE_RECEIVER_FILE );
	}

	/**
	 * The receiver plugin's folder name.
	 *
	 * @return string
	 */
	public static function receiver_dirname() {
		return basename( SHIPCOVE_RECEIVER_DIR );
	}

	/**
	 * The database lock that lets only one slice run at a time for this site.
	 *
	 * @return string
	 */
	public static function lock_name() {
		return 'shipcove_run_' . substr( md5( DB_NAME . '|' . Shipcove_DB::prefix() ), 0, 16 );
	}

	/**
	 * Run one slice of a job.
	 *
	 * @param string $id The job id.
	 * @return array [http status, response body]
	 */
	public static function drive( $id ) {
		$job = Shipcove_Jobs::get( $id );
		if ( ! $job ) {
			return array( 404, new WP_Error( 'shipcove_not_found', 'No such deployment.', array( 'status' => 404 ) ) );
		}
		if ( ! in_array( $job['status'], array( 'uploaded', 'ready', 'applying' ), true ) ) {
			if ( in_array( $job['status'], array( 'completed', 'failed', 'cancelled' ), true ) ) {
				return array( 200, self::response( $job, true ) );
			}
			return array( 409, new WP_Error( 'shipcove_bad_state', 'The job is "' . $job['status'] . '"; finalize the upload first.', array( 'status' => 409 ) ) );
		}
		$active = Shipcove_Jobs::active();
		if ( $active && $active['id'] !== $id && 'applying' === $active['status'] ) {
			return array( 409, new WP_Error( 'shipcove_busy', 'Another job is being applied.', array( 'status' => 409 ) ) );
		}

		$lock = (int) Shipcove_DB::value( "SELECT GET_LOCK('" . self::lock_name() . "', 0)" );
		if ( 1 !== $lock ) {
			$body         = self::response( $job, false );
			$body['busy'] = true;
			return array( 202, $body );
		}
		try {
			$runner = new self( Shipcove_Jobs::get( $id ) );
			$runner->run();
			return array( 200, self::response( Shipcove_Jobs::get( $id ), null ) );
		} finally {
			Shipcove_DB::q( "SELECT RELEASE_LOCK('" . self::lock_name() . "')" );
		}
	}

	/**
	 * A job as the apply endpoint returns it.
	 *
	 * @param array     $job  The job.
	 * @param bool|null $done Whether the job has ended; null to tell from its
	 *                        status.
	 * @return array
	 */
	public static function response( array $job, $done ) {
		$api = Shipcove_Jobs::to_api( $job );
		$out = array(
			'id'        => $job['id'],
			'kind'      => $job['kind'],
			'status'    => $job['status'],
			'step'      => $job['step'],
			'progress'  => $api['progress'],
			'done'      => null === $done ? in_array( $job['status'], array( 'completed', 'failed', 'cancelled' ), true ) : $done,
			'message'   => $job['message'],
			'lastLogId' => Shipcove_Jobs::last_log_id( $job['id'] ),
		);
		if ( 'failed' === $job['status'] ) {
			$out['error']     = $job['error'];
			$out['reverted']  = $api['reverted'];
			$out['untouched'] = $api['untouched'];
			if ( $api['errorCode'] ) {
				$out['errorCode'] = $api['errorCode'];
			}
		}
		if ( $api['warnings'] ) {
			$out['warnings'] = $api['warnings'];
		}
		return $out;
	}

	/**
	 * Sets up a runner for one job.
	 *
	 * @param array $job The job.
	 */
	private function __construct( array $job ) {
		$this->job = $job;
		$this->st  = $job['state'];
	}

	/**
	 * The job's steps in order.
	 *
	 * @return string[]
	 */
	private function steps() {
		$is_rb = 'rollback' === $this->job['kind'];
		if ( ! $this->has_db() ) {
			return $is_rb ? self::STEPS_ROLLBACK_FILES : self::STEPS_DEPLOY_FILES;
		}
		return $is_rb ? self::STEPS_ROLLBACK : self::STEPS_DEPLOY;
	}

	/**
	 * Whether this job changes the live database. A files-only job (its
	 * package has no database, or it rolls back one) leaves it alone.
	 *
	 * @return bool
	 */
	private function has_db() {
		return 'files' !== Shipcove_Jobs::scope( array( 'state' => $this->st ) );
	}

	/**
	 * Whether this slice has time left.
	 *
	 * @return bool
	 */
	public function has_time() {
		return microtime( true ) < $this->deadline;
	}

	/**
	 * Adds a line to the job's log.
	 *
	 * @param string $level info, warning or error.
	 * @param string $msg   The text.
	 */
	private function log( $level, $msg ) {
		Shipcove_Jobs::log( $this->job['id'], $level, $msg );
	}

	/**
	 * Records a warning on the job and in its log.
	 *
	 * @param string $msg The warning.
	 */
	private function warn( $msg ) {
		$this->st['warnings']   = isset( $this->st['warnings'] ) ? $this->st['warnings'] : array();
		$this->st['warnings'][] = $msg;
		$this->log( 'warning', $msg );
	}

	/**
	 * Sets the job's overall progress from how far the current step is.
	 *
	 * @param float       $step_fraction How far the current step is, from 0 to 1.
	 * @param string|null $message       A message to show, or null to keep the
	 *                                   current one.
	 */
	private function progress( $step_fraction, $message = null ) {
		$steps = $this->steps();
		$total = 0;
		$done  = 0;
		$idx   = isset( $this->st['si'] ) ? $this->st['si'] : 0;
		foreach ( $steps as $k => $s ) {
			$total += self::WEIGHTS[ $s ];
			if ( $k < $idx ) {
				$done += self::WEIGHTS[ $s ];
			}
		}
		if ( $idx < count( $steps ) ) {
			$done += self::WEIGHTS[ $steps[ $idx ] ] * max( 0, min( 1, $step_fraction ) );
		}
		$this->job['progress'] = $total ? $done / $total : 0;
		if ( null !== $message ) {
			$this->job['message'] = $message;
		}
	}

	/**
	 * Persist state (throttled unless $force).
	 *
	 * @param bool $force Save even if the state was saved less than a second ago.
	 */
	private function save( $force = false ) {
		if ( ! $force && microtime( true ) - $this->last_save < 1.0 ) {
			return;
		}
		$this->last_save = microtime( true );
		Shipcove_Jobs::update(
			$this->job['id'],
			array(
				'status'   => $this->job['status'],
				'step'     => $this->job['step'],
				'progress' => $this->job['progress'],
				'message'  => $this->job['message'],
				'state'    => $this->st,
			)
		);
	}

	/**
	 * Runs steps until the job ends or the slice is out of time.
	 */
	private function run() {
		@ignore_user_abort( true ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$seconds = self::step_seconds();
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( $seconds + 60 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, Squiz.PHP.DiscouragedFunctions.Discouraged -- A long step needs more time, for this request only.
		}
		$this->deadline = microtime( true ) + $seconds;
		$steps          = $this->steps();

		if ( 'applying' !== $this->job['status'] ) {
			$this->job['status'] = 'applying';
			$this->st['si']      = 0;
			$this->st['crashes'] = 0;
			$this->job['step']   = $steps[0];
			$this->log( 'info', 'rollback' === $this->job['kind'] ? 'Rollback started.' : 'Deployment started.' );
			Shipcove_Maintenance::mark_job_active( true );
			$this->save( true );
		}

		// A slice that was still marked in flight died without saving: count it.
		if ( ! empty( $this->st['inflight'] ) ) {
			$this->st['crashes'] = ( isset( $this->st['crashes'] ) ? $this->st['crashes'] : 0 ) + 1;
			$this->log( 'warning', 'The previous run of step "' . $this->st['inflight'] . '" stopped unexpectedly (timeout or PHP error). Resuming.' );
			if ( ! empty( $this->st['swap']['finished'] ) && 'swap' === $this->st['inflight'] ) {
				// The new version went live just before the crash; only cleanup is left.
				$this->st['si']       = array_search( 'cleanup', $steps, true );
				$this->st['inflight'] = '';
				$this->st['sub']      = array();
			} elseif ( 'swap' === $this->st['inflight'] || $this->st['crashes'] >= self::MAX_CRASHES ) {
				$this->fail( new RuntimeException( 'Step "' . $this->st['inflight'] . '" stopped unexpectedly ' . $this->st['crashes'] . ' time(s). Check the PHP error log and the PHP time and memory limits.' ) );
				return;
			}
		}

		$step_count = count( $steps );
		while ( $this->st['si'] < $step_count ) {
			$step                 = $steps[ $this->st['si'] ];
			$this->job['step']    = $step;
			$this->st['inflight'] = $step;
			$this->save( true );
			try {
				$done = $this->{'step_' . $step}();
			} catch ( Throwable $e ) {
				$this->st['inflight'] = '';
				$this->fail( $e );
				return;
			}
			$this->st['inflight'] = '';
			if ( $done ) {
				$this->log( 'info', 'Step "' . $step . '" finished.' );
				++$this->st['si'];
				$this->st['sub'] = array();
				$this->progress( 0 );
				if ( $this->st['si'] >= $step_count ) {
					$this->complete();
					return;
				}
			}
			$this->save( true );
			if ( ! $this->has_time() ) {
				return;
			}
		}
	}

	/**
	 * Marks the job as completed.
	 */
	private function complete() {
		$this->job['status']   = 'completed';
		$this->job['progress'] = 1;
		$this->job['message']  = 'rollback' === $this->job['kind'] ? 'Rollback completed.' : 'Deployment completed.';
		Shipcove_Jobs::update(
			$this->job['id'],
			array(
				'status'      => 'completed',
				'progress'    => 1,
				'message'     => $this->job['message'],
				'state'       => $this->st,
				'finished_at' => time(),
			)
		);
		$this->log( 'info', $this->job['message'] );
		Shipcove_Maintenance::mark_job_active( false );
	}

	/**
	 * Ends the job after an error, undoing a swap that did not finish.
	 *
	 * @param Throwable $e The error.
	 */
	private function fail( Throwable $e ) {
		$msg = $e->getMessage();
		if ( ! empty( $this->st['swap']['finished'] ) && empty( $this->st['swap']['reverted'] ) ) {
			// The new version is already live. Never switch back because of a
			// cleanup problem: report it and finish the job.
			$this->warn( 'Cleanup did not finish (' . $msg . '). The new version is live; leftover temporary tables or files are removed by the daily cleanup.' );
			$this->st['inflight'] = '';
			Shipcove_Maintenance::disable();
			$this->complete();
			return;
		}
		$this->log( 'error', $msg );
		if ( $e instanceof Shipcove_Delta_Stale ) {
			$this->st['errorCode'] = Shipcove_Delta_Stale::CODE;
		}
		$touched = ! empty( $this->st['swap'] );
		try {
			if ( $touched ) {
				$this->revert_swap();
				$this->st['reverted'] = true;
				$this->log( 'info', 'Production was restored to its state before this job.' );
			} else {
				$this->st['untouched'] = true;
			}
		} catch ( Throwable $e2 ) {
			$this->st['reverted'] = false;
			$msg                 .= ' | Restoring production also failed: ' . $e2->getMessage();
			$this->log( 'error', 'Restoring production failed: ' . $e2->getMessage() . ' Restore the backup manually (see docs).' );
		}
		try {
			$this->discard_staging();
		} catch ( Throwable $e3 ) {
			$this->log( 'warning', 'Cleanup after failure: ' . $e3->getMessage() );
		}
		Shipcove_Maintenance::disable();
		Shipcove_Maintenance::mark_job_active( false );
		$this->job['status']  = 'failed';
		$this->job['message'] = $touched ? 'Failed; production was restored.' : 'Failed before production was changed.';
		Shipcove_Jobs::update(
			$this->job['id'],
			array(
				'status'      => 'failed',
				'message'     => $this->job['message'],
				'error'       => substr( $msg, 0, 4000 ),
				'state'       => $this->st,
				'finished_at' => time(),
			)
		);
	}

	// Paths and helpers.

	/**
	 * The job's folder.
	 *
	 * @return string
	 */
	private function job_dir() {
		return Shipcove_Storage::job_dir( $this->job['id'] );
	}

	/**
	 * The files to swap in: the staged package, or the backup for a rollback.
	 *
	 * @return string
	 */
	private function staged_dir() {
		if ( 'rollback' === $this->job['kind'] ) {
			return Shipcove_Storage::backup_dir( $this->job['rollback_of'], false ) . '/files';
		}
		return $this->job_dir() . '/staged';
	}

	/**
	 * The SQL to import: the package dump, or the backup dump for a rollback.
	 *
	 * @return string
	 */
	private function sql_file() {
		if ( 'rollback' === $this->job['kind'] ) {
			return Shipcove_Storage::backup_dir( $this->job['rollback_of'], false ) . '/database.sql.php';
		}
		return $this->job_dir() . '/database.sql';
	}

	/**
	 * A folder inside wp-content.
	 *
	 * @param string $dir The folder name.
	 * @return string
	 */
	private static function content_path( $dir ) {
		return untrailingslashit( WP_CONTENT_DIR ) . '/' . $dir;
	}

	/**
	 * An option's raw value, read from production's options table.
	 *
	 * @param string $name The option name.
	 * @return string|null
	 */
	private static function prod_option( $name ) {
		$t = Shipcove_DB::prefix() . 'options';
		return Shipcove_DB::value( 'SELECT option_value FROM ' . Shipcove_DB::ident( $t ) . ' WHERE option_name = ' . Shipcove_DB::quote( $name ) . ' LIMIT 1' );
	}

	/** Production tables that belong to this site (production prefix, not Shipcove's own, not staging). */
	private function prod_tables() {
		$p   = Shipcove_DB::prefix();
		$out = array();
		foreach ( Shipcove_DB::tables_with_prefix( $p ) as $t ) {
			$suffix = substr( $t, strlen( $p ) );
			if ( in_array( $suffix, Shipcove_DB::OWN_TABLES, true ) ) {
				continue;
			}
			if ( preg_match( '/^wp[to][0-9a-z]{6}_/', $t ) && ! preg_match( '/^wp[to][0-9a-z]{6}_/', $p ) ) {
				continue; // Shipcove staging/old tables of an interrupted job.
			}
			$out[] = $t;
		}
		return $out;
	}

	// Steps.

	/**
	 * Checks the server, the database, disk space and the package before anything
	 * changes.
	 *
	 * @return bool
	 * @throws RuntimeException When something stops the job.
	 */
	private function step_preflight() {
		global $wpdb;
		$this->progress( 0, 'Checking the server.' );
		if ( is_multisite() ) {
			throw new RuntimeException( 'WordPress Multisite is not supported.' );
		}
		$p = Shipcove_DB::prefix();

		$target = Shipcove_Util::normalize_url( (string) self::prod_option( 'home' ) );
		if ( ! $target ) {
			throw new RuntimeException( 'Cannot read the production home URL.' );
		}
		$this->st['targetUrl']  = $target;
		$this->st['siteurl']    = (string) self::prod_option( 'siteurl' );
		$this->st['home']       = (string) self::prod_option( 'home' );
		$this->st['prodPrefix'] = $p;
		if ( empty( $this->st['tmpPrefix'] ) ) {
			$tag                   = substr( Shipcove_Util::new_id(), -6 );
			$this->st['tmpPrefix'] = 'wpt' . $tag . '_';
			$this->st['oldPrefix'] = 'wpo' . $tag . '_';
		}
		Shipcove_Jobs::update( $this->job['id'], array( 'target_url' => $target ) );

		// The deployable directories must be where WordPress expects them.
		if ( untrailingslashit( WP_PLUGIN_DIR ) !== self::content_path( 'plugins' ) ) {
			throw new RuntimeException( 'Custom WP_PLUGIN_DIR is not supported.' );
		}
		if ( untrailingslashit( WPMU_PLUGIN_DIR ) !== self::content_path( 'mu-plugins' ) ) {
			throw new RuntimeException( 'Custom WPMU_PLUGIN_DIR is not supported.' );
		}
		$dirs = $this->managed_dirs();
		if ( in_array( 'uploads', $dirs, true ) ) {
			$up = wp_get_upload_dir();
			if ( untrailingslashit( $up['basedir'] ) !== self::content_path( 'uploads' ) ) {
				throw new RuntimeException( 'The uploads folder is not wp-content/uploads (UPLOADS constant); deploying media is not supported here.' );
			}
		}
		foreach ( $dirs as $d ) {
			$path = self::content_path( $d );
			if ( is_link( $path ) ) {
				throw new RuntimeException( 'wp-content/' . $d . ' is a symlink; Shipcove cannot swap it.' );
			}
			if ( file_exists( $path ) && ! is_writable( $path ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_is_writable -- The swap renames these folders with PHP itself.
				throw new RuntimeException( 'wp-content/' . $d . ' is not writable by PHP.' );
			}
		}
		if ( ! is_writable( WP_CONTENT_DIR ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_is_writable -- The swap renames folders here with PHP itself.
			throw new RuntimeException( 'wp-content is not writable by PHP.' );
		}
		if ( ! Shipcove_Storage::same_device( Shipcove_Storage::data_dir(), WP_CONTENT_DIR ) ) {
			$this->warn( 'The Shipcove data folder is on a different disk than wp-content; folders will be copied instead of moved, which is slower.' );
		}

		// DB privileges.
		$probe = $this->st['tmpPrefix'] . 'probe';
		Shipcove_DB::q( 'CREATE TABLE ' . Shipcove_DB::ident( $probe ) . ' (id int NOT NULL, PRIMARY KEY (id)) ENGINE=InnoDB' );
		Shipcove_DB::q( 'RENAME TABLE ' . Shipcove_DB::ident( $probe ) . ' TO ' . Shipcove_DB::ident( $probe . '2' ) );
		Shipcove_DB::q( 'DROP TABLE ' . Shipcove_DB::ident( $probe . '2' ) );

		// A one-off size read from information_schema; nothing to cache.
		$prod_db = (int) $wpdb->get_var( // phpcs:ignore WordPress.DB.DirectDatabaseQuery
			$wpdb->prepare(
				'SELECT COALESCE(SUM(data_length + index_length),0) FROM information_schema.TABLES WHERE table_schema = %s AND table_name LIKE %s',
				DB_NAME,
				Shipcove_DB::like_prefix( $p )
			)
		);

		if ( 'deploy' === $this->job['kind'] ) {
			$pkg = $this->job_dir() . '/package.zip';
			if ( ! is_file( $pkg ) || filesize( $pkg ) !== $this->job['total_size'] ) {
				throw new RuntimeException( 'The uploaded package is missing or incomplete.' );
			}
			if ( ! hash_equals( $this->job['sha256'], hash_file( 'sha256', $pkg ) ) ) {
				throw new RuntimeException( 'The package changed on disk since it was verified.' );
			}
			$db_bytes = $this->has_db() ? $this->job['manifest']['db']['bytes'] * 3 + $prod_db * 1.3 : 0;
			$need     = (int) ( ( ( isset( $this->st['package']['bytes'] ) ? $this->st['package']['bytes'] : 0 ) + $db_bytes ) * 1.1 );
		} else {
			$src = Shipcove_Jobs::get( $this->job['rollback_of'] );
			$b   = $src && isset( $src['state']['backup'] ) ? $src['state']['backup'] : null;
			if ( ! $b || empty( $b['available'] ) || empty( $b['filesAvailable'] ) || ( $this->has_db() && ! is_file( $this->sql_file() ) ) ) {
				throw new RuntimeException( 'The backup of that deployment is no longer available.' );
			}
			$this->st['restoreDirs']  = isset( $b['dirs'] ) ? $b['dirs'] : array();
			$this->st['removeDirs']   = isset( $b['createdDirs'] ) ? $b['createdDirs'] : array();
			$this->st['restoreIndex'] = ! empty( $b['index'] );
			$need                     = $this->has_db() ? (int) ( ( filesize( $this->sql_file() ) * 2 + $prod_db * 1.3 ) * 1.1 ) : 0;
		}
		$free = Shipcove_Storage::disk_free();
		if ( null === $free ) {
			$this->warn( 'Cannot check free disk space on this host (disk_free_space is disabled).' );
		} elseif ( $free < $need ) {
			throw new RuntimeException( 'Not enough disk space: about ' . Shipcove_Util::human_bytes( $need ) . ' needed, ' . Shipcove_Util::human_bytes( $free ) . ' free.' );
		}

		if ( ! Shipcove_Maintenance::install_guard() ) {
			$this->warn( 'Could not install the must-use guard plugin; maintenance mode falls back to the receiver plugin.' );
		}
		Shipcove_Maintenance::mark_job_active( true );
		$this->log( 'info', 'Target ' . $target . ', table prefix ' . $p . ', ' . Shipcove_Util::human_bytes( $prod_db ) . ' of production data.' );
		if ( ! $this->has_db() ) {
			$this->log( 'info', 'Files only: the live database is not imported, backed up or switched.' );
		}
		return true;
	}

	/**
	 * The wp-content folders this job replaces.
	 *
	 * @return string[]
	 */
	private function managed_dirs() {
		if ( 'rollback' === $this->job['kind'] ) {
			return isset( $this->st['restoreDirs'] ) ? $this->st['restoreDirs'] : array();
		}
		return isset( $this->st['package']['dirs'] ) ? $this->st['package']['dirs'] : array();
	}

	/**
	 * Extracts the package into the staging folder.
	 *
	 * @return bool True when the step is done; false to go on in the next slice.
	 */
	private function step_extract() {
		$sub    = isset( $this->st['sub'] ) && is_array( $this->st['sub'] ) ? $this->st['sub'] : array();
		$pkg    = $this->job_dir() . '/package.zip';
		$staged = $this->staged_dir();
		if ( empty( $sub ) && is_dir( $staged ) ) {
			Shipcove_Storage::rrmdir( $staged );
		}
		if ( ! is_dir( $staged ) ) {
			wp_mkdir_p( $staged );
		}
		$self     = $this;
		$has_time = function () use ( $self ) {
			return $self->has_time();
		};
		$entries  = max( 1, isset( $this->st['package']['entries'] ) ? $this->st['package']['entries'] : 1 );
		$reuse_n  = isset( $this->st['package']['reuse'] ) ? (int) $this->st['package']['reuse'] : 0;
		$total    = $entries + $reuse_n;
		if ( empty( $sub['extracted'] ) ) {
			$checksums       = Shipcove_File_Ops::read_checksums( $pkg );
			$done            = Shipcove_File_Ops::extract( $pkg, $staged, $this->job_dir(), $checksums, $sub, $has_time, self::receiver_dirname() );
			$this->st['sub'] = $sub;
			$this->progress( $sub['ei'] / $total, 'Extracting files (' . ( isset( $sub['files'] ) ? $sub['files'] : 0 ) . ' so far).' );
			if ( ! $done ) {
				return false;
			}
			$this->log( 'info', 'Extracted ' . ( isset( $sub['files'] ) ? $sub['files'] : 0 ) . ' files (' . Shipcove_Util::human_bytes( isset( $sub['bytes'] ) ? $sub['bytes'] : 0 ) . '), all checksums verified.' );
			$sub['extracted'] = true;
			$this->st['sub']  = $sub;
		}
		if ( 0 === $reuse_n ) {
			return true;
		}
		// Files the package left out because the live site already has them.
		$reuse           = Shipcove_File_Ops::read_reuse( $pkg );
		$done            = Shipcove_File_Ops::reuse( untrailingslashit( WP_CONTENT_DIR ), $staged, $reuse, $sub, $has_time );
		$this->st['sub'] = $sub;
		$this->progress( ( $entries + ( isset( $sub['ri'] ) ? $sub['ri'] : 0 ) ) / $total, 'Copying unchanged files from the live site (' . ( isset( $sub['reused'] ) ? $sub['reused'] : 0 ) . ' so far).' );
		if ( $done ) {
			$this->log( 'info', 'Copied ' . ( isset( $sub['reused'] ) ? $sub['reused'] : 0 ) . ' unchanged files (' . Shipcove_Util::human_bytes( isset( $sub['reusedBytes'] ) ? $sub['reusedBytes'] : 0 ) . ') from the live site, all checksums verified.' );
		}
		return $done;
	}

	/**
	 * The collations the database server has.
	 *
	 * @return string[]
	 */
	private function server_collations() {
		$names = array();
		foreach ( Shipcove_DB::rows( 'SHOW COLLATION' ) as $r ) {
			$names[] = $r['Collation'];
		}
		return $names;
	}

	/**
	 * Imports the SQL dump under a temporary table prefix.
	 *
	 * @return bool True when the step is done; false to go on in the next slice.
	 * @throws RuntimeException When the dump cannot be imported.
	 * @throws Throwable An error from a batch, after its transaction is rolled back.
	 */
	private function step_db_import() {
		$sub   = isset( $this->st['sub'] ) && is_array( $this->st['sub'] ) ? $this->st['sub'] : array();
		$file  = $this->sql_file();
		$tmp   = $this->st['tmpPrefix'];
		$is_rb = 'rollback' === $this->job['kind'];
		if ( ! isset( $sub['offset'] ) ) {
			$sub = array(
				'offset'     => 0,
				'statements' => 0,
			);
			if ( ! $is_rb && ! hash_equals( $this->job['manifest']['db']['sha256'], hash_file( 'sha256', $file ) ) ) {
				throw new RuntimeException( 'database.sql does not match its checksum.' );
			}
			// Remove anything left from an earlier attempt with the same prefix.
			foreach ( Shipcove_DB::tables_with_prefix( $tmp ) as $t ) {
				Shipcove_DB::q( 'DROP TABLE IF EXISTS ' . Shipcove_DB::ident( $t ) );
			}
		}
		$charset = $is_rb ? ( defined( 'DB_CHARSET' ) && DB_CHARSET ? DB_CHARSET : 'utf8mb4' ) : $this->job['manifest']['db']['charset'];
		Shipcove_DB::session_for_import( 'utf8' === $charset ? 'utf8' : 'utf8mb4' );
		$max_stmt = min( self::max_statement(), Shipcove_DB::max_allowed_packet() - 1024 );

		$reader     = new Shipcove_SQL_Reader( $file, $sub['offset'], self::max_statement(), $is_rb );
		$self       = $this;
		$stmt_start = $sub['offset'];
		$importer   = new Shipcove_SQL_Importer(
			array(
				'src_prefix'    => $is_rb ? $this->st['prodPrefix'] : $this->job['manifest']['tablePrefix'],
				'dst_prefix'    => $tmp,
				'skip_suffixes' => Shipcove_DB::OWN_TABLES,
				'collations'    => $this->server_collations(),
				'trusted'       => $is_rb,
				'execute'       => function ( $sql ) use ( $max_stmt, $tmp, &$sub, &$stmt_start, $reader ) {
					if ( strlen( $sql ) > $max_stmt ) {
						throw new RuntimeException( 'An SQL statement (' . strlen( $sql ) . ' bytes) is larger than this server\'s max_allowed_packet. Export with smaller INSERT statements.' );
					}
					$ddl = (bool) preg_match( '/^(CREATE|DROP) TABLE/', $sql );
					if ( $ddl ) {
						// DDL commits implicitly. Commit the rows imported so far together
						// with a resume point just before this statement, so a crash
						// resumes here (DROP/CREATE are idempotent) and no row is
						// inserted twice.
						$sub['offset']   = $stmt_start;
						$this->st['sub'] = $sub;
						$this->save( true );
						Shipcove_DB::q( 'COMMIT' );
					}
					if ( preg_match( '/^CREATE TABLE `([^`]+)`/', $sql, $m ) && 0 === strpos( $m[1], $tmp ) ) {
						// Idempotent when a slice is retried; also store staging tables as InnoDB so imports are transactional.
						Shipcove_DB::q( 'DROP TABLE IF EXISTS `' . $m[1] . '`' );
						$sql = preg_replace( '/\bENGINE\s*=?\s*`?(MyISAM|Aria|MEMORY|HEAP)`?/i', 'ENGINE=InnoDB', $sql );
					}
					Shipcove_DB::q( $sql );
					if ( $ddl ) {
						Shipcove_DB::q( 'START TRANSACTION' );
					}
				},
				'warn'          => function ( $msg ) use ( $self ) {
					$self->public_warn( $msg );
				},
			)
		);

		Shipcove_DB::q( 'START TRANSACTION' );
		$committed = microtime( true );
		try {
			while ( true ) {
				if ( ! $this->has_time() ) {
					break;
				}
				$stmt_start = $reader->offset();
				$stmt       = $reader->next();
				if ( null === $stmt ) {
					$sub['offset'] = $reader->offset();
					$sub['done']   = true;
					break;
				}
				try {
					$importer->handle( $stmt );
				} catch ( Shipcove_SQL_Exception $e ) {
					throw new RuntimeException( 'database.sql: ' . $e->getMessage() );
				}
				++$sub['statements'];
				if ( microtime( true ) - $committed > 1.0 ) {
					$sub['offset']   = $reader->offset();
					$this->st['sub'] = $sub;
					$this->progress( $reader->size() ? $sub['offset'] / $reader->size() : 1, 'Importing database (' . Shipcove_Util::human_bytes( $sub['offset'] ) . ' of ' . Shipcove_Util::human_bytes( $reader->size() ) . ').' );
					$this->save( true ); // Same connection: committed together with the imported rows.
					Shipcove_DB::q( 'COMMIT' );
					Shipcove_DB::q( 'START TRANSACTION' );
					$committed = microtime( true );
				}
			}
			$sub['offset']   = isset( $sub['done'] ) ? $sub['offset'] : $reader->offset();
			$this->st['sub'] = $sub;
			$this->progress( $reader->size() ? $sub['offset'] / $reader->size() : 1, 'Importing database (' . Shipcove_Util::human_bytes( $sub['offset'] ) . ' of ' . Shipcove_Util::human_bytes( $reader->size() ) . ').' );
			$this->save( true );
			Shipcove_DB::q( 'COMMIT' );
		} catch ( Throwable $e ) {
			Shipcove_DB::q( 'ROLLBACK' );
			throw $e;
		}
		if ( ! empty( $sub['done'] ) ) {
			$tables = Shipcove_DB::tables_with_prefix( $tmp );
			$this->log( 'info', 'Imported ' . $sub['statements'] . ' statements into ' . count( $tables ) . ' temporary tables.' );
			if ( ! in_array( $tmp . 'options', $tables, true ) ) {
				throw new RuntimeException( 'The imported database has no ' . ( $is_rb ? $this->st['prodPrefix'] : $this->job['manifest']['tablePrefix'] ) . 'options table.' );
			}
			return true;
		}
		return false;
	}

	/**
	 * Records a warning; for callbacks that cannot call warn().
	 *
	 * @param string $msg The warning.
	 */
	public function public_warn( $msg ) {
		$this->warn( $msg );
	}

	/**
	 * The largest SQL statement accepted, in bytes.
	 *
	 * @return int
	 */
	public static function max_statement() {
		return (int) Shipcove_Util::config( 'MAX_SQL_STATEMENT_BYTES', 16777216 );
	}

	/**
	 * Adjusts the imported tables for production: prefixed option and meta keys,
	 * the production users when they are kept, and the active plugins.
	 *
	 * @return bool
	 */
	private function step_db_prepare() {
		$tmp   = $this->st['tmpPrefix'];
		$p     = $this->st['prodPrefix'];
		$opt   = Shipcove_DB::ident( $tmp . 'options' );
		$is_rb = 'rollback' === $this->job['kind'];
		$this->progress( 0, 'Preparing the new database.' );

		if ( ! $is_rb ) {
			$src = $this->job['manifest']['tablePrefix'];
			if ( $src !== $p && empty( $this->st['prefixRenamed'] ) ) {
				// One transaction with the job state, so a retried slice never renames twice
				// (wp_capabilities -> wp_abc_capabilities -> wp_abc_abc_capabilities).
				Shipcove_DB::q( 'START TRANSACTION' );
				Shipcove_DB::q( 'UPDATE ' . $opt . ' SET option_name = ' . Shipcove_DB::quote( $p . 'user_roles' ) . ' WHERE option_name = ' . Shipcove_DB::quote( $src . 'user_roles' ) );
				if ( Shipcove_DB::table_exists( $tmp . 'usermeta' ) ) {
					Shipcove_DB::q(
						'UPDATE ' . Shipcove_DB::ident( $tmp . 'usermeta' ) . ' SET meta_key = CONCAT(' . Shipcove_DB::quote( $p ) . ', SUBSTRING(meta_key, ' . ( strlen( $src ) + 1 ) . "))
						WHERE meta_key LIKE '" . Shipcove_DB::esc( Shipcove_DB::like_prefix( $src ) ) . "'"
					);
				}
				$this->st['prefixRenamed'] = true;
				$this->save( true );
				Shipcove_DB::q( 'COMMIT' );
				$this->log( 'info', 'Renamed prefixed option and user meta keys from ' . $src . ' to ' . $p . '.' );
			}
			// Production URLs (the raw option values, so WP_HOME/WP_SITEURL constants stay in charge).
			foreach ( array( 'siteurl', 'home' ) as $name ) {
				Shipcove_DB::q( 'UPDATE ' . $opt . ' SET option_value = ' . Shipcove_DB::quote( $this->st[ $name ] ) . ' WHERE option_name = ' . Shipcove_DB::quote( $name ) );
			}
			if ( ! empty( $this->st['options']['preserveUsers'] ) ) {
				foreach ( array( 'users', 'usermeta' ) as $t ) {
					Shipcove_DB::q( 'DROP TABLE IF EXISTS ' . Shipcove_DB::ident( $tmp . $t ) );
				}
				$this->log( 'info', 'Keeping the production users (preserveUsers).' );
			}
			if ( ! empty( $this->st['options']['keepTables'] ) ) {
				// The package's copy goes, so the swap leaves production's table in place (§6.6).
				$this->st['keptTables'] = Shipcove_Keep::drop_package_copies(
					$tmp,
					$p,
					$this->st['options']['keepTables'],
					function ( $msg ) {
						$this->log( 'info', $msg );
					}
				);
				// Refuse now, while nothing has changed, rather than at the swap.
				Shipcove_Keep::check_order_ids( $tmp, $p, $this->st['keptTables'] );
			}
		}

		// Keep Shipcove's own settings and access keys from production.
		$own = implode( ', ', array_map( array( 'Shipcove_DB', 'quote' ), Shipcove_DB::OWN_OPTIONS ) );
		Shipcove_DB::q( 'DELETE FROM ' . $opt . ' WHERE option_name IN (' . $own . ')' );
		Shipcove_DB::q(
			'INSERT INTO ' . $opt . ' (option_name, option_value, autoload) SELECT option_name, option_value, autoload FROM '
			. Shipcove_DB::ident( $p . 'options' ) . ' WHERE option_name IN (' . $own . ')'
		);

		// Active plugins: keep the receiver, drop the SQLite integration.
		$raw     = Shipcove_DB::value( 'SELECT option_value FROM ' . $opt . " WHERE option_name = 'active_plugins' LIMIT 1" );
		$plugins = is_string( $raw ) ? @unserialize( $raw, array( 'allowed_classes' => false ) ) : array(); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.PHP.DiscouragedPHPFunctions.serialize_unserialize -- Read straight from the imported table, before WordPress uses it; no classes allowed.
		$plugins = is_array( $plugins ) ? array_values( array_filter( $plugins, 'is_string' ) ) : array();
		if ( in_array( self::SQLITE_PLUGIN, $plugins, true ) ) {
			$plugins = array_values( array_diff( $plugins, array( self::SQLITE_PLUGIN ) ) );
			$this->log( 'info', 'Deactivated the SQLite Database Integration plugin for MySQL.' );
		}
		if ( ! in_array( self::receiver_basename(), $plugins, true ) ) {
			$plugins[] = self::receiver_basename();
		}
		if ( null === $raw ) {
			Shipcove_DB::q( 'INSERT INTO ' . $opt . " (option_name, option_value, autoload) VALUES ('active_plugins', " . Shipcove_DB::quote( serialize( $plugins ) ) . ", 'yes')" ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_serialize -- Same format WordPress stores options in.
		} else {
			Shipcove_DB::q( 'UPDATE ' . $opt . ' SET option_value = ' . Shipcove_DB::quote( serialize( $plugins ) ) . " WHERE option_name = 'active_plugins'" ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_serialize -- Same format WordPress stores options in.
		}
		Shipcove_DB::q( 'DELETE FROM ' . $opt . " WHERE option_name = 'rewrite_rules'" );
		return true;
	}

	/**
	 * Text columns of a table that can hold URLs.
	 *
	 * @param string $table The table.
	 */
	private static function text_columns( $table ) {
		$cols = array();
		foreach ( Shipcove_DB::rows( 'SHOW COLUMNS FROM ' . Shipcove_DB::ident( $table ) ) as $c ) {
			if ( preg_match( '/^(var)?char|text|json/i', $c['Type'] ) ) {
				$cols[] = $c['Field'];
			}
		}
		return $cols;
	}

	/**
	 * Replaces the source site URL with the production URL in the imported tables.
	 *
	 * @return bool True when the step is done; false to go on in the next slice.
	 * @throws Throwable An error from a batch, after its transaction is rolled back.
	 */
	private function step_db_replace() {
		$from = $this->job['source_url'];
		$to   = $this->st['targetUrl'];
		if ( Shipcove_Util::normalize_url( $from ) === Shipcove_Util::normalize_url( $to ) ) {
			$this->log( 'info', 'Source and production URL are the same; nothing to replace.' );
			return true;
		}
		$sub = isset( $this->st['sub'] ) && is_array( $this->st['sub'] ) ? $this->st['sub'] : array();
		if ( ! isset( $sub['tables'] ) ) {
			$sub = array(
				'tables'  => Shipcove_DB::tables_with_prefix( $this->st['tmpPrefix'] ),
				'ti'      => 0,
				'last'    => null,
				'offset'  => 0,
				'changed' => 0,
				'bad'     => 0,
			);
			$this->log( 'info', 'Replacing ' . $from . ' with ' . $to . '.' );
		}
		$sr = new Shipcove_Search_Replace( $from, $to );
		Shipcove_DB::session_for_import( 'utf8mb4' );

		$table_count = count( $sub['tables'] );
		while ( $sub['ti'] < $table_count ) {
			if ( ! $this->has_time() ) {
				break;
			}
			$table = $sub['tables'][ $sub['ti'] ];
			$cols  = self::text_columns( $table );
			$done  = true;
			if ( $cols ) {
				Shipcove_DB::q( 'START TRANSACTION' );
				try {
					$done               = $this->replace_table( $table, $cols, $sr, $sub );
					$sub['changed']    += $sr->changed;
					$sub['bad']        += $sr->bad_serialized;
					$sr->changed        = 0;
					$sr->bad_serialized = 0;
					$this->st['sub']    = $sub;
					$this->save( true );
					Shipcove_DB::q( 'COMMIT' );
				} catch ( Throwable $e ) {
					Shipcove_DB::q( 'ROLLBACK' );
					throw $e;
				}
			}
			if ( $done ) {
				if ( self::has_column( $table, self::ROW_ID ) ) {
					Shipcove_DB::q( 'ALTER TABLE ' . Shipcove_DB::ident( $table ) . ' DROP COLUMN ' . Shipcove_DB::ident( self::ROW_ID ) );
				}
				++$sub['ti'];
				$sub['last']     = null;
				$sub['offset']   = 0;
				$this->st['sub'] = $sub;
				$this->save( true );
			}
			$this->st['sub'] = $sub;
			$this->progress( $sub['ti'] / max( 1, count( $sub['tables'] ) ), 'Replacing URLs (' . $sub['changed'] . ' values so far).' );
		}
		$this->st['sub'] = $sub;
		if ( $sub['ti'] >= count( $sub['tables'] ) ) {
			$this->log( 'info', 'Replaced URLs in ' . $sub['changed'] . ' values.' );
			if ( $sub['bad'] > 0 ) {
				$this->warn( $sub['bad'] . ' value(s) looked like serialized PHP but could not be parsed; they were left unchanged.' );
			}
			return true;
		}
		return false;
	}

	/** Process rows of one table until done or out of time. Returns true when the table is done. */
	const ROW_ID = 'shipcove_tmp_row_id';

	/**
	 * Adds a temporary unique row id column to a table.
	 *
	 * @param string $table The table.
	 */
	private static function add_row_id( $table ) {
		$qt = Shipcove_DB::ident( $table );
		if ( Shipcove_DB::rows( 'SHOW KEYS FROM ' . $qt . " WHERE Key_name = 'PRIMARY'" ) ) {
			// Composite primary key: add a unique row id instead.
			Shipcove_DB::q( 'ALTER TABLE ' . $qt . ' ADD COLUMN ' . Shipcove_DB::ident( self::ROW_ID ) . ' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT UNIQUE' );
		} else {
			Shipcove_DB::q( 'ALTER TABLE ' . $qt . ' ADD COLUMN ' . Shipcove_DB::ident( self::ROW_ID ) . ' BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY' );
		}
	}

	/**
	 * Whether a table has a column.
	 *
	 * @param string $table  The table.
	 * @param string $column The column.
	 * @return bool
	 */
	private static function has_column( $table, $column ) {
		return (bool) Shipcove_DB::rows( 'SHOW COLUMNS FROM ' . Shipcove_DB::ident( $table ) . ' LIKE ' . Shipcove_DB::quote( $column ) );
	}

	/**
	 * Replaces URLs in one table's text columns, a batch of rows at a time.
	 *
	 * @param string                  $table The table.
	 * @param string[]                $cols  Its text columns.
	 * @param Shipcove_Search_Replace $sr    The replacer.
	 * @param array                   $sub   Step progress.
	 * @return bool True when the table is done.
	 */
	private function replace_table( $table, array $cols, Shipcove_Search_Replace $sr, array &$sub ) {
		$qt = Shipcove_DB::ident( $table );
		$pk = Shipcove_SQL_Dumper::single_pk( $table );
		if ( ! $pk ) {
			// Tables without a single-column primary key (staging copies only) get a
			// temporary row id, so every row is visited exactly once even when the
			// new value still contains the search text. Removed again afterwards.
			if ( ! self::has_column( $table, self::ROW_ID ) ) {
				try {
					self::add_row_id( $table );
				} catch ( Throwable $e ) {
					$this->warn( 'URLs in table ' . $table . ' were not replaced: it has no primary key and a temporary row id could not be added (' . $e->getMessage() . ').' );
					Shipcove_DB::q( 'START TRANSACTION' );
					return true;
				}
				Shipcove_DB::q( 'START TRANSACTION' );
			}
			$pk = self::ROW_ID;
		}
		$likes = array();
		foreach ( $cols as $c ) {
			foreach ( $sr->needles() as $n ) {
				$likes[] = Shipcove_DB::ident( $c ) . " LIKE '%" . Shipcove_DB::esc( addcslashes( $n, '_%\\' ) ) . "%'";
			}
		}
		$filter = '(' . implode( ' OR ', $likes ) . ')';
		$batch  = 200;
		while ( $this->has_time() ) {
			$sel   = array_unique( array_merge( array( $pk ), $cols ) );
			$where = $filter . ( null === $sub['last'] ? '' : ' AND ' . Shipcove_DB::ident( $pk ) . ' > ' . Shipcove_DB::quote( $sub['last'] ) );
			$sql   = 'SELECT ' . implode( ',', array_map( array( 'Shipcove_DB', 'ident' ), $sel ) ) . ' FROM ' . $qt . ' WHERE ' . $where . ' ORDER BY ' . Shipcove_DB::ident( $pk ) . ' LIMIT ' . $batch;
			$rows  = Shipcove_DB::rows( $sql );
			foreach ( $rows as $row ) {
				$set = array();
				foreach ( $cols as $c ) {
					if ( null === $row[ $c ] ) {
						continue;
					}
					$new = $sr->replace( $row[ $c ] );
					if ( $new !== $row[ $c ] ) {
						$set[] = Shipcove_DB::ident( $c ) . ' = ' . Shipcove_DB::quote( $new );
					}
				}
				$sub['last'] = $row[ $pk ];
				if ( $set ) {
					Shipcove_DB::q( 'UPDATE ' . $qt . ' SET ' . implode( ', ', $set ) . ' WHERE ' . Shipcove_DB::ident( $pk ) . ' = ' . Shipcove_DB::quote( $row[ $pk ] ) );
				}
			}
			if ( count( $rows ) < $batch ) {
				return true;
			}
		}
		return false;
	}

	/**
	 * Backs up production's tables before the swap.
	 *
	 * @return bool True when the step is done; false to go on in the next slice.
	 */
	private function step_backup_db() {
		$file = Shipcove_Storage::backup_dir( $this->job['id'] ) . '/database.sql.php';
		$sub  = isset( $this->st['sub'] ) && is_array( $this->st['sub'] ) ? $this->st['sub'] : array();
		if ( ! isset( $sub['tables'] ) ) {
			$tables = $this->prod_tables();
			$sub    = Shipcove_SQL_Dumper::start( $file, $tables, defined( 'DB_CHARSET' ) && DB_CHARSET ? DB_CHARSET : 'utf8mb4' );
			$this->log( 'info', 'Backing up ' . count( $tables ) . ' production tables.' );
			$this->st['backup'] = array(
				'available'      => false,
				'filesAvailable' => false,
				'dirs'           => array(),
				'createdDirs'    => array(),
				'tables'         => $tables,
				'dbBytes'        => 0,
			);
		}
		$self = $this;
		Shipcove_DB::q( 'SET NAMES ' . ( defined( 'DB_CHARSET' ) && DB_CHARSET ? DB_CHARSET : 'utf8mb4' ) );
		$done            = Shipcove_SQL_Dumper::step(
			$file,
			$sub,
			function () use ( $self ) {
				return $self->has_time();
			}
		);
		$this->st['sub'] = $sub;
		$this->progress( $sub['ti'] / max( 1, count( $sub['tables'] ) ), 'Backing up the production database (' . Shipcove_Util::human_bytes( $sub['bytes'] ) . ').' );
		if ( $done ) {
			$this->st['backup']['dbBytes'] = $sub['bytes'];
			$this->log( 'info', 'Database backup written: ' . $sub['rows'] . ' rows, ' . Shipcove_Util::human_bytes( $sub['bytes'] ) . '.' );
		}
		return $done;
	}

	// Swap and its reversal.

	/**
	 * Records one swap action, so a failed swap can be undone.
	 *
	 * @param array $entry The action.
	 */
	private function journal( $entry ) {
		$this->st['swap']['journal'][] = $entry;
		$this->save( true );
	}

	/**
	 * Swaps the new tables and files in, keeping a journal of each action.
	 *
	 * @return bool
	 * @throws RuntimeException When a part of the swap fails; the job then switches back.
	 */
	private function step_swap() {
		$this->progress( 0, 'Switching the site to the new version.' );
		$is_rb    = 'rollback' === $this->job['kind'];
		$staged   = $this->staged_dir();
		$bfiles   = Shipcove_Storage::backup_dir( $this->job['id'] ) . '/files';
		$tmp      = $this->st['tmpPrefix'];
		$old      = $this->st['oldPrefix'];
		$p        = $this->st['prodPrefix'];
		$dirs     = $this->managed_dirs();
		$receiver = self::receiver_dirname();

		if ( ! is_dir( $bfiles ) && ! wp_mkdir_p( $bfiles ) ) {
			throw new RuntimeException( 'Cannot create the file backup folder.' );
		}

		// Put the running receiver and the guard into the incoming folders.
		if ( in_array( 'plugins', $dirs, true ) ) {
			if ( ! is_dir( $staged . '/plugins' ) ) {
				wp_mkdir_p( $staged . '/plugins' );
			}
			Shipcove_Storage::rrmdir( $staged . '/plugins/' . $receiver );
			if ( ! Shipcove_Storage::rcopy( SHIPCOVE_RECEIVER_DIR, $staged . '/plugins/' . $receiver ) ) {
				throw new RuntimeException( 'Could not copy the receiver plugin into the new plugins folder.' );
			}
		}
		if ( in_array( 'mu-plugins', $dirs, true ) ) {
			Shipcove_Maintenance::install_guard( $staged . '/mu-plugins' );
		}

		$this->st['swap'] = array(
			'journal' => array(),
			'started' => time(),
		);
		Shipcove_Maintenance::enable();
		$this->journal( array( 'maintenance' ) );

		$moved_dirs   = array();
		$created_dirs = array();
		foreach ( $dirs as $d ) {
			$live = self::content_path( $d );
			if ( ! is_dir( $staged . '/' . $d ) ) {
				throw new RuntimeException( 'The incoming folder ' . $d . ' is missing.' );
			}
			if ( file_exists( $live ) ) {
				if ( ! Shipcove_Storage::move( $live, $bfiles . '/' . $d ) ) {
					throw new RuntimeException( 'Could not move wp-content/' . $d . ' into the backup.' );
				}
				$this->journal( array( 'move', $live, $bfiles . '/' . $d ) );
				$moved_dirs[] = $d;
			} else {
				$created_dirs[] = $d;
			}
			if ( ! Shipcove_Storage::move( $staged . '/' . $d, $live ) ) {
				throw new RuntimeException( 'Could not move the new ' . $d . ' folder into wp-content.' );
			}
			$this->journal( array( 'move', $staged . '/' . $d, $live ) );
		}
		// Rollback: folders that the rolled-back deployment created are moved out.
		if ( $is_rb && ! empty( $this->st['removeDirs'] ) ) {
			foreach ( $this->st['removeDirs'] as $d ) {
				$live = self::content_path( $d );
				if ( file_exists( $live ) && in_array( $d, Shipcove_Package_Validator::MANAGED_DIRS, true ) ) {
					if ( ! Shipcove_Storage::move( $live, $bfiles . '/' . $d ) ) {
						throw new RuntimeException( 'Could not move wp-content/' . $d . ' into the backup.' );
					}
					$this->journal( array( 'move', $live, $bfiles . '/' . $d ) );
					$moved_dirs[] = $d;
				}
			}
		}
		$index_swapped = false;
		if ( is_file( $staged . '/index.php' ) && ( ! $is_rb || ! empty( $this->st['restoreIndex'] ) ) ) {
			$live = self::content_path( 'index.php' );
			if ( is_file( $live ) ) {
				if ( ! Shipcove_Storage::move( $live, $bfiles . '/index.php' ) ) {
					throw new RuntimeException( 'Could not back up wp-content/index.php.' );
				}
				$this->journal( array( 'move', $live, $bfiles . '/index.php' ) );
				$index_swapped = true;
			}
			if ( ! Shipcove_Storage::move( $staged . '/index.php', $live ) ) {
				throw new RuntimeException( 'Could not move the new wp-content/index.php into place.' );
			}
			$this->journal( array( 'move', $staged . '/index.php', $live ) );
		}

		// Files only: the live database stays exactly as it is.
		if ( ! $this->has_db() ) {
			return $this->finish_swap( $dirs, $moved_dirs, $created_dirs, $index_swapped, array() );
		}

		// Kept live tables: reserve live order IDs and recount comments in the
		// incoming tables. The site is in maintenance now, so nothing new arrives.
		if ( ! $is_rb && ! empty( $this->st['keptTables'] ) ) {
			Shipcove_Keep::sync_before_swap(
				$tmp,
				$p,
				$this->st['keptTables'],
				function ( $msg ) {
					$this->log( 'info', $msg );
				}
			);
			foreach ( Shipcove_Keep::orphan_warnings( $tmp, $p, $this->st['keptTables'] ) as $w ) {
				$this->warn( $w );
			}
		}

		// Database: one atomic RENAME TABLE for everything.
		$renames = array();
		$pairs   = array();
		foreach ( Shipcove_DB::tables_with_prefix( $tmp ) as $t ) {
			$suffix = substr( $t, strlen( $tmp ) );
			$live   = $p . $suffix;
			if ( strlen( $live ) > 64 || strlen( $old . $suffix ) > 64 ) {
				throw new RuntimeException( 'Table name too long: ' . $live );
			}
			$has_live = Shipcove_DB::table_exists( $live );
			if ( $has_live ) {
				$renames[] = Shipcove_DB::ident( $live ) . ' TO ' . Shipcove_DB::ident( $old . $suffix );
			}
			$renames[] = Shipcove_DB::ident( $t ) . ' TO ' . Shipcove_DB::ident( $live );
			$pairs[]   = array( $suffix, $has_live );
		}
		if ( ! $renames ) {
			throw new RuntimeException( 'No imported tables to switch to.' );
		}
		if ( 'rollback' === $this->job['kind'] ) {
			// Restore the site exactly as it was: tables that did not exist when the
			// backup was taken were added later (by the rolled-back deployment or
			// since), so they are moved aside too. They are in this rollback's own
			// backup, so rolling back the rollback brings them back.
			$restored = array_map(
				function ( $x ) use ( $p ) {
					return $p . $x[0];
				},
				$pairs
			);
			$added    = array();
			foreach ( array_diff( $this->prod_tables(), $restored ) as $live ) {
				$suffix = substr( $live, strlen( $p ) );
				if ( strlen( $old . $suffix ) > 64 ) {
					throw new RuntimeException( 'Table name too long: ' . $old . $suffix );
				}
				$renames[] = Shipcove_DB::ident( $live ) . ' TO ' . Shipcove_DB::ident( $old . $suffix );
				$pairs[]   = array( $suffix, true, true );
				$added[]   = $live;
			}
			if ( $added ) {
				$this->log( 'info', 'Removing tables that were added after the backup: ' . implode( ', ', array_slice( $added, 0, 30 ) ) . ( count( $added ) > 30 ? ' …' : '' ) );
			}
		}
		$this->st['swap']['tables'] = $pairs;
		$this->journal( array( 'db' ) );
		Shipcove_DB::q( 'RENAME TABLE ' . implode( ', ', $renames ) );
		$this->journal( array( 'db_done' ) );

		$skipped = array_diff(
			$this->prod_tables(),
			array_map(
				function ( $x ) use ( $p ) {
					return $p . $x[0];
				},
				$pairs
			)
		);
		if ( 'rollback' === $this->job['kind'] ) {
			$skipped = array();
		}
		if ( $skipped ) {
			$this->log( 'info', 'Production tables not in the package were left in place: ' . implode( ', ', array_slice( $skipped, 0, 30 ) ) . ( count( $skipped ) > 30 ? ' …' : '' ) );
		}

		return $this->finish_swap( $dirs, $moved_dirs, $created_dirs, $index_swapped, $pairs );
	}

	/**
	 * Checks the switched site, records the backup and ends the swap.
	 *
	 * @param string[] $dirs          The folders this job replaces.
	 * @param string[] $moved_dirs    Live folders moved into the backup.
	 * @param string[] $created_dirs  Folders the live site did not have.
	 * @param bool     $index_swapped Whether wp-content/index.php was replaced.
	 * @param array    $pairs         The tables switched, as [suffix, had a live table, only moved aside].
	 * @return bool
	 * @throws RuntimeException When the switched site fails a check; the job then switches back.
	 */
	private function finish_swap( array $dirs, array $moved_dirs, array $created_dirs, $index_swapped, array $pairs ) {
		$p     = $this->st['prodPrefix'];
		$is_rb = 'rollback' === $this->job['kind'];

		// Sanity check against the new tables.
		$siteurl = Shipcove_DB::value( 'SELECT option_value FROM ' . Shipcove_DB::ident( $p . 'options' ) . " WHERE option_name = 'siteurl' LIMIT 1" );
		if ( ! $siteurl ) {
			throw new RuntimeException( 'The new options table has no siteurl; switching back.' );
		}
		if ( ! is_file( WP_PLUGIN_DIR . '/' . self::receiver_basename() ) ) {
			throw new RuntimeException( 'The receiver plugin is missing after the switch; switching back.' );
		}

		// Caches.
		if ( function_exists( 'opcache_reset' ) ) {
			@opcache_reset(); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		wp_cache_flush();
		Shipcove_Maintenance::disable();

		if ( ! isset( $this->st['backup'] ) || ! is_array( $this->st['backup'] ) ) {
			// Files only: backup_db did not run, so the backup holds folders only.
			$this->st['backup'] = array(
				'tables'  => array(),
				'dbBytes' => 0,
			);
		}
		$this->st['backup']['available']      = true;
		$this->st['backup']['filesAvailable'] = true;
		$this->st['backup']['database']       = $this->has_db();
		$this->st['backup']['dirs']           = $moved_dirs;
		$this->st['backup']['createdDirs']    = $created_dirs;
		$this->st['backup']['index']          = $index_swapped;
		$this->st['swap']['finished']         = time();

		if ( $is_rb ) {
			$src = Shipcove_Jobs::get( $this->job['rollback_of'] );
			if ( $src ) {
				$sst                             = $src['state'];
				$sst['backup']['filesAvailable'] = false;
				Shipcove_Jobs::update(
					$src['id'],
					array(
						'state'          => $sst,
						'rolled_back_by' => $this->job['id'],
					)
				);
				Shipcove_Jobs::log( $src['id'], 'info', 'Rolled back by job ' . $this->job['id'] . '.' );
			}
		}
		$this->log( 'info', 'Switched ' . count( $dirs ) . ' folder(s) and ' . count( $pairs ) . ' table(s). The site is live on the new version.' );
		return true;
	}

	/**
	 * Undo whatever the swap journal says was done, newest first.
	 *
	 * @throws RuntimeException When some actions could not be undone.
	 */
	private function revert_swap() {
		$journal  = isset( $this->st['swap']['journal'] ) ? $this->st['swap']['journal'] : array();
		$tmp      = $this->st['tmpPrefix'];
		$old      = $this->st['oldPrefix'];
		$p        = $this->st['prodPrefix'];
		$problems = array();
		Shipcove_Maintenance::enable();
		foreach ( array_reverse( $journal ) as $entry ) {
			if ( 'db' === $entry[0] ) {
				// The rename is atomic: it happened if any old table exists.
				$pairs      = isset( $this->st['swap']['tables'] ) ? $this->st['swap']['tables'] : array();
				$old_exists = false;
				foreach ( $pairs as $pr ) {
					if ( $pr[1] && Shipcove_DB::table_exists( $old . $pr[0] ) ) {
						$old_exists = true;
						break;
					}
				}
				$new_only = ! $old_exists && $pairs && ! Shipcove_DB::table_exists( $tmp . $pairs[0][0] );
				if ( $old_exists || $new_only ) {
					$renames = array();
					foreach ( $pairs as $pr ) {
						if ( ! empty( $pr[2] ) ) {
							// A production table that was only moved aside (rollback).
							$renames[] = Shipcove_DB::ident( $old . $pr[0] ) . ' TO ' . Shipcove_DB::ident( $p . $pr[0] );
							continue;
						}
						$renames[] = Shipcove_DB::ident( $p . $pr[0] ) . ' TO ' . Shipcove_DB::ident( $tmp . $pr[0] );
						if ( $pr[1] ) {
							$renames[] = Shipcove_DB::ident( $old . $pr[0] ) . ' TO ' . Shipcove_DB::ident( $p . $pr[0] );
						}
					}
					Shipcove_DB::q( 'RENAME TABLE ' . implode( ', ', $renames ) );
					$this->log( 'info', 'Switched the database back.' );
				}
			} elseif ( 'move' === $entry[0] ) {
				list( , $from, $to ) = $entry;
				if ( file_exists( $to ) && ! file_exists( $from ) ) {
					if ( ! Shipcove_Storage::move( $to, $from ) ) {
						$problems[] = 'could not move ' . $to . ' back to ' . $from;
					}
				}
			}
		}
		if ( function_exists( 'opcache_reset' ) ) {
			@opcache_reset(); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		wp_cache_flush();
		Shipcove_Maintenance::disable();
		$this->st['swap']['reverted'] = time();
		if ( $problems ) {
			throw new RuntimeException( implode( '; ', $problems ) );
		}
	}

	/** Remove temporary tables and staging files of this job (not the backup). */
	private function discard_staging() {
		if ( ! empty( $this->st['tmpPrefix'] ) ) {
			foreach ( Shipcove_DB::tables_with_prefix( $this->st['tmpPrefix'] ) as $t ) {
				Shipcove_DB::q( 'DROP TABLE IF EXISTS ' . Shipcove_DB::ident( $t ) );
			}
		}
		if ( 'deploy' === $this->job['kind'] ) {
			Shipcove_Storage::rrmdir( $this->job_dir() );
			// A failed deploy never produced a usable backup.
			if ( empty( $this->st['backup']['available'] ) ) {
				Shipcove_Storage::rrmdir( Shipcove_Storage::backup_dir( $this->job['id'], false ) );
			}
		} elseif ( empty( $this->st['backup']['available'] ) ) {
			Shipcove_Storage::rrmdir( Shipcove_Storage::backup_dir( $this->job['id'], false ) );
			Shipcove_Storage::rrmdir( $this->job_dir() );
		}
	}

	/**
	 * Deletes the old tables and the job's files, prunes old backups and asks for
	 * a permalink rebuild.
	 *
	 * @return bool
	 */
	private function step_cleanup() {
		$this->progress( 0, 'Cleaning up.' );
		if ( ! empty( $this->st['oldPrefix'] ) ) {
			foreach ( Shipcove_DB::tables_with_prefix( $this->st['oldPrefix'] ) as $t ) {
				Shipcove_DB::q( 'DROP TABLE IF EXISTS ' . Shipcove_DB::ident( $t ) );
			}
		}
		foreach ( Shipcove_DB::tables_with_prefix( $this->st['tmpPrefix'] ) as $t ) {
			Shipcove_DB::q( 'DROP TABLE IF EXISTS ' . Shipcove_DB::ident( $t ) );
		}
		Shipcove_Storage::rrmdir( $this->job_dir() );
		self::prune( $this->job['id'] );
		// Permalinks: this request still runs the old site's code, so it cannot
		// build the new site's rules (they need its plugins and theme loaded).
		// Ask the next request for a full flush, as Settings → Permalinks →
		// Save Changes does, which also writes .htaccess where the server uses
		// it. The app's status call right after this job is that request.
		Shipcove_Permalinks::request_flush( $this->st['prodPrefix'] . 'options', $this->job['id'] );
		$this->log( 'info', 'Permalinks will be rebuilt by the next request to the site.' );
		return true;
	}

	/**
	 * Delete old backups beyond the retention count and leftovers of finished
	 * jobs.
	 *
	 * @param string $keep_id A job whose backup is kept whatever its age.
	 */
	public static function prune( $keep_id = '' ) {
		$keep = max( 1, (int) Shipcove_Util::config( 'KEEP_BACKUPS', 3 ) );
		$jobs = Shipcove_Jobs::all_with_status( array( 'completed' ) );
		// The job that is finishing now is not marked completed yet, but its
		// backup is the newest one, so it takes the first place.
		$n = '' !== $keep_id ? 1 : 0;
		foreach ( $jobs as $job ) { // Newest first.
			if ( empty( $job['state']['backup']['available'] ) || $job['id'] === $keep_id ) {
				continue;
			}
			++$n;
			if ( $n <= $keep ) {
				continue;
			}
			Shipcove_Storage::rrmdir( Shipcove_Storage::backup_dir( $job['id'], false ) );
			$st                             = $job['state'];
			$st['backup']['available']      = false;
			$st['backup']['filesAvailable'] = false;
			Shipcove_Jobs::update( $job['id'], array( 'state' => $st ) );
			Shipcove_Jobs::log( $job['id'], 'info', 'Backup deleted (retention: ' . $keep . ').' );
		}
		// Orphaned job folders (cancelled/failed/idle uploads).
		try {
			$root = Shipcove_Storage::data_dir() . '/jobs';
			foreach ( (array) @scandir( $root ) as $item ) { // phpcs:ignore WordPress.PHP.NoSilencedErrors
				if ( ! Shipcove_Util::is_id( $item ) || $item === $keep_id ) {
					continue;
				}
				$job = Shipcove_Jobs::get( $item );
				if ( ! $job || in_array( $job['status'], array( 'completed', 'failed', 'cancelled' ), true )
					|| ( in_array( $job['status'], array( 'uploading', 'exported' ), true ) && time() - $job['updated_at'] > DAY_IN_SECONDS ) ) {
					if ( $job && 'uploading' === $job['status'] ) {
						Shipcove_Jobs::cancel( $job, 'Upload abandoned for 24 hours; files deleted.' );
					} elseif ( $job && 'exported' === $job['status'] ) {
						Shipcove_Jobs::cancel( $job, 'Export not downloaded for 24 hours; files deleted.' );
					}
					Shipcove_Storage::rrmdir( $root . '/' . $item );
				}
			}
		} catch ( Throwable $e ) {
			unset( $e );
		}
	}
}
