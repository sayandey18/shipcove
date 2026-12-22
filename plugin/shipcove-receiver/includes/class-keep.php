<?php
/**
 * Keeping chosen tables from the live site on a deployment (PROTOCOL.md §6.6).
 *
 * The package's copy of each kept table is dropped from the staging tables, so
 * the swap leaves production's table where it is (§6.5): comments, orders or
 * form entries made on the live site survive a publish. Whole tables only, no
 * merging: the live rows win and keep their IDs.
 *
 * @package Shipcove_Receiver
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

/**
 * Rules and database work for options.keepTables.
 */
class Shipcove_Keep {

	/** Most table names one deployment may keep. */
	const MAX_TABLES = 64;

	/**
	 * Tables that can never be kept: the site's content and settings always come
	 * from the package. Users have their own option (preserveUsers).
	 */
	const NEVER = array( 'options', 'posts', 'postmeta', 'terms', 'termmeta', 'term_taxonomy', 'term_relationships', 'links', 'users', 'usermeta' );

	/** WooCommerce's own order table (HPOS). Keeping it brings the order rules into play. */
	const ORDERS = 'wc_orders';

	/** Kept tables that point at user accounts, so they need preserveUsers. */
	const NEED_USERS = array( 'wc_orders', 'wc_customer_lookup', 'woocommerce_payment_tokens' );

	/** WooCommerce's placeholder posts that reserve order IDs in the posts table. */
	const PLACEHOLDER = 'shop_order_placehold';

	/**
	 * Kept rows that point at a row in another table, checked just before the
	 * swap: kept table, its column, the table it points at, that table's column,
	 * and what to call the rows that point nowhere.
	 */
	const REFERENCES = array(
		array( 'comments', 'comment_post_ID', 'posts', 'ID', 'comment(s) on posts that are not in the published site' ),
		array( 'gf_entry', 'form_id', 'gf_form', 'id', 'Gravity Forms entr(ies) for forms that are not in the published site' ),
		array( 'frm_items', 'form_id', 'frm_forms', 'id', 'Formidable entr(ies) for forms that are not in the published site' ),
		array( 'wpforms_entries', 'form_id', 'posts', 'ID', 'WPForms entr(ies) for forms that are not in the published site' ),
	);

	/**
	 * Checks options.keepTables from a create request.
	 *
	 * @param mixed $names          The value sent.
	 * @param bool  $preserve_users Whether options.preserveUsers is on.
	 * @return string[]|string The table names (without prefix, sorted, no
	 *                         duplicates), or a message saying what is wrong.
	 */
	public static function validate( $names, $preserve_users ) {
		if ( ! is_array( $names ) || array_values( $names ) !== $names ) {
			return 'options.keepTables must be a list of table names.';
		}
		if ( count( $names ) > self::MAX_TABLES ) {
			return 'options.keepTables may name at most ' . self::MAX_TABLES . ' tables.';
		}
		$own = class_exists( 'Shipcove_DB' ) ? Shipcove_DB::OWN_TABLES : array();
		$out = array();
		foreach ( $names as $name ) {
			if ( ! is_string( $name ) || ! preg_match( '/^[a-z0-9_]{1,56}$/', $name ) ) {
				return 'options.keepTables: each entry is a table name without the prefix, like "comments".';
			}
			if ( in_array( $name, self::NEVER, true ) ) {
				return 'options.keepTables: the ' . $name . ' table always comes from the package' . ( in_array( $name, array( 'users', 'usermeta' ), true ) ? '; use options.preserveUsers to keep user accounts.' : '.' );
			}
			if ( in_array( $name, $own, true ) ) {
				return 'options.keepTables: ' . $name . ' is Shipcove\'s own table and is always kept.';
			}
			$out[ $name ] = true;
		}
		$out = array_keys( $out );
		sort( $out );
		if ( ! $preserve_users && array_intersect( $out, self::NEED_USERS ) ) {
			return 'Keeping orders or customers from the live site also needs options.preserveUsers, because they point at user accounts.';
		}
		return $out;
	}

