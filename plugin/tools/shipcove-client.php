<?php
/**
 * Reference command-line client for the Shipcove receiver (docs/PROTOCOL.md).
 *
 * It signs every request exactly as the desktop app must, so it doubles as a
 * test tool and as a worked example of the protocol.
 *
 * Connection: pass --conn=shipcove1.… or set SHIPCOVE_CONN in the environment.
 *
 *   php shipcove-client.php status
 *   php shipcove-client.php deploy package.zip [--preserve-users] [--post-chunks]
 *   php shipcove-client.php upload package.zip      (init + chunks + finalize only)
 *   php shipcove-client.php apply <id> [--max-slices=N]
 *   php shipcove-client.php show <id>
 *   php shipcove-client.php history
 *   php shipcove-client.php rollback <id> [--no-apply]
 *   php shipcove-client.php cancel <id>
 *   php shipcove-client.php request METHOD /shipcove/v1/path [json-body]
 *        [--nonce=…] [--timestamp=…] [--bad-signature] [--key=…]
 *
 * Global switches: --rest-route (use ?rest_route= instead of /wp-json/),
 * --quiet (no progress lines). The last line printed is always JSON.
 * Exit code 0 on success, 1 on an API error or failed job.
 */

if ( PHP_SAPI !== 'cli' ) {
	exit( 1 );
}

class Shipcove_Client {
	public $url;
	public $key_id;
	public $secret;
	public $rest_route = false;
	public $quiet      = false;
	/** Overrides for testing. */
	public $force_nonce;
	public $force_timestamp;
	public $bad_signature = false;
	/** Extra raw header lines, e.g. 'X-Forwarded-Proto: https'. */
	public $extra_headers = array();
	/** The last signed request, so tests can replay it. */
	public $last_sent;

	public function __construct( $conn ) {
		if ( 0 !== strpos( $conn, 'shipcove1.' ) ) {
			throw new InvalidArgumentException( 'Connection string must start with shipcove1.' );
		}
		$json = base64_decode( strtr( substr( $conn, 8 ), '-_', '+/' ) );
		$data = json_decode( (string) $json, true );
		if ( ! is_array( $data ) || empty( $data['url'] ) || empty( $data['keyId'] ) || empty( $data['secret'] ) ) {
			throw new InvalidArgumentException( 'Connection string is not valid.' );
		}
		$this->url    = rtrim( $data['url'], '/' );
		$this->key_id = $data['keyId'];
		$this->secret = $data['secret'];
	}

	public function log( $msg ) {
		if ( ! $this->quiet ) {
			fwrite( STDERR, $msg . "\n" );
		}
	}

	public static function nonce() {
		return rtrim( strtr( base64_encode( random_bytes( 24 ) ), '+/', '-_' ), '=' );
	}

	public function endpoint( $path, $query = array() ) {
		if ( $this->rest_route ) {
			return $this->url . '/?' . http_build_query( array( 'rest_route' => $path ) + $query );
		}
		return $this->url . '/wp-json' . $path . ( $query ? '?' . http_build_query( $query ) : '' );
	}

	/**
	 * Signs and sends one request.
	 *
	 * @return array [status, decoded body|null, raw body, headers]
	 */
	public function request( $method, $path, $body = '', $query = array(), $content_type = 'application/json' ) {
		$ts    = null !== $this->force_timestamp ? (string) $this->force_timestamp : (string) time();
		$nonce = null !== $this->force_nonce ? $this->force_nonce : self::nonce();
		$sts   = $method . "\n" . $path . "\n" . $ts . "\n" . $nonce . "\n" . hash( 'sha256', $body );
		$sig   = hash_hmac( 'sha256', $sts, $this->secret );
		if ( $this->bad_signature ) {
			$sig = hash_hmac( 'sha256', $sts, $this->secret . 'x' );
		}
		$headers = array(
			'X-Shipcove-Key: ' . $this->key_id,
			'X-Shipcove-Timestamp: ' . $ts,
			'X-Shipcove-Nonce: ' . $nonce,
			'X-Shipcove-Signature: ' . $sig,
			'Content-Type: ' . $content_type,
			'Expect:',
		);
		$headers = array_merge( $headers, $this->extra_headers );
		$this->last_sent = compact( 'method', 'path', 'body', 'query', 'headers' );
		return $this->send( $method, $this->endpoint( $path, $query ), $body, $headers );
	}

