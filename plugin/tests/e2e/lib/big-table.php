<?php
// Adds a large table to the source site so a deployment needs several time slices.
global $wpdb;
$rows = (int) ( getenv( 'E2E_BIG_ROWS' ) ?: 150000 );
$wpdb->query( "DROP TABLE IF EXISTS {$wpdb->prefix}big" );
$wpdb->query( "CREATE TABLE {$wpdb->prefix}big (id INT AUTO_INCREMENT PRIMARY KEY, url VARCHAR(255), payload TEXT) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4" );
$u   = home_url();
$pad = str_repeat( 'lorem ipsum ', 40 );
for ( $i = 0; $i < $rows; $i += 1000 ) {
	$vals = array();
	for ( $j = 0; $j < 1000 && $i + $j < $rows; $j++ ) {
		$vals[] = $wpdb->prepare( '(%s, %s)', "$u/item/" . ( $i + $j ), $pad . serialize( array( 'u' => "$u/s/" . ( $i + $j ) ) ) );
	}
	$wpdb->query( "INSERT INTO {$wpdb->prefix}big (url, payload) VALUES " . implode( ',', $vals ) );
}
echo "big table: $rows rows\n";
