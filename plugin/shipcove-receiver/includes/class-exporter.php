<?php
/**
 * Exports the live site for a WordPress Studio site to pull: a tar archive
 * with the database (already pointing at the Studio site's address and table
 * prefix) and the wp-content folders a publish would deploy. Read-only for the
 * live site: nothing in its database or files changes.
 *
 * Like a deployment it runs in time slices, one per POST /exports/{id}/run,
 * so it fits any host's PHP time limit. See docs/PROTOCOL.md §9.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

// The archive streams files of any size into Shipcove's data folder, so this
// uses PHP's file functions (see class-file-ops.php for why). Exception messages
// end up as plain text in the job log; nothing here prints them.
// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_fopen, WordPress.WP.AlternativeFunctions.file_system_operations_fclose, WordPress.WP.AlternativeFunctions.file_system_operations_fread, WordPress.WP.AlternativeFunctions.file_system_operations_fwrite, WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents, WordPress.Security.EscapeOutput.ExceptionNotEscaped

/**
 * Builds the export archive for one export job.
 */
class Shipcove_Exporter {

	const STEPS   = array( 'preflight', 'scan', 'dump', 'pack', 'finish' );
	const WEIGHTS = array(
		'preflight' => 1,
		'scan'      => 4,
		'dump'      => 30,
		'pack'      => 60,
		'finish'    => 5,
	);

	/** The archive's name in the job folder. */
	const ARCHIVE = 'export.tar';

	/** The most bytes one download request returns. */
	const MAX_CHUNK = 4194304;

	/**
	 * The job.
	 *
	 * @var array
	 */
	private $job;

	/**
	 * The job's state.
	 *
	 * @var array
	 */
	private $st;

	/**
	 * When this slice must stop.
	 *
	 * @var float
	 */
	private $deadline;

	/**
	 * When the state was last saved.
	 *
	 * @var float
	 */
	private $last_save = 0;

	/**
	 * Sets up a run of one export job.
	 *
	 * @param array $job The job.
	 */
	private function __construct( array $job ) {
		$this->job = $job;
		$this->st  = $job['state'];
	}

	/**
	 * Runs one slice of an export job.
	 *
	 * @param string $id The job id.
	 * @return array [http status, response body]
	 */
	public static function drive( $id ) {
		$job = Shipcove_Jobs::get( $id );
		if ( ! $job || 'export' !== $job['kind'] ) {
			return array( 404, new WP_Error( 'shipcove_not_found', 'No such export.', array( 'status' => 404 ) ) );
		}
		if ( 'exporting' !== $job['status'] ) {
			return array( 200, self::response( $job ) );
		}
		$lock = (int) Shipcove_DB::value( "SELECT GET_LOCK('" . Shipcove_Runner::lock_name() . "', 0)" );
		if ( 1 !== $lock ) {
			$body         = self::response( $job );
			$body['busy'] = true;
			return array( 202, $body );
		}
		try {
			$run = new self( $job );
			$run->run();
			return array( 200, self::response( Shipcove_Jobs::get( $id ) ) );
		} finally {
			Shipcove_DB::q( "SELECT RELEASE_LOCK('" . Shipcove_Runner::lock_name() . "')" );
		}
	}

	/**
	 * An export job as the run and show endpoints return it.
	 *
	 * @param array $job The job.
	 * @return array
	 */
	public static function response( array $job ) {
		$st  = $job['state'];
		$out = array(
			'id'        => $job['id'],
			'kind'      => 'export',
			'status'    => $job['status'],
			'step'      => $job['step'],
			'progress'  => round( (float) $job['progress'], 4 ),
			'done'      => in_array( $job['status'], array( 'exported', 'completed', 'failed', 'cancelled' ), true ),
			'message'   => $job['message'],
			'lastLogId' => Shipcove_Jobs::last_log_id( $job['id'] ),
			'error'     => $job['error'] ? $job['error'] : null,
			'createdAt' => Shipcove_Util::iso( $job['created_at'] ),
			'sourceUrl' => $job['source_url'],
			'targetUrl' => $job['target_url'],
			'warnings'  => isset( $st['warnings'] ) ? array_values( array_slice( (array) $st['warnings'], 0, 200 ) ) : array(),
		);
		if ( isset( $st['result'] ) && is_array( $st['result'] ) ) {
			$out['archive'] = $st['result'];
		}
		return $out;
	}