	public function send( $method, $url, $body, $headers ) {
		$resp_headers = array();
		$ch           = curl_init( $url );
		curl_setopt_array(
			$ch,
			array(
				CURLOPT_CUSTOMREQUEST  => $method,
				CURLOPT_RETURNTRANSFER => true,
				CURLOPT_HTTPHEADER     => $headers,
				CURLOPT_TIMEOUT        => 300,
				CURLOPT_HEADERFUNCTION => function ( $c, $line ) use ( &$resp_headers ) {
					$p = strpos( $line, ':' );
					if ( false !== $p ) {
						$resp_headers[ strtolower( trim( substr( $line, 0, $p ) ) ) ] = trim( substr( $line, $p + 1 ) );
					}
					return strlen( $line );
				},
			)
		);
		if ( '' !== $body || 'GET' !== $method ) {
			curl_setopt( $ch, CURLOPT_POSTFIELDS, $body );
		}
		$raw    = curl_exec( $ch );
		$status = (int) curl_getinfo( $ch, CURLINFO_RESPONSE_CODE );
		if ( false === $raw ) {
			$err = curl_error( $ch );
			curl_close( $ch );
			return array( 0, array( 'code' => 'network_error', 'message' => $err ), '', array() );
		}
		curl_close( $ch );
		return array( $status, json_decode( $raw, true ), $raw, $resp_headers );
	}

	/** Replays the last signed request byte for byte. */
	public function replay() {
		$s = $this->last_sent;
		return $this->send( $s['method'], $this->endpoint( $s['path'], $s['query'] ), $s['body'], $s['headers'] );
	}

	private static function fail( $what, $r ) {
		throw new RuntimeException( $what . ' failed: HTTP ' . $r[0] . ' ' . $r[2] );
	}

	public function upload( $zip, $preserve_users = false, $post_chunks = false ) {
		$za = new ZipArchive();
		if ( true !== $za->open( $zip, ZipArchive::RDONLY ) ) {
			throw new RuntimeException( "Cannot open $zip" );
		}
		$manifest = json_decode( (string) $za->getFromName( 'manifest.json' ), true );
		$za->close();
		$size = filesize( $zip );
		$body = json_encode(
			array(
				'manifest'  => $manifest,
				'totalSize' => $size,
				'sha256'    => hash_file( 'sha256', $zip ),
				'options'   => array( 'preserveUsers' => (bool) $preserve_users ),
			),
			JSON_UNESCAPED_SLASHES
		);
		$r    = $this->request( 'POST', '/shipcove/v1/deployments', $body );
		if ( 201 !== $r[0] ) {
			self::fail( 'init', $r );
		}
		$job = $r[1];
		$this->log( "Created deployment {$job['id']}: {$job['totalChunks']} chunks of {$job['chunkSize']} bytes" );
		$fh = fopen( $zip, 'rb' );
		for ( $n = 0; $n < $job['totalChunks']; $n++ ) {
			fseek( $fh, $n * $job['chunkSize'] );
			$data   = fread( $fh, $job['chunkSize'] );
			$method = $post_chunks ? 'POST' : 'PUT';
			$path   = "/shipcove/v1/deployments/{$job['id']}/chunks/$n";
			$r      = $this->request( $method, $path, $data, array(), 'application/octet-stream' );
			if ( ! $post_chunks && in_array( $r[0], array( 403, 405 ), true ) && ( ! isset( $r[1]['code'] ) || 0 !== strpos( $r[1]['code'], 'shipcove_' ) ) ) {
				$this->log( 'PUT was blocked, falling back to POST' );
				$post_chunks = true;
				$r           = $this->request( 'POST', $path, $data, array(), 'application/octet-stream' );
			}
			if ( 200 !== $r[0] ) {
				self::fail( "chunk $n", $r );
			}
			$this->log( "Uploaded chunk " . ( $n + 1 ) . "/{$job['totalChunks']}" );
		}
		fclose( $fh );
		$r = $this->request( 'POST', "/shipcove/v1/deployments/{$job['id']}/finalize", '{}' );
		if ( 200 !== $r[0] ) {
			self::fail( 'finalize', $r );
		}
		foreach ( (array) ( isset( $r[1]['warnings'] ) ? $r[1]['warnings'] : array() ) as $w ) {
			$this->log( "Warning: $w" );
		}
		return $r[1];
	}

	public function apply( $id, $max_slices = 0 ) {
		$slices  = 0;
		$last_id = 0;
		while ( true ) {
			$r = $this->request( 'POST', "/shipcove/v1/deployments/$id/apply", '{}' );
			if ( 202 === $r[0] && ! empty( $r[1]['busy'] ) ) {
				sleep( 2 );
				continue;
			}
			if ( 200 !== $r[0] ) {
				self::fail( 'apply', $r );
			}
			++$slices;
			$job = $r[1];
			$s   = $this->request( 'GET', "/shipcove/v1/deployments/$id", '', array( 'logsAfter' => $last_id ) );
			if ( 200 === $s[0] ) {
				foreach ( $s[1]['logs'] as $l ) {
					$this->log( sprintf( '  [%s] %s', $l['level'], $l['message'] ) );
					$last_id = max( $last_id, $l['id'] );
				}
			}
			$this->log( sprintf( '%-10s %5.1f%%  %s', $job['step'], 100 * $job['progress'], $job['message'] ) );
			if ( ! empty( $job['done'] ) ) {
				$job['slices'] = $slices;
				return $job;
			}
			if ( $max_slices && $slices >= $max_slices ) {
				$job['slices'] = $slices;
				return $job;
			}
		}
	}
}

