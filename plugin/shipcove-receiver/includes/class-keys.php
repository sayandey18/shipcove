<?php
/**
 * Access keys: a public key id and a secret used for HMAC. The secret is stored
 * encrypted with a key derived from the site's salts (it must be recoverable to
 * verify HMACs, so it cannot be a one-way hash).
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

class Shipcove_Keys {

	const OPTION = 'shipcove_keys';

	/**
	 * The "wpship-keys-v1" label is from before the plugin was renamed. It is
	 * part of the key that encrypts stored secrets, so it never changes: keys
	 * created by WPShip Receiver and copied over still decrypt.
	 */
	private static function enc_key() {
		$material = ( defined( 'AUTH_KEY' ) ? AUTH_KEY : '' ) . '|' . ( defined( 'SECURE_AUTH_KEY' ) ? SECURE_AUTH_KEY : '' ) . '|wpship-keys-v1';
		return sodium_crypto_generichash( $material, '', SODIUM_CRYPTO_SECRETBOX_KEYBYTES );
	}

	public static function all() {
		$keys = get_option( self::OPTION, array() );
		return is_array( $keys ) ? $keys : array();
	}

	/**
	 * Create a key. Returns array( keyId, secret ) – the secret is never retrievable again from the UI.
	 */
	public static function create( $label ) {
		$key_id = 'wpk_' . bin2hex( random_bytes( 8 ) );
		$secret = Shipcove_Util::b64url_encode( random_bytes( 32 ) );
		$nonce  = random_bytes( SODIUM_CRYPTO_SECRETBOX_NONCEBYTES );
		$cipher = sodium_crypto_secretbox( $secret, $nonce, self::enc_key() );
		$keys   = self::all();

		$keys[ $key_id ] = array(
			'label'     => substr( sanitize_text_field( (string) $label ), 0, 80 ),
			'created'   => time(),
			'last_used' => 0,
			'last_ip'   => '',
			'enc'       => base64_encode( $nonce . $cipher ),
		);
		update_option( self::OPTION, $keys, false );
		return array( $key_id, $secret );
	}

	public static function revoke( $key_id ) {
		$keys = self::all();
		if ( isset( $keys[ $key_id ] ) ) {
			unset( $keys[ $key_id ] );
			update_option( self::OPTION, $keys, false );
			return true;
		}
		return false;
	}

	/** @return string|null Decrypted secret. */
	public static function secret( $key_id ) {
		if ( ! is_string( $key_id ) || ! preg_match( '/^wpk_[0-9a-f]{16}$/', $key_id ) ) {
			return null;
		}
		$keys = self::all();
		if ( empty( $keys[ $key_id ]['enc'] ) ) {
			return null;
		}
		$raw = base64_decode( $keys[ $key_id ]['enc'], true );
		if ( false === $raw || strlen( $raw ) <= SODIUM_CRYPTO_SECRETBOX_NONCEBYTES ) {
			return null;
		}
		$plain = sodium_crypto_secretbox_open(
			substr( $raw, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES ),
			substr( $raw, 0, SODIUM_CRYPTO_SECRETBOX_NONCEBYTES ),
			self::enc_key()
		);
		return false === $plain ? null : $plain;
	}

	/** Record use, at most once a minute per key to avoid option writes on every chunk. */
	public static function touch( $key_id, $ip ) {
		$keys = self::all();
		if ( ! isset( $keys[ $key_id ] ) ) {
			return;
		}
		if ( time() - (int) $keys[ $key_id ]['last_used'] < 60 && $keys[ $key_id ]['last_ip'] === $ip ) {
			return;
		}
		$keys[ $key_id ]['last_used'] = time();
		$keys[ $key_id ]['last_ip']   = (string) $ip;
		update_option( self::OPTION, $keys, false );
	}

	public static function connection_string( $url, $key_id, $secret ) {
		$json = wp_json_encode(
			array(
				'v'      => 1,
				'url'    => $url,
				'keyId'  => $key_id,
				'secret' => $secret,
			),
			JSON_UNESCAPED_SLASHES
		);
		return 'shipcove1.' . Shipcove_Util::b64url_encode( $json );
	}
}
