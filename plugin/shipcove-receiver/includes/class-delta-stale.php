<?php
/**
 * The exception a publish that reuses live files throws when one of them
 * changed on the live site since the package was made.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Thrown when a file that the package reuses is missing or different on the
 * live site. The job stops before anything goes live, and the app sends the
 * whole site instead.
 */
class Shipcove_Delta_Stale extends RuntimeException {

	/**
	 * The error code the job reports for it.
	 */
	const CODE = 'shipcove_delta_stale';

	/**
	 * Builds the message.
	 *
	 * @param string $name   The file's path in the package.
	 * @param string $reason What is wrong with it.
	 */
	public function __construct( $name, $reason ) {
		parent::__construct( substr( (string) $name, 0, 200 ) . ' ' . $reason . ' since the last publish from this computer, so the files the app did not send cannot be reused. Nothing on the live site was changed; publish again to send every file.' );
	}
}