// ---------------------------------------------------------------------------

if ( realpath( $_SERVER['SCRIPT_FILENAME'] ) !== __FILE__ ) {
	return; // Included as a library (tests).
}

$args  = array();
$flags = array();
foreach ( array_slice( $argv, 1 ) as $a ) {
	if ( 0 === strpos( $a, '--' ) ) {
		$kv              = explode( '=', substr( $a, 2 ), 2 );
		$flags[ $kv[0] ] = isset( $kv[1] ) ? $kv[1] : true;
	} else {
		$args[] = $a;
	}
}
$conn = isset( $flags['conn'] ) ? $flags['conn'] : getenv( 'SHIPCOVE_CONN' );
$out  = function ( $data, $ok = true ) {
	echo json_encode( $data, JSON_UNESCAPED_SLASHES ) . "\n";
	exit( $ok ? 0 : 1 );
};

try {
	$c = new Shipcove_Client( (string) $conn );
	if ( isset( $flags['key'] ) ) {
		$c->key_id = $flags['key'];
	}
	$c->rest_route      = isset( $flags['rest-route'] );
	$c->quiet           = isset( $flags['quiet'] );
	$c->force_nonce     = isset( $flags['nonce'] ) ? $flags['nonce'] : null;
	$c->force_timestamp = isset( $flags['timestamp'] ) ? $flags['timestamp'] : null;
	$c->bad_signature   = isset( $flags['bad-signature'] );

	$cmd = isset( $args[0] ) ? $args[0] : 'help';
	switch ( $cmd ) {
		case 'status':
			$r = $c->request( 'GET', '/shipcove/v1/status' );
			$out( $r[1], 200 === $r[0] );
			break;
		case 'upload':
			$out( $c->upload( $args[1], isset( $flags['preserve-users'] ), isset( $flags['post-chunks'] ) ) );
			break;
		case 'deploy':
			$up  = $c->upload( $args[1], isset( $flags['preserve-users'] ), isset( $flags['post-chunks'] ) );
			$job = $c->apply( $up['id'] );
			$out( $job, 'completed' === $job['status'] );
			break;
		case 'apply':
			$job = $c->apply( $args[1], isset( $flags['max-slices'] ) ? (int) $flags['max-slices'] : 0 );
			$out( $job, empty( $job['done'] ) || 'completed' === $job['status'] );
			break;
		case 'show':
			$r = $c->request( 'GET', '/shipcove/v1/deployments/' . $args[1] );
			$out( $r[1], 200 === $r[0] );
			break;
		case 'history':
			$r = $c->request( 'GET', '/shipcove/v1/deployments' );
			$out( $r[1], 200 === $r[0] );
			break;
		case 'rollback':
			$r = $c->request( 'POST', '/shipcove/v1/deployments/' . $args[1] . '/rollback', '{}' );
			if ( 201 !== $r[0] || isset( $flags['no-apply'] ) ) {
				$out( $r[1] + array( 'httpStatus' => $r[0] ), 201 === $r[0] );
			}
			$c->log( "Created rollback job {$r[1]['id']}" );
			$job = $c->apply( $r[1]['id'] );
			$out( $job, 'completed' === $job['status'] );
			break;
		case 'cancel':
			$r = $c->request( 'DELETE', '/shipcove/v1/deployments/' . $args[1] );
			$out( $r[1], 200 === $r[0] );
			break;
		case 'request':
			$r = $c->request( strtoupper( $args[1] ), $args[2], isset( $args[3] ) ? $args[3] : '' );
			$result = array( 'httpStatus' => $r[0], 'body' => $r[1], 'retryAfter' => isset( $r[3]['retry-after'] ) ? $r[3]['retry-after'] : null );
			if ( isset( $flags['replay'] ) ) {
				$r2                = $c->replay();
				$result['replay'] = array( 'httpStatus' => $r2[0], 'body' => $r2[1] );
			}
			$out( $result, true );
			break;
		default:
			fwrite( STDERR, "Commands: status, deploy, upload, apply, show, history, rollback, cancel, request\n" );
			exit( 2 );
	}
} catch ( Exception $e ) {
	$out( array( 'error' => $e->getMessage() ), false );
}
