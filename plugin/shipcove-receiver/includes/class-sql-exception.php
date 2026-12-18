<?php
/**
 * The exception Shipcove_SQL_Importer throws for a statement it does not accept.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Thrown for a SQL statement that the importer does not accept.
 */
class Shipcove_SQL_Exception extends RuntimeException {
}
