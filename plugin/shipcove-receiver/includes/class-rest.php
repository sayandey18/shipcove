<?php
/**
 * REST routes under /shipcove/v1. Every route is HMAC-authenticated.
 *
 * The same routes are also served under /wpship/v1, the namespace the plugin
 * used as WPShip Receiver, so WPShip apps up to 0.5.0 keep working. Answers on
 * that namespace use the old names (plugin "wpship-receiver", error codes
 * starting with "wpship_") that those apps expect.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * The REST API that the Shipcove desktop app uses to upload and apply
 * deployments.
 */
class Shipcove_REST {

	const NS            = 'shipcove/v1';
	const LEGACY_NS     = 'wpship/v1';
	const MAX_JSON_BODY = 2097152;

	/**
	 * Registers the routes on the shipcove/v1 namespace, and on wpship/v1 unless
	 * WPShip Receiver answers it.
	 */
	public static function register() {
		// If WPShip Receiver itself is loaded, it answers its own namespace.
		$spaces = Shipcove_Legacy::old_plugin_running() ? array( self::NS ) : array( self::NS, self::LEGACY_NS );
		foreach ( $spaces as $ns ) {
			self::register_routes( $ns );
		}
		add_filter( 'rest_post_dispatch', array( __CLASS__, 'legacy_response' ), 10, 3 );
	}

	/**
	 * True for a route under the old /wpship/v1 namespace.
	 *
	 * @param string $route The route.
	 */
	public static function is_legacy_route( $route ) {
		$route = (string) $route;
		return '/' . self::LEGACY_NS === $route || 0 === strpos( $route, '/' . self::LEGACY_NS . '/' );
	}

	/**
	 * Put a response into the old names: "plugin" => "wpship-receiver" and
	 * every "code" that starts with "shipcove_" as "wpship_", at any depth.
	 *
	 * @param mixed $data Response data.
	 * @return mixed
	 */
	public static function to_legacy_names( $data ) {
		if ( ! is_array( $data ) ) {
			return $data;
		}
		foreach ( $data as $k => $v ) {
			if ( is_array( $v ) ) {
				$data[ $k ] = self::to_legacy_names( $v );
			} elseif ( 'code' === $k && is_string( $v ) && 0 === strpos( $v, 'shipcove_' ) ) {
				$data[ $k ] = 'wpship_' . substr( $v, 9 );
			} elseif ( 'plugin' === $k && 'shipcove-receiver' === $v ) {
				$data[ $k ] = 'wpship-receiver';
			}
		}
		return $data;
	}

	/**
	 * On rest_post_dispatch, use the old names on the old namespace.
	 *
	 * @param mixed           $response Response.
	 * @param WP_REST_Server  $server   Server.
	 * @param WP_REST_Request $request  Request.
	 * @return mixed
	 */
	public static function legacy_response( $response, $server, $request ) {
		unset( $server );
		if ( $response instanceof WP_REST_Response && $request instanceof WP_REST_Request && self::is_legacy_route( $request->get_route() ) ) {
			$response->set_data( self::to_legacy_names( $response->get_data() ) );
		}
		return $response;
	}