	/**
	 * Whether production's WooCommerce keeps orders only in its own order tables,
	 * which is the one layout whose orders can be kept whole. With orders stored
	 * as posts, or copied to posts (compatibility mode), part of each order would
	 * come from the package.
	 *
	 * @param callable $option Reads a production option's raw value (name → string|null).
	 * @return string|null Null when orders can be kept, otherwise why not.
	 */
	public static function orders_problem( $option ) {
		if ( 'yes' !== $option( 'woocommerce_custom_orders_table_enabled' ) ) {
			return 'WooCommerce on the live site stores orders as posts, so they cannot be kept on their own. Switch it to "High-performance order storage" (WooCommerce > Settings > Advanced > Features), or publish without keeping orders.';
		}
		if ( 'yes' === $option( 'woocommerce_custom_orders_table_data_sync_enabled' ) ) {
			return 'WooCommerce on the live site also copies orders to posts (compatibility mode), so they cannot be kept on their own. Turn compatibility mode off (WooCommerce > Settings > Advanced > Features), or publish without keeping orders.';
		}
		return null;
	}

	/**
	 * Drops the package's copy of each kept table that production has, so the
	 * swap leaves production's in place. Safe to run again.
	 *
	 * @param string   $tmp   Staging prefix.
	 * @param string   $p     Production prefix.
	 * @param string[] $names Kept table names without prefix.
	 * @param callable $log   Receives one line per table.
	 * @return string[] The names production has, which are really kept.
	 */
	public static function drop_package_copies( $tmp, $p, array $names, $log ) {
		$kept = array();
		foreach ( $names as $name ) {
			if ( Shipcove_DB::table_exists( $p . $name ) ) {
				Shipcove_DB::q( 'DROP TABLE IF EXISTS ' . Shipcove_DB::ident( $tmp . $name ) );
				$kept[] = $name;
			} elseif ( Shipcove_DB::table_exists( $tmp . $name ) ) {
				$log( 'The live site has no ' . $p . $name . ' table, so the one from the package is used.' );
			}
		}
		if ( $kept ) {
			$log( 'Keeping these tables from the live site: ' . implode( ', ', $kept ) . '.' );
		}
		return $kept;
	}

	/**
	 * Refuses a deployment that keeps orders when live orders and posts in the
	 * package share an ID: they would be two things with one ID.
	 *
	 * @param string   $tmp  Staging prefix.
	 * @param string   $p    Production prefix.
	 * @param string[] $kept Tables that are really kept.
	 * @return void
	 * @throws RuntimeException When they share IDs.
	 */
	public static function check_order_ids( $tmp, $p, array $kept ) {
		$clashes = self::order_id_clashes( $tmp, $p, $kept );
		if ( $clashes > 0 ) {
			throw new RuntimeException( (int) $clashes . ' order(s) on the live site have the same ID as a post in the Studio site, so orders cannot be kept. Publish without keeping orders, or start the Studio site again from a copy of the live site.' );
		}
	}

	/**
	 * How many live orders share their ID with a post in the package that is not
	 * one of WooCommerce's placeholders.
	 *
	 * @param string   $tmp  Staging prefix.
	 * @param string   $p    Production prefix.
	 * @param string[] $kept Tables that are really kept.
	 * @return int
	 */
	public static function order_id_clashes( $tmp, $p, array $kept ) {
		if ( ! in_array( self::ORDERS, $kept, true ) || ! Shipcove_DB::table_exists( $tmp . 'posts' ) ) {
			return 0;
		}
		return (int) Shipcove_DB::value(
			'SELECT COUNT(*) FROM ' . Shipcove_DB::ident( $p . self::ORDERS ) . ' o JOIN ' . Shipcove_DB::ident( $tmp . 'posts' ) . ' t ON t.ID = o.id'
			. ' WHERE t.post_type <> ' . Shipcove_DB::quote( self::PLACEHOLDER )
		);
	}