	/**
	 * Reads part of a finished archive.
	 *
	 * @param array $job    The job.
	 * @param int   $offset Where to start.
	 * @param int   $length How many bytes, at most MAX_CHUNK.
	 * @return array|WP_Error offset, length, sha256 and the bytes as base64.
	 */
	public static function read_chunk( array $job, $offset, $length ) {
		if ( 'exported' !== $job['status'] ) {
			return new WP_Error( 'shipcove_bad_state', 'The export is "' . $job['status'] . '", not ready to download.', array( 'status' => 409 ) );
		}
		$file  = Shipcove_Storage::job_dir( $job['id'], false ) . '/' . self::ARCHIVE;
		$total = (int) $job['total_size'];
		if ( ! is_file( $file ) || filesize( $file ) !== $total ) {
			return new WP_Error( 'shipcove_export_gone', 'The export file is no longer on the server. Pull again.', array( 'status' => 410 ) );
		}
		$offset = max( 0, (int) $offset );
		$length = max( 1, min( self::MAX_CHUNK, (int) $length ) );
		if ( $offset > $total ) {
			return new WP_Error( 'shipcove_bad_request', 'offset is past the end of the export.', array( 'status' => 400 ) );
		}
		$length = min( $length, $total - $offset );
		$fh     = fopen( $file, 'rb' );
		if ( ! $fh ) {
			return new WP_Error( 'shipcove_export_gone', 'The export file cannot be read.', array( 'status' => 500 ) );
		}
		fseek( $fh, $offset );
		$data = '';
		$have = 0;
		while ( $have < $length && ! feof( $fh ) ) {
			$part = fread( $fh, $length - $have );
			if ( false === $part || '' === $part ) {
				break;
			}
			$data .= $part;
			$have += strlen( $part );
		}
		fclose( $fh );
		Shipcove_Jobs::update( $job['id'], array( 'message' => 'Downloading the export.' ) );
		return array(
			'offset' => $offset,
			'length' => strlen( $data ),
			'total'  => $total,
			'sha256' => hash( 'sha256', $data ),
			'data'   => base64_encode( $data ), // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.obfuscation_base64_encode -- Binary data in a JSON response.
		);
	}

	// Running.