	/**
	 * Registers every route on one namespace.
	 *
	 * @param string $ns The namespace.
	 */
	private static function register_routes( $ns ) {
		$auth = array( 'Shipcove_Auth', 'check' );
		$id   = '(?P<id>[0-9a-z]{26})';

		register_rest_route(
			$ns,
			'/status',
			array(
				'methods'             => 'GET',
				'callback'            => array( __CLASS__, 'status' ),
				'permission_callback' => $auth,
			)
		);
		register_rest_route(
			$ns,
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
			$ns,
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
			$ns,
			'/deployments/' . $id . '/chunks/(?P<n>\d{1,7})',
			array(
				'methods'             => array( 'PUT', 'POST' ),
				'callback'            => array( __CLASS__, 'chunk' ),
				'permission_callback' => $auth,
			)
		);
		// Exporting the live site for a Studio site to pull (PROTOCOL.md §9).
		register_rest_route(
			$ns,
			'/exports',
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'export_create' ),
				'permission_callback' => $auth,
			)
		);
		register_rest_route(
			$ns,
			'/exports/' . $id,
			array(
				array(
					'methods'             => 'GET',
					'callback'            => array( __CLASS__, 'export_show' ),
					'permission_callback' => $auth,
				),
				array(
					'methods'             => 'DELETE',
					'callback'            => array( __CLASS__, 'export_delete' ),
					'permission_callback' => $auth,
				),
			)
		);
		register_rest_route(
			$ns,
			'/exports/' . $id . '/run',
			array(
				'methods'             => 'POST',
				'callback'            => array( __CLASS__, 'export_run' ),
				'permission_callback' => $auth,
			)
		);
		register_rest_route(
			$ns,
			'/exports/' . $id . '/download',
			array(
				'methods'             => 'GET',
				'callback'            => array( __CLASS__, 'export_download' ),
				'permission_callback' => $auth,
			)
		);
		foreach ( array( 'finalize', 'apply', 'rollback' ) as $action ) {
			register_rest_route(
				$ns,
				'/deployments/' . $id . '/' . $action,
				array(
					'methods'             => 'POST',
					'callback'            => array( __CLASS__, $action ),
					'permission_callback' => $auth,
				)
			);
		}
	}

	/**
	 * An error for the REST API.
	 *
	 * @param string $code    Error code.
	 * @param string $message Error message.
	 * @param int    $status  HTTP status.
	 * @param array  $data    More error data.
	 * @return WP_Error
	 */
	private static function error( $code, $message, $status, array $data = array() ) {
		return new WP_Error( $code, $message, array_merge( array( 'status' => $status ), $data ) );
	}

	/**
	 * The request body decoded from JSON.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return array|WP_Error
	 */
	private static function json_body( WP_REST_Request $request ) {
		$raw = (string) $request->get_body();
		if ( strlen( $raw ) > self::MAX_JSON_BODY ) {
			return self::error( 'shipcove_too_large', 'Request body too large.', 413 );
		}
		if ( '' === trim( $raw ) ) {
			return array();
		}
		$data = json_decode( $raw, true );
		if ( ! is_array( $data ) ) {
			return self::error( 'shipcove_bad_request', 'The body must be a JSON object.', 400 );
		}
		return $data;
	}

	/**
	 * The job that the request names, or a 404 error.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return array|WP_Error
	 */
	private static function job_or_error( WP_REST_Request $request ) {
		$job = Shipcove_Jobs::get( $request['id'] );
		return $job && 'export' !== $job['kind'] ? $job : self::error( 'shipcove_not_found', 'No such deployment.', 404 );
	}

	/**
	 * The export job a request names, or an error.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return array|WP_Error
	 */
	private static function export_or_error( WP_REST_Request $request ) {
		$job = Shipcove_Jobs::get( $request['id'] );
		return $job && 'export' === $job['kind'] ? $job : self::error( 'shipcove_not_found', 'No such export.', 404 );
	}

	/**
	 * POST /exports: starts exporting the live site for a Studio site to pull.
	 * Body: targetUrl (the Studio site's address), tablePrefix (its table
	 * prefix), uploads (false leaves wp-content/uploads out).
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function export_create( WP_REST_Request $request ) {
		$body = self::json_body( $request );
		if ( is_wp_error( $body ) ) {
			return $body;
		}
		if ( is_multisite() ) {
			return self::error( 'shipcove_unsupported', 'WordPress Multisite is not supported.', 400 );
		}
		$target = isset( $body['targetUrl'] ) && is_string( $body['targetUrl'] ) ? Shipcove_Util::normalize_url( $body['targetUrl'] ) : null;
		if ( ! $target ) {
			return self::error( 'shipcove_bad_request', 'targetUrl must be an absolute http(s) URL without query or fragment.', 400 );
		}
		$prefix = isset( $body['tablePrefix'] ) ? $body['tablePrefix'] : null;
		if ( ! is_string( $prefix ) || ! preg_match( '/^[A-Za-z0-9_]{1,20}$/', $prefix ) ) {
			return self::error( 'shipcove_bad_request', 'tablePrefix must match ^[A-Za-z0-9_]{1,20}$.', 400 );
		}
		if ( isset( $body['uploads'] ) && ! is_bool( $body['uploads'] ) ) {
			return self::error( 'shipcove_bad_request', 'uploads must be true or false.', 400 );
		}
		$active = Shipcove_Jobs::active();
		if ( $active ) {
			return self::error( 'shipcove_busy', 'Another job is in progress (' . $active['status'] . ').', 409, array( 'activeJob' => $active['id'] ) );
		}
		$job = Shipcove_Jobs::create(
			array(
				'kind'       => 'export',
				'status'     => 'exporting',
				'key_id'     => (string) Shipcove_Auth::$key_id,
				'source_url' => (string) Shipcove_Util::normalize_url( home_url() ),
				'target_url' => $target,
				'state'      => array(
					'localPrefix' => $prefix,
					'uploads'     => ! isset( $body['uploads'] ) || $body['uploads'],
				),
				'message'    => 'Export created.',
			)
		);
		Shipcove_Jobs::log( $job['id'], 'info', 'Export created for a WordPress Studio site at ' . $target . ( isset( $body['uploads'] ) && ! $body['uploads'] ? ' (without uploads)' : '' ) . '.' );
		$res = rest_ensure_response( Shipcove_Exporter::response( $job ) );
		$res->set_status( 201 );
		return $res;
	}

	/**
	 * GET /exports/{id}: an export, with its log.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function export_show( WP_REST_Request $request ) {
		$job = self::export_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		$out         = Shipcove_Exporter::response( $job );
		$out['logs'] = Shipcove_Jobs::logs( $job['id'], (int) $request->get_param( 'logsAfter' ), $request->get_param( 'logLimit' ) ? (int) $request->get_param( 'logLimit' ) : 200 );
		return rest_ensure_response( $out );
	}

	/**
	 * POST /exports/{id}/run: one time slice of an export.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function export_run( WP_REST_Request $request ) {
		list( $status, $body ) = Shipcove_Exporter::drive( $request['id'] );
		if ( is_wp_error( $body ) ) {
			return $body;
		}
		$res = rest_ensure_response( $body );
		$res->set_status( $status );
		return $res;
	}

	/**
	 * GET /exports/{id}/download?offset=&length=: part of a finished export,
	 * base64 in JSON with its SHA-256.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function export_download( WP_REST_Request $request ) {
		$job = self::export_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		$out = Shipcove_Exporter::read_chunk( $job, (int) $request->get_param( 'offset' ), $request->get_param( 'length' ) ? (int) $request->get_param( 'length' ) : Shipcove_Exporter::MAX_CHUNK );
		return is_wp_error( $out ) ? $out : rest_ensure_response( $out );
	}

	/**
	 * DELETE /exports/{id}: deletes the export's files, after the download or
	 * to stop it.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function export_delete( WP_REST_Request $request ) {
		$job = self::export_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		Shipcove_Storage::rrmdir( Shipcove_Storage::job_dir( $job['id'], false ) );
		if ( in_array( $job['status'], array( 'exporting', 'exported' ), true ) ) {
			$done = 'exported' === $job['status'];
			Shipcove_Jobs::update(
				$job['id'],
				array(
					'status'      => $done ? 'completed' : 'cancelled',
					'message'     => $done ? 'Downloaded to WordPress Studio.' : 'Export stopped.',
					'finished_at' => time(),
				)
			);
			Shipcove_Jobs::log( $job['id'], 'info', $done ? 'Export downloaded; its files were deleted from the server.' : 'Export stopped; its files were deleted.' );
		}
		return rest_ensure_response( Shipcove_Exporter::response( Shipcove_Jobs::get( $job['id'] ) ) );
	}

	/**
	 * Upload and package limits for this server.
	 *
	 * @return array
	 */
	public static function limits() {
		$post  = Shipcove_Util::ini_bytes( ini_get( 'post_max_size' ) );
		$chunk = null !== Shipcove_Util::config( 'CHUNK_BYTES' ) ? (int) Shipcove_Util::config( 'CHUNK_BYTES' ) : min( 8388608, $post > 0 ? (int) ( $post / 2 ) : 8388608 );
		$chunk = max( 262144, $chunk );
		return array(
			'chunkSize'            => $chunk,
			'maxPackageBytes'      => (int) Shipcove_Util::config( 'MAX_PACKAGE_BYTES', 2147483648 ),
			'maxUncompressedBytes' => (int) Shipcove_Util::config( 'MAX_UNCOMPRESSED_BYTES', 8589934592 ),
			'maxEntries'           => (int) Shipcove_Util::config( 'MAX_ENTRIES', 200000 ),
			'maxSqlStatementBytes' => Shipcove_Runner::max_statement(),
			'stepSeconds'          => Shipcove_Runner::step_seconds(),
			'php'                  => array(
				'upload_max_filesize' => (string) ini_get( 'upload_max_filesize' ),
				'post_max_size'       => (string) ini_get( 'post_max_size' ),
				'memory_limit'        => (string) ini_get( 'memory_limit' ),
				'max_execution_time'  => (int) ini_get( 'max_execution_time' ),
			),
		);
	}

	/**
	 * An option's raw value from production's options table (not through the
	 * object cache, which a deployment does not keep in step).
	 *
	 * @param string $name The option name.
	 * @return string|null
	 */
	public static function prod_option( $name ) {
		$t = Shipcove_DB::prefix() . 'options';
		return Shipcove_DB::value( 'SELECT option_value FROM ' . Shipcove_DB::ident( $t ) . ' WHERE option_name = ' . Shipcove_DB::quote( $name ) . ' LIMIT 1' );
	}

	/**
	 * GET /status: versions, limits and anything that stops a deployment.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response
	 */
	public static function status( WP_REST_Request $request ) { // phpcs:ignore Generic.CodeAnalysis.UnusedFunctionParameter.Found -- The REST callback signature.
		global $wp_version;
		$active = Shipcove_Jobs::active();
		$db     = Shipcove_DB::server_info();
		$caps   = array( 'chunked-upload', 'rollback', 'preserve-users', 'put-or-post-chunks', 'keep-tables', 'files-only', 'delta-upload', 'export' );
		$prob   = array();
		if ( ! class_exists( 'ZipArchive' ) ) {
			$prob[] = 'The PHP zip extension is missing.';
		}
		if ( is_multisite() ) {
			$prob[] = 'Multisite is not supported.';
		}
		return rest_ensure_response(
			array(
				'plugin'        => 'shipcove-receiver',
				'pluginVersion' => SHIPCOVE_RECEIVER_VERSION,
				'protocol'      => SHIPCOVE_PROTOCOL,
				'siteUrl'       => Shipcove_Util::normalize_url( home_url() ),
				'wpVersion'     => $wp_version,
				'phpVersion'    => PHP_VERSION,
				'db'            => array(
					'server'  => $db['server'],
					'version' => $db['version'],
					'charset' => defined( 'DB_CHARSET' ) ? DB_CHARSET : '',
				),
				'https'         => is_ssl(),
				'limits'        => self::limits(),
				'diskFreeBytes' => Shipcove_Storage::disk_free(),
				'activeJob'     => $active ? array(
					'id'     => $active['id'],
					'kind'   => $active['kind'],
					'status' => $active['status'],
				) : null,
				'maintenance'   => Shipcove_Maintenance::is_on(),
				'capabilities'  => $caps,
				'problems'      => $prob,
			)
		);
	}

	/**
	 * POST /deployments: starts a deployment and returns where to upload its
	 * package.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function create( WP_REST_Request $request ) {
		$body = self::json_body( $request );
		if ( is_wp_error( $body ) ) {
			return $body;
		}
		if ( ! class_exists( 'ZipArchive' ) ) {
			return self::error( 'shipcove_unsupported', 'The PHP zip extension (ZipArchive) is required on the server.', 500 );
		}
		if ( is_multisite() ) {
			return self::error( 'shipcove_unsupported', 'WordPress Multisite is not supported.', 400 );
		}
		$limits   = self::limits();
		$manifest = isset( $body['manifest'] ) ? $body['manifest'] : null;
		$problems = Shipcove_Package_Validator::validate_manifest( $manifest );
		if ( $problems ) {
			return self::error( 'shipcove_bad_manifest', 'Invalid manifest: ' . implode( '; ', $problems ), 400, array( 'problems' => $problems ) );
		}
		$size = isset( $body['totalSize'] ) ? $body['totalSize'] : null;
		if ( ! is_int( $size ) || $size <= 0 ) {
			return self::error( 'shipcove_bad_request', 'totalSize must be a positive integer.', 400 );
		}
		if ( $size > $limits['maxPackageBytes'] ) {
			return self::error( 'shipcove_too_large', 'The package is larger than the server limit of ' . Shipcove_Util::human_bytes( $limits['maxPackageBytes'] ) . '.', 413 );
		}
		$sha = isset( $body['sha256'] ) ? $body['sha256'] : null;
		if ( ! Shipcove_Util::is_sha256( $sha ) ) {
			return self::error( 'shipcove_bad_request', 'sha256 must be a lowercase hex SHA-256.', 400 );
		}
		$options = array( 'preserveUsers' => false );
		if ( isset( $body['options'] ) ) {
			if ( ! is_array( $body['options'] ) ) {
				return self::error( 'shipcove_bad_request', 'options must be an object.', 400 );
			}
			if ( isset( $body['options']['preserveUsers'] ) ) {
				if ( ! is_bool( $body['options']['preserveUsers'] ) ) {
					return self::error( 'shipcove_bad_request', 'options.preserveUsers must be true or false.', 400 );
				}
				$options['preserveUsers'] = $body['options']['preserveUsers'];
			}
			if ( isset( $body['options']['keepTables'] ) && ! Shipcove_Package_Validator::has_database( $manifest ) && array() !== $body['options']['keepTables'] ) {
				return self::error( 'shipcove_bad_request', 'options.keepTables needs a package with a database; this one has files only.', 400 );
			}
			if ( isset( $body['options']['keepTables'] ) ) {
				$keep = Shipcove_Keep::validate( $body['options']['keepTables'], $options['preserveUsers'] );
				if ( is_string( $keep ) ) {
					return self::error( 'shipcove_bad_request', $keep, 400 );
				}
				if ( in_array( Shipcove_Keep::ORDERS, $keep, true ) && Shipcove_DB::table_exists( Shipcove_DB::prefix() . Shipcove_Keep::ORDERS ) ) {
					$why = Shipcove_Keep::orders_problem( array( __CLASS__, 'prod_option' ) );
					if ( null !== $why ) {
						return self::error( 'shipcove_keep_unsupported', $why, 409 );
					}
				}
				if ( $keep ) {
					$options['keepTables'] = $keep;
				}
			}
		}
		$active = Shipcove_Jobs::active();
		if ( $active ) {
			return self::error( 'shipcove_busy', 'Another deployment is in progress (' . $active['status'] . ').', 409, array( 'activeJob' => $active['id'] ) );
		}
		$free = Shipcove_Storage::disk_free();
		if ( null !== $free && $free < $size * 2 ) {
			return self::error( 'shipcove_disk_full', 'Not enough free disk space on the server for this package.', 507 );
		}
		$chunk = $limits['chunkSize'];
		$job   = Shipcove_Jobs::create(
			array(
				'kind'         => 'deploy',
				'status'       => 'uploading',
				'key_id'       => (string) Shipcove_Auth::$key_id,
				'total_size'   => $size,
				'sha256'       => $sha,
				'chunk_size'   => $chunk,
				'total_chunks' => (int) ceil( $size / $chunk ),
				'source_url'   => Shipcove_Util::normalize_url( $manifest['sourceUrl'] ),
				'target_url'   => (string) Shipcove_Util::normalize_url( home_url() ),
				'manifest'     => $manifest,
				'state'        => array( 'options' => $options ),
				'message'      => 'Waiting for upload.',
			)
		);
		$dir   = Shipcove_Storage::job_dir( $job['id'] );
		wp_mkdir_p( $dir . '/chunks' );
		if ( false === file_put_contents( $dir . '/package.zip', '' ) ) { // phpcs:ignore WordPress.WP.AlternativeFunctions.file_system_operations_file_put_contents -- See the chunk() note.
			return self::error( 'shipcove_storage', 'Cannot write to the Shipcove data folder.', 500 );
		}
		Shipcove_Jobs::log( $job['id'], 'info', 'Deployment created: ' . Shipcove_Util::human_bytes( $size ) . ' in ' . $job['total_chunks'] . ' chunk(s), from ' . $job['source_url'] . '.' );
		$res = rest_ensure_response(
			array(
				'id'          => $job['id'],
				'status'      => 'uploading',
				'chunkSize'   => $chunk,
				'totalChunks' => $job['total_chunks'],
				'expiresAt'   => Shipcove_Util::iso( time() + DAY_IN_SECONDS ),
			)
		);
		$res->set_status( 201 );
		return $res;
	}

	/**
	 * PUT or POST /deployments/{id}/chunks/{n}: stores one chunk of the package.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function chunk( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		if ( 'uploading' !== $job['status'] ) {
			return self::error( 'shipcove_bad_state', 'This deployment is not accepting uploads (' . $job['status'] . ').', 409 );
		}
		$n = (int) $request['n'];
		if ( $n < 0 || $n >= $job['total_chunks'] ) {
			return self::error( 'shipcove_bad_chunk', 'Chunk number out of range.', 400 );
		}
		$expected = ( $n === $job['total_chunks'] - 1 ) ? $job['total_size'] - $job['chunk_size'] * ( $job['total_chunks'] - 1 ) : $job['chunk_size'];
		$body     = $request->get_body();
		if ( strlen( $body ) !== $expected ) {
			return self::error( 'shipcove_bad_chunk', 'Chunk ' . $n . ' must be ' . $expected . ' bytes, got ' . strlen( $body ) . '.', 400 );
		}
		// Chunks arrive in any order and are written at their own offset in the
		// package, which needs PHP's file streams (WP_Filesystem can only write a
		// whole file, and it may need FTP details that a REST request does not have).
		// phpcs:disable WordPress.WP.AlternativeFunctions.file_system_operations_fopen, WordPress.WP.AlternativeFunctions.file_system_operations_fwrite, WordPress.WP.AlternativeFunctions.file_system_operations_fclose, WordPress.WP.AlternativeFunctions.file_system_operations_touch
		$dir = Shipcove_Storage::job_dir( $job['id'] );
		$fh  = fopen( $dir . '/package.zip', 'c+b' );
		if ( ! $fh || 0 !== fseek( $fh, $n * $job['chunk_size'] ) || fwrite( $fh, $body ) !== strlen( $body ) ) {
			if ( $fh ) {
				fclose( $fh );
			}
			return self::error( 'shipcove_storage', 'Could not store the chunk (disk full?).', 507 );
		}
		fflush( $fh );
		fclose( $fh );
		touch( $dir . '/chunks/' . $n . '.ok' );
		// phpcs:enable
		$received = count( glob( $dir . '/chunks/*.ok' ) );
		Shipcove_Jobs::update( $job['id'], array( 'message' => 'Uploading (' . $received . '/' . $job['total_chunks'] . ').' ) );
		return rest_ensure_response(
			array(
				'chunk'          => $n,
				'receivedChunks' => $received,
				'totalChunks'    => $job['total_chunks'],
			)
		);
	}

	/**
	 * A value with object keys sorted, so equal JSON compares equal.
	 *
	 * @param mixed $v The value.
	 * @return mixed
	 */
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

	/**
	 * POST /deployments/{id}/finalize: joins the chunks and validates the package.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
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
			return self::error( 'shipcove_bad_state', 'This deployment cannot be finalized (' . $job['status'] . ').', 409 );
		}
		if ( function_exists( 'set_time_limit' ) ) {
			@set_time_limit( 300 ); // phpcs:ignore WordPress.PHP.NoSilencedErrors, Squiz.PHP.DiscouragedFunctions.Discouraged -- A long step needs more time, for this request only.
		}
		$dir     = Shipcove_Storage::job_dir( $job['id'] );
		$missing = array();
		for ( $i = 0; $i < $job['total_chunks']; $i++ ) {
			if ( ! file_exists( $dir . '/chunks/' . $i . '.ok' ) ) {
				$missing[] = $i;
			}
		}
		if ( $missing ) {
			return self::error( 'shipcove_missing_chunks', count( $missing ) . ' chunk(s) have not arrived.', 400, array( 'missing' => array_slice( $missing, 0, 1000 ) ) );
		}
		$pkg = $dir . '/package.zip';
		clearstatcache( true, $pkg );
		$fail = function ( $code, $msg, $status, $data = array() ) use ( $job ) {
			Shipcove_Jobs::log( $job['id'], 'error', $msg );
			Shipcove_Jobs::update(
				$job['id'],
				array(
					'status'      => 'failed',
					'message'     => 'The package was rejected.',
					'error'       => $msg,
					'finished_at' => time(),
				)
			);
			Shipcove_Storage::rrmdir( Shipcove_Storage::job_dir( $job['id'], false ) );
			return new WP_Error( $code, $msg, array_merge( array( 'status' => $status ), $data ) );
		};
		if ( filesize( $pkg ) !== $job['total_size'] ) {
			return $fail( 'shipcove_checksum_mismatch', 'The uploaded package has the wrong size.', 400 );
		}
		if ( ! hash_equals( $job['sha256'], hash_file( 'sha256', $pkg ) ) ) {
			return $fail( 'shipcove_checksum_mismatch', 'The SHA-256 of the uploaded package does not match.', 400 );
		}
		$limits = self::limits();
		$v      = new Shipcove_Package_Validator( $pkg, $limits, Shipcove_Runner::receiver_dirname() );
		$res    = $v->validate();
		if ( $res['ok'] && wp_json_encode( self::canonical( $res['manifest'] ) ) !== wp_json_encode( self::canonical( $job['manifest'] ) ) ) {
			$v->problems[] = 'manifest.json in the package differs from the manifest sent when the deployment was created.';
		}
		if ( $v->problems ) {
			return $fail( 'shipcove_invalid_package', 'The package is invalid: ' . implode( ' | ', array_slice( $v->problems, 0, 20 ) ), 422, array( 'problems' => array_slice( $v->problems, 0, 200 ) ) );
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
		$entries = $zip->numFiles; // phpcs:ignore WordPress.NamingConventions.ValidVariableName.UsedPropertyNotSnakeCase -- ZipArchive's own property.
		$zip->close();
		$state             = $job['state'];
		$state['package']  = array(
			'dirs'    => $res['dirs'],
			'files'   => $res['files'],
			'bytes'   => $res['bytes'],
			'total'   => $res['total'],
			'entries' => $entries,
			'reuse'   => $res['reuse'],
		);
		$state['warnings'] = $warnings;
		$state['scope']    = Shipcove_Package_Validator::scope_of( $res['manifest'], $res['files'] );
		Shipcove_Storage::rrmdir( $dir . '/chunks' );
		Shipcove_Jobs::update(
			$job['id'],
			array(
				'status'  => 'uploaded',
				'message' => 'Package verified; ready to apply.',
				'state'   => $state,
			)
		);
		Shipcove_Jobs::log( $job['id'], 'info', 'Package verified: ' . $res['files'] . ' files (' . Shipcove_Util::human_bytes( $res['bytes'] ) . ') in ' . ( $res['dirs'] ? implode( ', ', $res['dirs'] ) : 'no folders' ) . '.' );
		if ( $res['reuse'] > 0 ) {
			Shipcove_Jobs::log( $job['id'], 'info', 'Changed files only: ' . ( $res['files'] - $res['reuse'] ) . ' files were sent; ' . $res['reuse'] . ' unchanged files will be copied from the live site and checked.' );
		}
		if ( 'files' === $state['scope'] ) {
			Shipcove_Jobs::log( $job['id'], 'info', 'Files only: the live database is left as it is.' );
		} elseif ( 'database' === $state['scope'] ) {
			Shipcove_Jobs::log( $job['id'], 'info', 'Database only: the live wp-content folders are left as they are.' );
		}
		foreach ( $warnings as $w ) {
			Shipcove_Jobs::log( $job['id'], 'warning', $w );
		}
		return rest_ensure_response(
			array(
				'id'       => $job['id'],
				'status'   => 'uploaded',
				'warnings' => $warnings,
			)
		);
	}

	/**
	 * POST /deployments/{id}/apply: runs the next slice of the job.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function apply( WP_REST_Request $request ) {
		list( $status, $body ) = Shipcove_Runner::drive( $request['id'] );
		if ( is_wp_error( $body ) ) {
			return $body;
		}
		$res = rest_ensure_response( $body );
		$res->set_status( $status );
		return $res;
	}

	/**
	 * GET /deployments/{id}: one job, with its log.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function show( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		return rest_ensure_response( Shipcove_Jobs::to_api( $job, true, (int) $request->get_param( 'logsAfter' ), $request->get_param( 'logLimit' ) ? (int) $request->get_param( 'logLimit' ) : 200 ) );
	}

	/**
	 * GET /deployments: one page of jobs, newest first.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response
	 */
	public static function index( WP_REST_Request $request ) {
		$page                 = max( 1, (int) $request->get_param( 'page' ) );
		$per_page             = $request->get_param( 'perPage' ) ? (int) $request->get_param( 'perPage' ) : 20;
		// Exports have their own endpoints; older apps only know deployments and rollbacks.
		list( $jobs, $total ) = Shipcove_Jobs::page( $page, $per_page, array( 'export' ) );
		$items                = array();
		foreach ( $jobs as $job ) {
			$items[] = Shipcove_Jobs::to_api( $job );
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

	/**
	 * POST /deployments/{id}/rollback: starts a rollback to the backup taken
	 * before that deployment.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function rollback( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		if ( 'completed' !== $job['status'] ) {
			return self::error( 'shipcove_bad_state', 'Only a completed deployment can be rolled back.', 409 );
		}
		$b = isset( $job['state']['backup'] ) ? $job['state']['backup'] : null;
		if ( ! $b || empty( $b['available'] ) || empty( $b['filesAvailable'] ) ) {
			return self::error( 'shipcove_backup_gone', 'The backup taken before this deployment is no longer available.', 410 );
		}
		if ( Shipcove_Legacy::backup_pending( $job['id'] ) ) {
			return self::error( 'shipcove_busy', 'This backup is still being copied from WPShip Receiver. Open Settings > Shipcove on the site to let it finish, then try again.', 409 );
		}
		$active = Shipcove_Jobs::active();
		if ( $active ) {
			return self::error( 'shipcove_busy', 'Another job is in progress (' . $active['status'] . ').', 409, array( 'activeJob' => $active['id'] ) );
		}
		$new = Shipcove_Jobs::create(
			array(
				'kind'        => 'rollback',
				'status'      => 'ready',
				'key_id'      => (string) Shipcove_Auth::$key_id,
				'rollback_of' => $job['id'],
				'source_url'  => $job['target_url'],
				'target_url'  => (string) Shipcove_Util::normalize_url( home_url() ),
				// What the backup holds decides what the rollback puts back (PROTOCOL.md §3.8).
				'state'       => array(
					'options' => array(),
					'scope'   => Shipcove_Jobs::backup_scope( $b ),
				),
				'message'     => 'Ready to roll back to the state before ' . $job['id'] . '.',
			)
		);
		Shipcove_Jobs::log( $new['id'], 'info', 'Rollback created for deployment ' . $job['id'] . '.' );
		$res = rest_ensure_response( Shipcove_Jobs::to_api( $new ) );
		$res->set_status( 201 );
		return $res;
	}

	/**
	 * DELETE /deployments/{id}: cancels a job that has not started applying.
	 *
	 * @param WP_REST_Request $request The request.
	 * @return WP_REST_Response|WP_Error
	 */
	public static function cancel( WP_REST_Request $request ) {
		$job = self::job_or_error( $request );
		if ( is_wp_error( $job ) ) {
			return $job;
		}
		if ( ! in_array( $job['status'], array( 'uploading', 'uploaded', 'ready' ), true ) ) {
			return self::error( 'shipcove_bad_state', 'Only a job that has not started applying can be cancelled.', 409 );
		}
		Shipcove_Jobs::cancel( $job, 'Cancelled by the client.' );
		return rest_ensure_response( Shipcove_Jobs::to_api( Shipcove_Jobs::get( $job['id'] ) ) );
	}
}