	/**
	 * Brings the incoming posts table in line with the kept tables, just before
	 * the swap (the site is in maintenance then, so nothing new arrives):
	 * WooCommerce's placeholder posts that reserve live order IDs are copied in
	 * and the next post ID is moved past every order, so new posts and orders
	 * never share an ID; comment counts are worked out from the kept comments.
	 * Safe to run again.
	 *
	 * @param string   $tmp  Staging prefix.
	 * @param string   $p    Production prefix.
	 * @param string[] $kept Tables that are really kept.
	 * @param callable $log  Receives a line per change.
	 * @return void
	 * @throws RuntimeException When live orders and incoming posts share IDs.
	 */
	public static function sync_before_swap( $tmp, $p, array $kept, $log ) {
		$posts = $tmp . 'posts';
		if ( ! $kept || ! Shipcove_DB::table_exists( $posts ) ) {
			return;
		}
		if ( in_array( self::ORDERS, $kept, true ) ) {
			self::check_order_ids( $tmp, $p, $kept );
			if ( Shipcove_DB::table_exists( $p . 'posts' ) ) {
				$cols = self::common_columns( $p . 'posts', $posts );
				$list = implode( ', ', array_map( array( 'Shipcove_DB', 'ident' ), $cols ) );
				Shipcove_DB::q(
					'INSERT INTO ' . Shipcove_DB::ident( $posts ) . ' (' . $list . ') SELECT ' . $list . ' FROM ' . Shipcove_DB::ident( $p . 'posts' ) . ' s'
					. ' WHERE s.post_type = ' . Shipcove_DB::quote( self::PLACEHOLDER )
					. ' AND NOT EXISTS (SELECT 1 FROM ' . Shipcove_DB::ident( $posts ) . ' t WHERE t.ID = s.ID)'
				);
			}
			$next = (int) Shipcove_DB::value( 'SELECT COALESCE(MAX(id), 0) + 1 FROM ' . Shipcove_DB::ident( $p . self::ORDERS ) );
			$have = (int) Shipcove_DB::value( 'SELECT COALESCE(MAX(ID), 0) + 1 FROM ' . Shipcove_DB::ident( $posts ) );
			if ( $next > $have ) {
				// MySQL raises AUTO_INCREMENT to at least this, and never lowers it below MAX(ID) + 1.
				Shipcove_DB::q( 'ALTER TABLE ' . Shipcove_DB::ident( $posts ) . ' AUTO_INCREMENT = ' . $next );
			}
			$log( 'Kept the IDs of the live site\'s orders reserved, so new posts and orders never share one.' );
		}
		if ( in_array( 'comments', $kept, true ) && self::has_column( $posts, 'comment_count' ) ) {
			Shipcove_DB::q(
				'UPDATE ' . Shipcove_DB::ident( $posts ) . ' t SET t.comment_count = (SELECT COUNT(*) FROM ' . Shipcove_DB::ident( $p . 'comments' ) . " c WHERE c.comment_post_ID = t.ID AND c.comment_approved = '1')"
			);
			$log( 'Counted the comments kept from the live site for each post.' );
		}
	}