	/**
	 * Runs steps until the job ends or the slice is out of time.
	 */
	private function run() {
		@ignore_user_abort( true ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		$seconds = Shipcove_Runner::step_seconds();
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( $seconds + 60 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, Squiz.PHP.DiscouragedFunctions.Discouraged -- A long step needs more time, for this request only.
		}
		$this->deadline = microtime( true ) + $seconds;
		if ( ! isset( $this->st['si'] ) ) {
			$this->st['si'] = 0;
			$this->log( 'info', 'Export started.' );
		}
		$count = count( self::STEPS );
		while ( $this->st['si'] < $count ) {
			$step              = self::STEPS[ $this->st['si'] ];
			$this->job['step'] = $step;
			try {
				$done = $this->{'step_' . $step}();
			} catch ( Throwable $e ) {
				$this->fail( $e );
				return;
			}
			if ( $done ) {
				$this->log( 'info', 'Step "' . $step . '" finished.' );
				++$this->st['si'];
				$this->st['sub'] = array();
				$this->progress( 0 );
				if ( $this->st['si'] >= $count ) {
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
	 * Sets the job's progress from how far the current step is.
	 *
	 * @param float       $fraction How far the current step is, 0 to 1.
	 * @param string|null $message  A message, or null to keep the current one.
	 */
	private function progress( $fraction, $message = null ) {
		$total = array_sum( self::WEIGHTS );
		$done  = 0;
		foreach ( self::STEPS as $k => $s ) {
			if ( $k < $this->st['si'] ) {
				$done += self::WEIGHTS[ $s ];
			} elseif ( $k === $this->st['si'] ) {
				$done += self::WEIGHTS[ $s ] * max( 0, min( 1, $fraction ) );
			}
		}
		$this->job['progress'] = $done / $total;
		if ( null !== $message ) {
			$this->job['message'] = $message;
		}
	}

	/**
	 * Saves the state, at most once a second unless forced.
	 *
	 * @param bool $force Save now.
	 */
	private function save( $force = false ) {
		if ( ! $force && microtime( true ) - $this->last_save < 1.0 ) {
			return;
		}
		$this->last_save = microtime( true );
		Shipcove_Jobs::update(
			$this->job['id'],
			array(
				'step'     => $this->job['step'],
				'progress' => $this->job['progress'],
				'message'  => $this->job['message'],
				'state'    => $this->st,
			)
		);
	}

	/**
	 * Marks the export ready to download.
	 */
	private function complete() {
		Shipcove_Jobs::update(
			$this->job['id'],
			array(
				'status'     => 'exported',
				'progress'   => 1,
				'message'    => 'Export ready to download.',
				'state'      => $this->st,
				'total_size' => (int) $this->st['result']['bytes'],
			)
		);
		$this->log( 'info', 'Export ready: ' . Shipcove_Util::human_bytes( $this->st['result']['bytes'] ) . '.' );
	}

	/**
	 * Ends the export after an error and deletes what it wrote. The live site
	 * was never changed.
	 *
	 * @param Throwable $e The error.
	 */
	private function fail( Throwable $e ) {
		$this->log( 'error', $e->getMessage() );
		try {
			Shipcove_Storage::rrmdir( Shipcove_Storage::job_dir( $this->job['id'], false ) );
		} catch ( Throwable $e2 ) {
			unset( $e2 );
		}
		Shipcove_Jobs::update(
			$this->job['id'],
			array(
				'status'      => 'failed',
				'message'     => 'The export failed. Nothing on the live site was changed.',
				'error'       => substr( $e->getMessage(), 0, 4000 ),
				'state'       => $this->st,
				'finished_at' => time(),
			)
		);
	}

	/**
	 * A file in the job's folder.
	 *
	 * @param string $name The file name.
	 * @return string
	 */
	private function path( $name ) {
		return Shipcove_Storage::job_dir( $this->job['id'] ) . '/' . $name;
	}

	// Steps.

	/**
	 * Reads the live site's address and table prefix, and checks the request.
	 *
	 * @return bool
	 * @throws RuntimeException When the export can't be made here.
	 */
	private function step_preflight() {
		$this->progress( 0, 'Checking the live site.' );
		if ( is_multisite() ) {
			throw new RuntimeException( 'WordPress Multisite is not supported.' );
		}
		$live = Shipcove_Util::normalize_url( (string) Shipcove_Rest::prod_option( 'home' ) );
		if ( ! $live ) {
			throw new RuntimeException( 'Cannot read the live site\'s home URL.' );
		}
		$this->st['liveUrl']    = $live;
		$this->st['livePrefix'] = Shipcove_DB::prefix();
		Shipcove_Jobs::update( $this->job['id'], array( 'source_url' => $live ) );
		$this->log( 'info', 'Exporting ' . $live . ' (table prefix ' . $this->st['livePrefix'] . ') for ' . $this->job['target_url'] . ' (table prefix ' . $this->st['localPrefix'] . ').' );
		return true;
	}

	/**
	 * Lists the wp-content files to export, the same ones a publish deploys.
	 *
	 * @return bool
	 * @throws RuntimeException When a folder or file cannot be read or there is not enough disk space.
	 */
	private function step_scan() {
		$sub     = isset( $this->st['sub'] ) && is_array( $this->st['sub'] ) ? $this->st['sub'] : array();
		$list    = $this->path( 'files.txt' );
		$content = untrailingslashit( WP_CONTENT_DIR );
		if ( ! isset( $sub['stack'] ) ) {
			$sub = array(
				'stack'   => array(),
				'files'   => 0,
				'bytes'   => 0,
				'links'   => 0,
				'skipped' => 0,
				'dirs'    => array(),
			);
			foreach ( Shipcove_Package_Validator::MANAGED_DIRS as $dir ) {
				if ( 'uploads' === $dir && empty( $this->st['uploads'] ) ) {
					continue;
				}
				$full = $content . '/' . $dir;
				if ( is_dir( $full ) && ! is_link( $full ) ) {
					$sub['stack'][] = $dir;
					$sub['dirs'][]  = $dir;
				}
			}
			file_put_contents( $list, '' );
		}
		$receiver = Shipcove_Runner::receiver_dirname();
		$fh       = fopen( $list, 'ab' );
		if ( ! $fh ) {
			throw new RuntimeException( 'Cannot write the file list.' );
		}
		try {
			while ( $sub['stack'] ) {
				if ( ! $this->has_time() ) {
					break;
				}
				$rel     = array_pop( $sub['stack'] );
				$entries = @scandir( $content . '/' . $rel ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
				if ( false === $entries ) {
					throw new RuntimeException( 'Cannot read the folder wp-content/' . $rel . '.' );
				}
				$lines = '';
				foreach ( $entries as $name ) {
					if ( '.' === $name || '..' === $name ) {
						continue;
					}
					$child = $rel . '/' . $name;
					$full  = $content . '/' . $child;
					if ( is_link( $full ) ) {
						++$sub['links'];
						continue;
					}
					if ( is_dir( $full ) ) {
						list( $action ) = Shipcove_Package_Validator::classify( 'wp-content/' . $child . '/', $receiver );
						if ( 'dir' === $action ) {
							$sub['stack'][] = $child;
						}
						continue;
					}
					if ( ! is_file( $full ) ) {
						continue;
					}
					list( $action ) = Shipcove_Package_Validator::classify( 'wp-content/' . $child, $receiver );
					if ( 'deploy' !== $action ) {
						++$sub['skipped'];
						continue;
					}
					if ( false !== strpos( $child, "\n" ) ) {
						++$sub['skipped'];
						continue;
					}
					$lines .= $child . "\n";
					++$sub['files'];
					$sub['bytes'] += (int) filesize( $full );
				}
				if ( '' !== $lines && fwrite( $fh, $lines ) !== strlen( $lines ) ) {
					throw new RuntimeException( 'Writing the file list failed (disk full?).' );
				}
			}
		} finally {
			fclose( $fh );
		}
		$this->st['sub'] = $sub;
		$this->progress( $sub['stack'] ? 0.5 : 1, 'Finding files (' . $sub['files'] . ' so far).' );
		if ( $sub['stack'] ) {
			return false;
		}
		if ( $sub['links'] ) {
			$this->warn( 'Left out ' . $sub['links'] . ' symbolic link(s) in wp-content; links are never exported.' );
		}
		$this->st['scan'] = array(
			'files' => $sub['files'],
			'bytes' => $sub['bytes'],
			'dirs'  => $sub['dirs'],
		);
		$this->log( 'info', 'Found ' . $sub['files'] . ' files (' . Shipcove_Util::human_bytes( $sub['bytes'] ) . ') in ' . ( $sub['dirs'] ? implode( ', ', $sub['dirs'] ) : 'no folders' ) . ( $sub['skipped'] ? '; left out ' . $sub['skipped'] . ' that a publish would not deploy either' : '' ) . '.' );

		// Room for the database dump, the archive and a little to spare.
		$db_size = (int) Shipcove_DB::value(
			'SELECT COALESCE(SUM(data_length),0) FROM information_schema.TABLES WHERE table_schema = ' . Shipcove_DB::quote( DB_NAME )
			. " AND table_name LIKE '" . Shipcove_DB::esc( Shipcove_DB::like_prefix( $this->st['livePrefix'] ) ) . "'"
		);
		$need    = (int) ( ( $sub['bytes'] + $db_size * 2.2 ) * 1.1 );
		$free    = Shipcove_Storage::disk_free();
		if ( null !== $free && $free < $need ) {
			throw new RuntimeException( 'Not enough disk space for the export: about ' . Shipcove_Util::human_bytes( $need ) . ' needed, ' . Shipcove_Util::human_bytes( $free ) . ' free.' );
		}
		return true;
	}

	/**
	 * The live tables to export: the site's own, not Shipcove's, not a
	 * staging copy.
	 *
	 * @return string[]
	 */
	private function tables() {
		$p   = $this->st['livePrefix'];
		$out = array();
		foreach ( Shipcove_DB::tables_with_prefix( $p ) as $t ) {
			$suffix = substr( $t, strlen( $p ) );
			if ( in_array( $suffix, Shipcove_DB::OWN_TABLES, true ) ) {
				continue;
			}
			if ( preg_match( '/^wp[to][0-9a-z]{6}_/', $t ) && ! preg_match( '/^wp[to][0-9a-z]{6}_/', $p ) ) {
				continue;
			}
			$out[] = $t;
		}
		return $out;
	}

	/**
	 * Dumps the live database for the Studio site: tables renamed to its
	 * prefix, the live address replaced by its address, and Shipcove's own
	 * settings and the receiver plugin left out.
	 *
	 * @return bool
	 */
	private function step_dump() {
		$file  = $this->path( 'database.sql' );
		$sub   = isset( $this->st['sub'] ) && is_array( $this->st['sub'] ) ? $this->st['sub'] : array();
		$live  = $this->st['livePrefix'];
		$local = $this->st['localPrefix'];
		if ( ! isset( $sub['tables'] ) ) {
			$tables = $this->tables();
			$names  = array();
			foreach ( $tables as $t ) {
				$names[ $t ] = $local . substr( $t, strlen( $live ) );
			}
			$sub = Shipcove_SQL_Dumper::start(
				$file,
				$tables,
				'utf8mb4',
				array(
					'names' => $names,
					'plain' => true,
				)
			);
			$this->log( 'info', 'Exporting ' . count( $tables ) . ' tables.' );
		}
		Shipcove_DB::q( 'SET NAMES utf8mb4' );
		$transform       = self::transform( $live, $local, $this->st['liveUrl'], $this->job['target_url'], Shipcove_Runner::receiver_basename() );
		$self            = $this;
		$done            = Shipcove_SQL_Dumper::step(
			$file,
			$sub,
			function () use ( $self ) {
				return $self->has_time();
			},
			$transform
		);
		$this->st['sub'] = $sub;
		$this->progress( $sub['ti'] / max( 1, count( $sub['tables'] ) ), 'Exporting the database (' . $sub['rows'] . ' rows so far).' );
		if ( $done ) {
			$this->st['dump'] = array(
				'tables' => count( $sub['tables'] ),
				'bytes'  => $sub['bytes'],
			);
			$this->log( 'info', 'Exported ' . count( $sub['tables'] ) . ' tables (' . Shipcove_Util::human_bytes( $sub['bytes'] ) . ').' );
		}
		return $done;
	}

	/**
	 * The row changes an export makes, as a function for the dumper. Static
	 * and free of WordPress calls, so it can be unit-tested.
	 *
	 * @param string $live      The live table prefix.
	 * @param string $local     The Studio site's table prefix.
	 * @param string $live_url  The live site's address.
	 * @param string $local_url The Studio site's address.
	 * @param string $receiver  The receiver plugin's basename.
	 * @return callable
	 */
	public static function transform( $live, $local, $live_url, $local_url, $receiver ) {
		$sr = Shipcove_Util::normalize_url( $live_url ) === Shipcove_Util::normalize_url( $local_url ) ? null : new Shipcove_Search_Replace( $live_url, $local_url );
		return function ( $table, array $names, array $row ) use ( $live, $local, $local_url, $receiver, $sr ) {
			$suffix = substr( $table, strlen( $live ) );
			$col    = array_flip( $names );
			if ( 'options' === $suffix && isset( $col['option_name'], $col['option_value'] ) ) {
				$name = (string) $row[ $col['option_name'] ];
				if ( 0 === strpos( $name, 'shipcove_' ) || 0 === strpos( $name, 'wpship_' ) || 'rewrite_rules' === $name ) {
					return null;
				}
				if ( $live . 'user_roles' === $name ) {
					$row[ $col['option_name'] ] = $local . 'user_roles';
				}
				if ( 'siteurl' === $name || 'home' === $name ) {
					$row[ $col['option_value'] ] = $local_url;
					return $row;
				}
				if ( 'active_plugins' === $name ) {
					$plugins = @unserialize( (string) $row[ $col['option_value'] ], array( 'allowed_classes' => false ) ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, WordPress.PHP.DiscouragedPHPFunctions.serialize_unserialize -- The site's own option; no classes allowed.
					if ( is_array( $plugins ) ) {
						$plugins                     = array_values(
							array_filter(
								$plugins,
								function ( $p ) use ( $receiver ) {
									return is_string( $p ) && $p !== $receiver && 0 !== strpos( $p, 'wpship-receiver/' ) && 0 !== strpos( $p, 'shipcove-receiver/' );
								}
							)
						);
						$row[ $col['option_value'] ] = serialize( $plugins ); // phpcs:ignore WordPress.PHP.DiscouragedPHPFunctions.serialize_serialize -- Same format WordPress stores options in.
					}
					return $row;
				}
			}
			if ( 'usermeta' === $suffix && isset( $col['meta_key'] ) && $live !== $local ) {
				$key = (string) $row[ $col['meta_key'] ];
				if ( 0 === strpos( $key, $live ) ) {
					$row[ $col['meta_key'] ] = $local . substr( $key, strlen( $live ) );
				}
			}
			if ( $sr ) {
				foreach ( $row as $k => $v ) {
					if ( is_string( $v ) && $sr->might_match( $v ) ) {
						$row[ $k ] = $sr->replace( $v );
					}
				}
			}
			return $row;
		};
	}

	/**
	 * Writes the archive: database.sql first, then every listed file, each
	 * hashed as it goes in.
	 *
	 * @return bool
	 * @throws RuntimeException When a file can't be read or the archive can't be written.
	 */
	private function step_pack() {
		$tar  = $this->path( self::ARCHIVE );
		$sums = $this->path( 'checksums.txt' );
		$sub  = isset( $this->st['sub'] ) && is_array( $this->st['sub'] ) ? $this->st['sub'] : array();
		if ( ! isset( $sub['fi'] ) ) {
			file_put_contents( $tar, '' );
			file_put_contents( $sums, '' );
			$sub = array(
				'fi'    => -1, // -1 is database.sql; then the lines of files.txt.
				'off'   => 0,
				'tar'   => 0,
				'sums'  => 0,
				'files' => 0,
				'bytes' => 0,
			);
		}
		// Discard anything a crashed slice wrote after the last saved point.
		foreach ( array(
			$tar  => 'tar',
			$sums => 'sums',
		) as $file => $key ) {
			clearstatcache( true, $file );
			if ( filesize( $file ) > $sub[ $key ] ) {
				$h = fopen( $file, 'r+b' );
				ftruncate( $h, $sub[ $key ] );
				fclose( $h );
			}
		}
		$list  = new SplFileObject( $this->path( 'files.txt' ), 'rb' );
		$out   = fopen( $tar, 'ab' );
		$sumfh = fopen( $sums, 'ab' );
		if ( ! $out || ! $sumfh ) {
			throw new RuntimeException( 'Cannot write the export archive.' );
		}
		$content = untrailingslashit( WP_CONTENT_DIR );
		$total   = max( 1, (int) $this->st['scan']['files'] );
		try {
			while ( $this->has_time() ) {
				if ( -1 === $sub['fi'] ) {
					$rel  = 'database.sql';
					$full = $this->path( 'database.sql' );
				} else {
					$list->seek( $sub['fi'] );
					if ( $list->eof() && '' === trim( (string) $list->current() ) ) {
						break;
					}
					$rel = rtrim( (string) $list->current(), "\n" );
					if ( '' === $rel ) {
						break;
					}
					$full = $content . '/' . $rel;
					$rel  = 'wp-content/' . $rel;
				}
				if ( 0 === $sub['off'] ) {
					if ( is_link( $full ) || ! is_file( $full ) ) {
						$this->warn( 'Left out ' . $rel . ': it was removed or replaced by a link during the export.' );
						$this->next_file( $sub );
						continue;
					}
					clearstatcache( true, $full );
					$sub['size'] = (int) filesize( $full );
					$sub['sha']  = hash_file( 'sha256', $full );
					$this->append( $out, $sub, Shipcove_Tar::file_header( $rel, $sub['size'], (int) filemtime( $full ) ) );
				}
				$in = fopen( $full, 'rb' );
				if ( ! $in ) {
					throw new RuntimeException( 'Cannot read ' . $rel . '.' );
				}
				fseek( $in, $sub['off'] );
				while ( $sub['off'] < $sub['size'] && $this->has_time() ) {
					$buf = fread( $in, (int) min( 1048576, $sub['size'] - $sub['off'] ) );
					if ( false === $buf || '' === $buf ) {
						fclose( $in );
						throw new RuntimeException( $rel . ' got shorter while it was exported. Pull again.' );
					}
					$this->append( $out, $sub, $buf );
					$sub['off'] += strlen( $buf );
				}
				fclose( $in );
				if ( $sub['off'] < $sub['size'] ) {
					break; // Out of time in the middle of a large file.
				}
				$this->append( $out, $sub, Shipcove_Tar::padding( $sub['size'] ) );
				$line = $sub['sha'] . '  ' . $rel . "\n";
				if ( fwrite( $sumfh, $line ) !== strlen( $line ) ) {
					throw new RuntimeException( 'Writing the checksums failed (disk full?).' );
				}
				$sub['sums'] += strlen( $line );
				if ( -1 !== $sub['fi'] ) {
					++$sub['files'];
					$sub['bytes'] += $sub['size'];
				}
				$this->next_file( $sub );
				$this->st['sub'] = $sub;
				$this->save();
			}
		} finally {
			fclose( $out );
			fclose( $sumfh );
		}
		$this->st['sub'] = $sub;
		$this->progress( max( 0, $sub['fi'] ) / $total, 'Packing files (' . $sub['files'] . ' of ' . $total . ').' );
		$list->seek( max( 0, $sub['fi'] ) );
		$done = -1 !== $sub['fi'] && 0 === $sub['off'] && '' === rtrim( (string) $list->current(), "\n" );
		if ( $done ) {
			$this->st['pack'] = array(
				'files' => $sub['files'],
				'bytes' => $sub['bytes'],
				'tar'   => $sub['tar'],
			);
			$this->log( 'info', 'Packed ' . $sub['files'] . ' files and the database.' );
		}
		return $done;
	}

	/**
	 * Moves the pack cursor to the next file.
	 *
	 * @param array $sub The pack state.
	 */
	private function next_file( array &$sub ) {
		++$sub['fi'];
		$sub['off'] = 0;
		unset( $sub['size'], $sub['sha'] );
	}

	/**
	 * Appends to the archive and records its new end.
	 *
	 * @param resource $out  The open archive.
	 * @param array    $sub  The pack state.
	 * @param string   $data What to write.
	 * @throws RuntimeException When the write fails.
	 */
	private function append( $out, array &$sub, $data ) {
		if ( '' === $data ) {
			return;
		}
		if ( fwrite( $out, $data ) !== strlen( $data ) ) {
			throw new RuntimeException( 'Writing the export archive failed (disk full?).' );
		}
		$sub['tar'] += strlen( $data );
	}

	/**
	 * Ends the archive with checksums.sha256 and manifest.json, and deletes
	 * the working files.
	 *
	 * @return bool
	 * @throws RuntimeException When the archive can't be finished.
	 */
	private function step_finish() {
		global $wp_version;
		$tar      = $this->path( self::ARCHIVE );
		$sums     = (string) file_get_contents( $this->path( 'checksums.txt' ) ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents -- A file in Shipcove's own data folder.
		$manifest = array(
			'schemaVersion'   => 1,
			'kind'            => 'export',
			'generator'       => 'shipcove-receiver/' . SHIPCOVE_RECEIVER_VERSION,
			'createdAt'       => gmdate( 'Y-m-d\TH:i:s\Z' ),
			'sourceUrl'       => $this->st['liveUrl'],
			'targetUrl'       => $this->job['target_url'],
			'tablePrefix'     => $this->st['localPrefix'],
			'sourcePrefix'    => $this->st['livePrefix'],
			'wpVersion'       => (string) $wp_version,
			'phpVersion'      => PHP_VERSION,
			'dirs'            => $this->st['scan']['dirs'],
			'files'           => array(
				'count' => $this->st['pack']['files'],
				'bytes' => $this->st['pack']['bytes'],
			),
			'db'              => array(
				'file'   => 'database.sql',
				'tables' => $this->st['dump']['tables'],
				'bytes'  => $this->st['dump']['bytes'],
			),
			'checksums'       => 'checksums.sha256',
			'checksumsSha256' => hash( 'sha256', $sums ),
		);
		$json     = wp_json_encode( $manifest, JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES ) . "\n";
		$tail     = Shipcove_Tar::file_header( 'checksums.sha256', strlen( $sums ), time() ) . $sums . Shipcove_Tar::padding( strlen( $sums ) )
			. Shipcove_Tar::file_header( 'manifest.json', strlen( $json ), time() ) . $json . Shipcove_Tar::padding( strlen( $json ) )
			. Shipcove_Tar::end();
		clearstatcache( true, $tar );
		if ( filesize( $tar ) > $this->st['pack']['tar'] ) {
			$h = fopen( $tar, 'r+b' );
			ftruncate( $h, $this->st['pack']['tar'] );
			fclose( $h );
		}
		if ( false === file_put_contents( $tar, $tail, FILE_APPEND ) ) {
			throw new RuntimeException( 'Writing the export archive failed (disk full?).' );
		}
		clearstatcache( true, $tar );
		foreach ( array( 'database.sql', 'files.txt', 'checksums.txt' ) as $name ) {
			wp_delete_file( $this->path( $name ) );
		}
		$this->st['result'] = array(
			'bytes'           => (int) filesize( $tar ),
			'checksumsSha256' => $manifest['checksumsSha256'],
			'files'           => $manifest['files']['count'],
			'filesBytes'      => $manifest['files']['bytes'],
			'tables'          => $manifest['db']['tables'],
			'dbBytes'         => $manifest['db']['bytes'],
			'dirs'            => $manifest['dirs'],
		);
		return true;
	}
}
