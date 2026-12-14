<?php
/**
 * REST routes under /wpship/v1. Every route is HMAC-authenticated.
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class WPShip_REST {

	const NS            = 'wpship/v1';
	const MAX_JSON_BODY = 2097152;

	public static function register() {
		$auth = array( 'WPShip_Auth', 'check' );
		$id   = '(?P<id>[0-9a-z]{26})';

		register_rest_route(
			self::NS,
			'/status',
			array(
				'methods'             => 'GET',
				'callback'            => array( __CLASS__, 'status' ),
				'permission_callback' => $auth,
			)
		);
		register_rest_route(
			self::NS,
			'/deployments',
			array(
				array(
					'methods'             => 'POST',
					'callback'            => array( __CLASS__, 'create' ),
					'permission_callback' => $auth,
				),
				array(
					'methods'             => 'GET',
					'callback'            => array( __CLASS__, 'index' ),
					'permission_callback' => $auth,
				),
			)
		);
		register_rest_route(
			self::NS,
			'/deployments/' . $id,
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( __CLASS__, 'show' ),
					'permission_callback' => $auth,
				),
				array(
					'methods'             => 'DELETE',
					'callback'            => array( __CLASS__, 'cancel' ),
					'permission_callback' => $auth,
				),
			)
		);
		register_rest_route(
			self::NS,
			'/deployments/' . $id . '/chunks/(?P<n>\d{1,7})',
			array(
				'methods'             => array( 'PUT', 'POST' ),
				'callback'            => array( __CLASS__, 'chunk' ),
				'permission_callback' => $auth,
			)
		);
		foreach ( array( 'finalize', 'apply', 'rollback' ) as $action ) {
			register_rest_route(
				self::NS,
				'/deployments/' . $id . '/' . $action,
				array(
					'methods'             => 'POST',
					'callback'            => array( __CLASS__, $action ),
					'permission_callback' => $auth,
				)
			);
		}
	}

	private static function error( $code, $message, $status, array $data = array() ) {
		return new WP_Error( $code, $message, array_merge( array( 'status' => $status ), $data ) );
	}

	private static function json_body( WP_REST_Request $request ) {
		$raw = (string) $request->get_body();
		if ( strlen( $raw ) > self::MAX_JSON_BODY ) {
			return self::error( 'wpship_too_large', 'Request body too large.', 413 );
		}
		if ( '' === trim( $raw ) ) {
			return array();
		}
		$data = json_decode( $raw, true );
		if ( ! is_array( $data ) ) {
			return self::error( 'wpship_bad_request', 'The body must be a JSON object.', 400 );
		}
		return $data;
	}

	private static function job_or_error( WP_REST_Request $request ) {
		$job = WPShip_Jobs::get( $request['id'] );
		return $job ? $job : self::error( 'wpship_not_found', 'No such deployment.', 404 );
	}

	public static function limits() {
		$post  = WPShip_Util::ini_bytes( ini_get( 'post_max_size' ) );
		$chunk = defined( 'WPSHIP_CHUNK_BYTES' ) ? (int) WPSHIP_CHUNK_BYTES : min( 8388608, $post > 0 ? (int) ( $post / 2 ) : 8388608 );
		$chunk = max( 262144, $chunk );
		return array(
			'chunkSize'            => $chunk,
			'maxPackageBytes'      => defined( 'WPSHIP_MAX_PACKAGE_BYTES' ) ? (int) WPSHIP_MAX_PACKAGE_BYTES : 2147483648,
			'maxUncompressedBytes' => defined( 'WPSHIP_MAX_UNCOMPRESSED_BYTES' ) ? (int) WPSHIP_MAX_UNCOMPRESSED_BYTES : 8589934592,
			'maxEntries'           => defined( 'WPSHIP_MAX_ENTRIES' ) ? (int) WPSHIP_MAX_ENTRIES : 200000,
			'maxSqlStatementBytes' => WPShip_Runner::max_statement(),
			'stepSeconds'          => WPShip_Runner::step_seconds(),
			'php'                  => array(
				'upload_max_filesize' => (string) ini_get( 'upload_max_filesize' ),
				'post_max_size'       => (string) ini_get( 'post_max_size' ),
				'memory_limit'        => (string) ini_get( 'memory_limit' ),
				'max_execution_time'  => (int) ini_get( 'max_execution_time' ),
			),
		);
	}

	public static function status( WP_REST_Request $request ) {
		global $wp_version;
		$active = WPShip_Jobs::active();
		$db     = WPShip_DB::server_info();
		$caps   = array( 'chunked-upload', 'rollback', 'preserve-users', 'put-or-post-chunks' );
		$prob   = array();
		if ( ! class_exists( 'ZipArchive' ) ) {
			$prob[] = 'The PHP zip extension is missing.';
		}
		if ( is_multisite() ) {
			$prob[] = 'Multisite is not supported.';
		}
		return rest_ensure_response(
			array(
				'plugin'        => 'wpship-receiver',
				'pluginVersion' => WPSHIP_RECEIVER_VERSION,
				'protocol'      => WPSHIP_PROTOCOL,
				'siteUrl'       => WPShip_Util::normalize_url( home_url() ),
				'wpVersion'     => $wp_version,
				'phpVersion'    => PHP_VERSION,
				'db'            => array(
					'server'  => $db['server'],
					'version' => $db['version'],
					'charset' => defined( 'DB_CHARSET' ) ? DB_CHARSET : '',
				),
				'https'         => is_ssl(),
				'limits'        => self::limits(),
				'diskFreeBytes' => WPShip_Storage::disk_free(),
				'activeJob'     => $active ? array(
					'id'     => $active['id'],
					'kind'   => $active['kind'],
					'status' => $active['status'],
				) : null,
				'maintenance'   => WPShip_Maintenance::is_on(),
				'capabilities'  => $caps,
				'problems'      => $prob,
			)
		);
	}

	public static function create( WP_REST_Request $request ) {
		$body = self::json_body( $request );
		if ( is_wp_error( $body ) ) {
			return $body;
		}
		if ( ! class_exists( 'ZipArchive' ) ) {
			return self::error( 'wpship_unsupported', 'The PHP zip extension (ZipArchive) is required on the server.', 500 );
		}
		if ( is_multisite() ) {
			return self::error( 'wpship_unsupported', 'WordPress Multisite is not supported.', 400 );
		}
		$limits   = self::limits();
		$manifest = isset( $body['manifest'] ) ? $body['manifest'] : null;
		$problems = WPShip_Package_Validator::validate_manifest( $manifest );
		if ( $problems ) {
			return self::error( 'wpship_bad_manifest', 'Invalid manifest: ' . implode( '; ', $problems ), 400, array( 'problems' => $problems ) );
		}
		$size = isset( $body['totalSize'] ) ? $body['totalSize'] : null;
		if ( ! is_int( $size ) || $size <= 0 ) {
			return self::error( 'wpship_bad_request', 'totalSize must be a positive integer.', 400 );
		}
		if ( $size > $limits['maxPackageBytes'] ) {
			return self::error( 'wpship_too_large', 'The package is larger than the server limit of ' . WPShip_Util::human_bytes( $limits['maxPackageBytes'] ) . '.', 413 );
		}
		$sha = isset( $body['sha256'] ) ? $body['sha256'] : null;
		if ( ! WPShip_Util::is_sha256( $sha ) ) {
			return self::error( 'wpship_bad_request', 'sha256 must be a lowercase hex SHA-256.', 400 );
		}
		$options = array( 'preserveUsers' => false );
		if ( isset( $body['options'] ) ) {
			if ( ! is_array( $body['options'] ) ) {
				return self::error( 'wpship_bad_request', 'options must be an object.', 400 );
			}
			if ( isset( $body['options']['preserveUsers'] ) ) {
				if ( ! is_bool( $body['options']['preserveUsers'] ) ) {
					return self::error( 'wpship_bad_request', 'options.preserveUsers must be true or false.', 400 );
				}
				$options['preserveUsers'] = $body['options']['preserveUsers'];
			}
		}
		$active = WPShip_Jobs::active();
		if ( $active ) {
			return self::error( 'wpship_busy', 'Another deployment is in progress (' . $active['status'] . ').', 409, array( 'activeJob' => $active['id'] ) );
		}
		$free = WPShip_Storage::disk_free();
		if ( null !== $free && $free < $size * 2 ) {
			return self::error( 'wpship_disk_full', 'Not enough free disk space on the server for this package.', 507 );
		}
		$chunk = $limits['chunkSize'];
		$job   = WPShip_Jobs::create(
			array(
				'kind'         => 'deploy',
				'status'       => 'uploading',
				'key_id'       => (string) WPShip_Auth::$key_id,
				'total_size'   => $size,
				'sha256'       => $sha,
				'chunk_size'   => $chunk,
				'total_chunks' => (int) ceil( $size / $chunk ),
				'source_url'   => WPShip_Util::normalize_url( $manifest['sourceUrl'] ),
				'target_url'   => (string) WPShip_Util::normalize_url( home_url() ),
				'manifest'     => $manifest,
				'state'        => array( 'options' => $options ),
				'message'      => 'Waiting for upload.',
			)
		);
		$dir = WPShip_Storage::job_dir( $job['id'] );
		wp_mkdir_p( $dir . '/chunks' );
		if ( false === file_put_contents( $dir . '/package.zip', '' ) ) {
			return self::error( 'wpship_storage', 'Cannot write to the WPShip data folder.', 500 );
		}
		WPShip_Jobs::log( $job['id'], 'info', 'Deployment created: ' . WPShip_Util::human_bytes( $size ) . ' in ' . $job['total_chunks'] . ' chunk(s), from ' . $job['source_url'] . '.' );
		$res = rest_ensure_response(
			array(
				'id'          => $job['id'],
				'status'      => 'uploading',
				'chunkSize'   => $chunk,
				'totalChunks' => $job['total_chunks'],
				'expiresAt'   => WPShip_Util::iso( time() + DAY_IN_SECONDS ),
			)
		);
		$res->set_status( 201 );
		return $res;
	}

	public static function chunk( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		if ( 'uploading' !== $job['status'] ) {
			return self::error( 'wpship_bad_state', 'This deployment is not accepting uploads (' . $job['status'] . ').', 409 );
		}
		$n = (int) $request['n'];
		if ( $n < 0 || $n >= $job['total_chunks'] ) {
			return self::error( 'wpship_bad_chunk', 'Chunk number out of range.', 400 );
		}
		$expected = ( $n === $job['total_chunks'] - 1 ) ? $job['total_size'] - $job['chunk_size'] * ( $job['total_chunks'] - 1 ) : $job['chunk_size'];
		$body     = $request->get_body();
		if ( strlen( $body ) !== $expected ) {
			return self::error( 'wpship_bad_chunk', 'Chunk ' . $n . ' must be ' . $expected . ' bytes, got ' . strlen( $body ) . '.', 400 );
		}
		$dir = WPShip_Storage::job_dir( $job['id'] );
		$fh  = fopen( $dir . '/package.zip', 'c+b' );
		if ( ! $fh || 0 !== fseek( $fh, $n * $job['chunk_size'] ) || fwrite( $fh, $body ) !== strlen( $body ) ) {
			if ( $fh ) {
				fclose( $fh );
			}
			return self::error( 'wpship_storage', 'Could not store the chunk (disk full?).', 507 );
		}
		fflush( $fh );
		fclose( $fh );
		touch( $dir . '/chunks/' . $n . '.ok' );
		$received = count( glob( $dir . '/chunks/*.ok' ) );
		WPShip_Jobs::update( $job['id'], array( 'message' => 'Uploading (' . $received . '/' . $job['total_chunks'] . ').' ) );
		return rest_ensure_response(
			array(
				'chunk'          => $n,
				'receivedChunks' => $received,
				'totalChunks'    => $job['total_chunks'],
			)
		);
	}

	private static function canonical( $v ) {
		if ( is_array( $v ) ) {
			if ( array_keys( $v ) !== range( 0, count( $v ) - 1 ) ) {
				ksort( $v );
			}
			foreach ( $v as $k => $x ) {
				$v[ $k ] = self::canonical( $x );
			}
		}
		return $v;
	}

	public static function finalize( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		if ( 'uploaded' === $job['status'] ) {
			return rest_ensure_response(
				array(
					'id'       => $job['id'],
					'status'   => 'uploaded',
					'warnings' => isset( $job['state']['warnings'] ) ? $job['state']['warnings'] : array(),
				)
			);
		}
		if ( 'uploading' !== $job['status'] ) {
			return self::error( 'wpship_bad_state', 'This deployment cannot be finalized (' . $job['status'] . ').', 409 );
		}
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 300 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors
		}
		$dir     = WPShip_Storage::job_dir( $job['id'] );
		$missing = array();
		for ( $i = 0; $i < $job['total_chunks']; $i++ ) {
			if ( ! file_exists( $dir . '/chunks/' . $i . '.ok' ) ) {
				$missing[] = $i;
			}
		}
		if ( $missing ) {
			return self::error( 'wpship_missing_chunks', count( $missing ) . ' chunk(s) have not arrived.', 400, array( 'missing' => array_slice( $missing, 0, 1000 ) ) );
		}
		$pkg = $dir . '/package.zip';
		clearstatcache( true, $pkg );
		$fail = function ( $code, $msg, $status, $data = array() ) use ( $job ) {
			WPShip_Jobs::log( $job['id'], 'error', $msg );
			WPShip_Jobs::update(
				$job['id'],
				array(
					'status'      => 'failed',
					'message'     => 'The package was rejected.',
					'error'       => $msg,
					'finished_at' => time(),
				)
			);
			WPShip_Storage::rrmdir( WPShip_Storage::job_dir( $job['id'], false ) );
			return new WP_Error( $code, $msg, array_merge( array( 'status' => $status ), $data ) );
		};
		if ( filesize( $pkg ) !== $job['total_size'] ) {
			return $fail( 'wpship_checksum_mismatch', 'The uploaded package has the wrong size.', 400 );
		}
		if ( ! hash_equals( $job['sha256'], hash_file( 'sha256', $pkg ) ) ) {
			return $fail( 'wpship_checksum_mismatch', 'The SHA-256 of the uploaded package does not match.', 400 );
		}
		$limits = self::limits();
		$v      = new WPShip_Package_Validator( $pkg, $limits, WPShip_Runner::receiver_dirname() );
		$res    = $v->validate();
		if ( $res['ok'] && wp_json_encode( self::canonical( $res['manifest'] ) ) !== wp_json_encode( self::canonical( $job['manifest'] ) ) ) {
			$v->problems[] = 'manifest.json in the package differs from the manifest sent when the deployment was created.';
		}
		if ( $v->problems ) {
			return $fail( 'wpship_invalid_package', 'The package is invalid: ' . implode( ' | ', array_slice( $v->problems, 0, 20 ) ), 422, array( 'problems' => array_slice( $v->problems, 0, 200 ) ) );
		}
		global $wp_version;
		$warnings = $v->warnings;
		$m        = $res['manifest'];
		if ( isset( $m['wpVersion'] ) && version_compare( $m['wpVersion'], $wp_version, '>' ) ) {
			$warnings[] = 'The package was made with WordPress ' . $m['wpVersion'] . '; production runs ' . $wp_version . '. The database will be upgraded on the next admin visit, which may require updating WordPress first.';
		}
		if ( isset( $m['phpVersion'] ) && version_compare( preg_replace( '/^(\d+\.\d+).*/', '$1', $m['phpVersion'] ), preg_replace( '/^(\d+\.\d+).*/', '$1', PHP_VERSION ), '>' ) ) {
			$warnings[] = 'The site was built on PHP ' . $m['phpVersion'] . '; production runs PHP ' . PHP_VERSION . '. Some plugins or themes may need the newer version.';
		}
		$zip = new ZipArchive();
		$zip->open( $pkg );
		$entries = $zip->numFiles;
		$zip->close();
		$state             = $job['state'];
		$state['package']  = array(
			'dirs'    => $res['dirs'],
			'files'   => $res['files'],
			'bytes'   => $res['bytes'],
			'total'   => $res['total'],
			'entries' => $entries,
		);
		$state['warnings'] = $warnings;
		WPShip_Storage::rrmdir( $dir . '/chunks' );
		WPShip_Jobs::update(
			$job['id'],
			array(
				'status'  => 'uploaded',
				'message' => 'Package verified; ready to apply.',
				'state'   => $state,
			)
		);
		WPShip_Jobs::log( $job['id'], 'info', 'Package verified: ' . $res['files'] . ' files (' . WPShip_Util::human_bytes( $res['bytes'] ) . ') in ' . ( $res['dirs'] ? implode( ', ', $res['dirs'] ) : 'no folders' ) . '.' );
		foreach ( $warnings as $w ) {
			WPShip_Jobs::log( $job['id'], 'warning', $w );
		}
		return rest_ensure_response(
			array(
				'id'       => $job['id'],
				'status'   => 'uploaded',
				'warnings' => $warnings,
			)
		);
	}

	public static function apply( WP_REST_Request $request ) {
		list( $status, $body ) = WPShip_Runner::drive( $request['id'] );
		if ( is_wp_error( $body ) ) {
			return $body;
		}
		$res = rest_ensure_response( $body );
		$res->set_status( $status );
		return $res;
	}

	public static function show( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		return rest_ensure_response( WPShip_Jobs::to_api( $job, true, (int) $request->get_param( 'logsAfter' ), $request->get_param( 'logLimit' ) ? (int) $request->get_param( 'logLimit' ) : 200 ) );
	}

	public static function index( WP_REST_Request $request ) {
		$page     = max( 1, (int) $request->get_param( 'page' ) );
		$per_page = $request->get_param( 'perPage' ) ? (int) $request->get_param( 'perPage' ) : 20;
		list( $jobs, $total ) = WPShip_Jobs::page( $page, $per_page );
		$items = array();
		foreach ( $jobs as $job ) {
			$items[] = WPShip_Jobs::to_api( $job );
		}
		return rest_ensure_response(
			array(
				'items'   => $items,
				'total'   => $total,
				'page'    => $page,
				'perPage' => max( 1, min( 100, $per_page ) ),
			)
		);
	}

	public static function rollback( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		if ( 'completed' !== $job['status'] ) {
			return self::error( 'wpship_bad_state', 'Only a completed deployment can be rolled back.', 409 );
		}
		$b = isset( $job['state']['backup'] ) ? $job['state']['backup'] : null;
		if ( ! $b || empty( $b['available'] ) || empty( $b['filesAvailable'] ) ) {
			return self::error( 'wpship_backup_gone', 'The backup taken before this deployment is no longer available.', 410 );
		}
		$active = WPShip_Jobs::active();
		if ( $active ) {
			return self::error( 'wpship_busy', 'Another job is in progress (' . $active['status'] . ').', 409, array( 'activeJob' => $active['id'] ) );
		}
		$new = WPShip_Jobs::create(
			array(
				'kind'        => 'rollback',
				'status'      => 'ready',
				'key_id'      => (string) WPShip_Auth::$key_id,
				'rollback_of' => $job['id'],
				'source_url'  => $job['target_url'],
				'target_url'  => (string) WPShip_Util::normalize_url( home_url() ),
				'state'       => array( 'options' => array() ),
				'message'     => 'Ready to roll back to the state before ' . $job['id'] . '.',
			)
		);
		WPShip_Jobs::log( $new['id'], 'info', 'Rollback created for deployment ' . $job['id'] . '.' );
		$res = rest_ensure_response( WPShip_Jobs::to_api( $new ) );
		$res->set_status( 201 );
		return $res;
	}

	public static function cancel( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		if ( ! in_array( $job['status'], array( 'uploading', 'uploaded', 'ready' ), true ) ) {
			return self::error( 'wpship_bad_state', 'Only a job that has not started applying can be cancelled.', 409 );
		}
		WPShip_Jobs::cancel( $job, 'Cancelled by the client.' );
		return rest_ensure_response( WPShip_Jobs::to_api( WPShip_Jobs::get( $job['id'] ) ) );
	}
}