	/**
	 * Kept rows that point at something the published site does not have, as
	 * warnings: "3 comment(s) on posts that are not in the published site".
	 *
	 * @param string   $tmp  Staging prefix.
	 * @param string   $p    Production prefix.
	 * @param string[] $kept Tables that are really kept.
	 * @return string[]
	 */
	public static function orphan_warnings( $tmp, $p, array $kept ) {
		$out = array();
		foreach ( self::REFERENCES as list( $table, $col, $ref, $ref_col, $what ) ) {
			if ( ! in_array( $table, $kept, true ) || in_array( $ref, $kept, true ) ) {
				continue;
			}
			// The table pointed at comes from the package when it has one, otherwise production keeps its own.
			$target = Shipcove_DB::table_exists( $tmp . $ref ) ? $tmp . $ref : $p . $ref;
			if ( ! Shipcove_DB::table_exists( $target ) || ! self::has_column( $p . $table, $col ) || ! self::has_column( $target, $ref_col ) ) {
				continue;
			}
			$n = (int) Shipcove_DB::value(
				'SELECT COUNT(*) FROM ' . Shipcove_DB::ident( $p . $table ) . ' k WHERE k.' . Shipcove_DB::ident( $col ) . ' > 0'
				. ' AND NOT EXISTS (SELECT 1 FROM ' . Shipcove_DB::ident( $target ) . ' r WHERE r.' . Shipcove_DB::ident( $ref_col ) . ' = k.' . Shipcove_DB::ident( $col ) . ')'
			);
			if ( $n > 0 ) {
				$out[] = 'Kept from the live site: ' . $n . ' ' . $what . '. They are still there, but WordPress will not show them with any post or form.';
			}
			// A live post's ID can belong to a different post in the published site; rows on it then show with that post.
			if ( 'posts' === $ref && $target === $tmp . 'posts' && Shipcove_DB::table_exists( $p . 'posts' ) ) {
				$n = (int) Shipcove_DB::value(
					'SELECT COUNT(*) FROM ' . Shipcove_DB::ident( $p . $table ) . ' k'
					. ' JOIN ' . Shipcove_DB::ident( $p . 'posts' ) . ' a ON a.ID = k.' . Shipcove_DB::ident( $col )
					. ' JOIN ' . Shipcove_DB::ident( $tmp . 'posts' ) . ' b ON b.ID = a.ID'
					. ' WHERE a.post_type <> b.post_type OR a.post_name <> b.post_name'
				);
				if ( $n > 0 ) {
					$out[] = 'Kept from the live site: ' . $n . ' ' . self::moved_text( $table ) . '. Their ID belongs to a different post in the Studio site, so they now show with that post.';
				}
			}
		}
		if ( in_array( 'woocommerce_order_itemmeta', $kept, true ) && Shipcove_DB::table_exists( $tmp . 'posts' ) ) {
			$n = (int) Shipcove_DB::value(
				'SELECT COUNT(DISTINCT m.meta_value) FROM ' . Shipcove_DB::ident( $p . 'woocommerce_order_itemmeta' ) . ' m'
				. " WHERE m.meta_key IN ('_product_id', '_variation_id') AND m.meta_value > 0"
				. ' AND NOT EXISTS (SELECT 1 FROM ' . Shipcove_DB::ident( $tmp . 'posts' ) . ' t WHERE t.ID = m.meta_value)'
			);
			if ( $n > 0 ) {
				$out[] = 'Kept from the live site: orders name ' . $n . ' product(s) that are not in the published site. The orders keep their totals, but the products no longer link to them.';
			}
		}
		return $out;
	}

	/**
	 * What a "moved" warning calls the rows of a kept table.
	 *
	 * @param string $table A kept table that points at posts.
	 * @return string
	 */
	private static function moved_text( $table ) {
		return 'comments' === $table ? 'comment(s) on live posts' : 'WPForms entr(ies) for live forms';
	}

	/**
	 * Columns two tables share, in the first table's order.
	 *
	 * @param string $a A table.
	 * @param string $b Another table.
	 * @return string[]
	 */
	private static function common_columns( $a, $b ) {
		$names = function ( $t ) {
			return array_map(
				function ( $r ) {
					return $r['Field'];
				},
				Shipcove_DB::rows( 'SHOW COLUMNS FROM ' . Shipcove_DB::ident( $t ) )
			);
		};
		return array_values( array_intersect( $names( $a ), $names( $b ) ) );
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
}
