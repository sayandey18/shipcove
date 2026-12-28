<?php
/**
 * WP-CLI commands:
 *
 *   wp shipcove-site seed [<file>]
 *     Loads the approved website copy (seed/content.json, made from
 *     web/src/content/defaults.ts). Safe to run again: pages, questions and
 *     people are updated in place; the two menus and the contact form are
 *     rebuilt.
 *
 *   wp shipcove-site migrate-cards [--dry-run] [--force]
 *     Copies the old Cards post type into the new page repeaters, in order,
 *     then removes the old cards and placements from the database.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_CLI {

	public static function init(): void {
		if ( defined( 'WP_CLI' ) && WP_CLI ) {
			WP_CLI::add_command( 'shipcove-site seed', array( __CLASS__, 'seed' ) );
			WP_CLI::add_command( 'shipcove-site migrate-cards', array( __CLASS__, 'migrate_cards' ) );
		}
	}

	/**
	 * Loads the approved website content.
	 *
	 * ## OPTIONS
	 *
	 * [<file>]
	 * : The content file. Defaults to the plugin's seed/content.json.
	 *
	 * @param array<int, string> $args Positional arguments.
	 */
	public static function seed( array $args ): void {
		if ( ! function_exists( 'update_field' ) || ! class_exists( 'WPCF7_ContactForm' ) ) {
			WP_CLI::error( 'Secure Custom Fields and Contact Form 7 must be active.' );
		}

		$file = $args[0] ?? SHIPCOVE_SITE_DIR . '/seed/content.json';
		$data = json_decode( (string) file_get_contents( $file ), true ); // phpcs:ignore WordPress.WP.AlternativeFunctions.file_get_contents_file_get_contents
		if ( ! is_array( $data ) ) {
			WP_CLI::error( "Can't read $file" );
		}

		$synced = Shipcove_Site_Fields::sync();
		WP_CLI::log( 'Field groups imported from scf-json: ' . count( $synced ) );

		/** Saves top-level SCF fields of a group by key: field_sc_<group>_<name>. */
		$save_fields = static function ( string $group, array $fields, $target ): void {
			foreach ( $fields as $name => $value ) {
				if ( null === $value ) {
					continue;
				}
				$ok = update_field( "field_sc_{$group}_{$name}", $value, $target );
				if ( false === $ok && get_field( "field_sc_{$group}_{$name}", $target ) === null ) {
					WP_CLI::warning( "Field $group.$name was not saved" );
				}
			}
		};

		$upsert = static function ( string $type, string $title, array $extra = array(), string $slug = '' ): int {
			$found = get_posts(
				array(
					'post_type'   => $type,
					'post_status' => 'any',
					'numberposts' => 1,
					'name'        => $slug ? $slug : sanitize_title( $title ),
				)
			);
			$post = array(
				'post_type'   => $type,
				'post_title'  => $title,
				'post_status' => 'publish',
			) + $extra;
			if ( $slug ) {
				$post['post_name'] = $slug;
			}
			if ( $found ) {
				$post['ID'] = $found[0]->ID;
				return (int) wp_update_post( wp_slash( $post ), true );
			}
			return (int) wp_insert_post( wp_slash( $post ), true );
		};

		// Pages, one per website route. Their card lists are repeaters saved with the fields.
		$page_ids = array();
		foreach ( $data['pages'] as $slug => $page ) {
			$id = $upsert( 'page', $page['title'], array( 'post_content' => $page['content'] ?? '' ), $slug );
			$page_ids[ $slug ] = $id;
			$save_fields( $slug, $page['fields'], $id );
			WP_CLI::log( "Page $slug: #$id" );
		}
		update_option( 'show_on_front', 'page' );
		update_option( 'page_on_front', $page_ids['home'] ?? 0 );

		foreach ( $data['faqs'] as $i => $faq ) {
			$id = $upsert( 'sc_faq', $faq['question'], array( 'menu_order' => $i ) );
			$save_fields( 'faq', array( 'answer' => $faq['answer'] ), $id );
		}
		WP_CLI::log( 'FAQs: ' . count( $data['faqs'] ) );

		foreach ( $data['people'] as $i => $person ) {
			$id = $upsert( 'sc_person', $person['name'], array( 'menu_order' => $i ) );
			$save_fields(
				'person',
				array(
					'role'       => $person['role'],
					'bio'        => $person['bio'],
					'github_url' => $person['github_url'],
				),
				$id
			);
		}
		WP_CLI::log( 'People: ' . count( $data['people'] ) );

		// Menus: website pages become page links, everything else custom links.
		$page_for_url = static function ( string $url ) use ( $page_ids ): int {
			$path = wp_parse_url( $url, PHP_URL_PATH );
			if ( ! is_string( $path ) || str_contains( $url, '#' ) || preg_match( '#^https?://#', $url ) ) {
				return 0;
			}
			$slug = '/' === $path ? 'home' : trim( $path, '/' );
			return (int) ( $page_ids[ $slug ] ?? 0 );
		};
		$add_item = static function ( int $menu_id, string $label, string $url, int $parent = 0 ) use ( $page_for_url ): int {
			$page = $page_for_url( $url );
			$item = array(
				'menu-item-title'     => $label,
				'menu-item-status'    => 'publish',
				'menu-item-parent-id' => $parent,
			);
			if ( $page ) {
				$item += array(
					'menu-item-type'      => 'post_type',
					'menu-item-object'    => 'page',
					'menu-item-object-id' => $page,
				);
			} else {
				$item += array(
					'menu-item-type' => 'custom',
					'menu-item-url'  => $url,
				);
			}
			return (int) wp_update_nav_menu_item( $menu_id, 0, $item );
		};
		$fresh_menu = static function ( string $name ): int {
			$menu = wp_get_nav_menu_object( $name );
			if ( $menu ) {
				wp_delete_nav_menu( $menu->term_id );
			}
			return (int) wp_create_nav_menu( $name );
		};
		$primary = $fresh_menu( 'Primary' );
		foreach ( $data['menus']['primary'] as $item ) {
			$add_item( $primary, $item['label'], $item['url'] );
		}
		$footer = $fresh_menu( 'Secondary, top items are column titles' );
		foreach ( $data['menus']['footer'] as $group ) {
			// A group heading isn't a link on the website; give it the group's first link rather than '#'.
			$parent = $add_item( $footer, $group['title'], $group['items'][0]['url'] ?? '/' );
			foreach ( $group['items'] as $item ) {
				$add_item( $footer, $item['label'], $item['url'], $parent );
			}
		}
		set_theme_mod( 'nav_menu_locations', array( 'primary' => $primary, 'footer' => $footer ) );
		WP_CLI::log( 'Menus: primary and secondary' );

		// The Contact Form 7 form. Messages go to the contact email in Global.
		$cf = $data['contact_form'];
		$existing = WPCF7_ContactForm::find( array( 'title' => $cf['title'] ) );
		$form     = $existing ? $existing[0] : WPCF7_ContactForm::get_template( array( 'title' => $cf['title'] ) );
		$form->set_title( $cf['title'] );
		$recipient = str_contains( (string) $data['settings']['contact_email'], '@' ) ? $data['settings']['contact_email'] : '[_site_admin_email]';
		$mail      = $form->prop( 'mail' );
		$mail      = array_merge(
			is_array( $mail ) ? $mail : array(),
			array(
				'subject'            => '[_site_title] [your-topic]: message from [your-name]',
				'sender'             => '[_site_title] <wordpress@[_site_domain]>',
				'recipient'          => $recipient,
				'body'               => "From: [your-name] <[your-email]>\nTopic: [your-topic]\nIP address: [_remote_ip]\n\n[your-message]\n\n-- \nSent from the contact form on the Shipcove website.",
				'additional_headers' => 'Reply-To: [your-email]',
				'use_html'           => false,
			)
		);
		$messages = array_merge(
			(array) $form->prop( 'messages' ),
			array(
				'mail_sent_ok'     => 'Thanks, your message is on its way.',
				'mail_sent_ng'     => "Your message couldn't be sent. Please try again, or email us instead.",
				'validation_error' => 'Please check the highlighted fields.',
				'spam'             => "Your message couldn't be sent. Please try again, or email us instead.",
				'invalid_required' => 'Please fill in this field.',
				'invalid_email'    => 'Please enter a valid email address.',
			)
		);
		$form->set_properties(
			array(
				'form'     => Shipcove_Site_Contact::form_template( $cf['topics'] ),
				'mail'     => $mail,
				'mail_2'   => array_merge( (array) $form->prop( 'mail_2' ), array( 'active' => false ) ),
				'messages' => $messages,
			)
		);
		$form_id = (int) $form->save();
		$data['settings']['contact_form_id'] = $form_id;
		WP_CLI::log( "Contact form: #$form_id (recipient $recipient)" );

		$save_fields( 'settings', $data['settings'], 'option' );
		WP_CLI::log( 'Global settings saved' );

		flush_rewrite_rules();
		WP_CLI::success( 'Seeded the approved website content.' );
	}

	/**
	 * Copies the old Cards post type into the page repeaters and removes it.
	 *
	 * ## OPTIONS
	 *
	 * [--dry-run]
	 * : Report what would be copied and deleted, without changing anything.
	 *
	 * [--force]
	 * : Overwrite a repeater that already has rows.
	 *
	 * @param array<int, string> $args Positional arguments.
	 * @param array<string, mixed> $assoc_args Named arguments.
	 */
	public static function migrate_cards( array $args, array $assoc_args ): void {
		unset( $args );
		if ( ! function_exists( 'update_field' ) ) {
			WP_CLI::error( 'Secure Custom Fields must be active.' );
		}
		$dry_run = (bool) ( WP_CLI\Utils\get_flag_value( $assoc_args, 'dry-run', false ) );
		$force   = (bool) ( WP_CLI\Utils\get_flag_value( $assoc_args, 'force', false ) );

		if ( $dry_run ) {
			WP_CLI::log( 'Dry run: nothing will be written or deleted.' );
		}

		// The old post type and taxonomy are no longer registered, so register
		// them for this command to let WordPress read and delete their data.
		if ( ! post_type_exists( 'sc_card' ) ) {
			register_post_type(
				'sc_card',
				array(
					'public'   => false,
					'show_ui'  => false,
					'supports' => array( 'title' ),
				)
			);
		}
		if ( ! taxonomy_exists( 'sc_placement' ) ) {
			register_taxonomy(
				'sc_placement',
				'sc_card',
				array(
					'public'       => false,
					'show_ui'      => false,
					'hierarchical' => true,
				)
			);
		}

		// Ensure the page field groups (with their repeaters) are imported.
		Shipcove_Site_Fields::sync();

		$all_cards = get_posts(
			array(
				'post_type'   => 'sc_card',
				'post_status' => 'any',
				'numberposts' => -1,
				'orderby'     => array( 'menu_order' => 'ASC', 'ID' => 'ASC' ),
			)
		);

		$by_placement = array();
		$drafts       = array();
		$unplaced     = array();
		$multi        = array();
		$unknown      = array();

		foreach ( $all_cards as $post ) {
			$terms = wp_get_object_terms( $post->ID, 'sc_placement', array( 'fields' => 'slugs' ) );
			$terms = is_array( $terms ) ? array_values( array_filter( $terms, 'is_string' ) ) : array();
			$label = sprintf( '#%d %s', $post->ID, $post->post_title );
			if ( 'publish' !== $post->post_status ) {
				$drafts[] = "$label ({$post->post_status})";
				continue;
			}
			if ( 0 === count( $terms ) ) {
				$unplaced[] = $label;
				continue;
			}
			if ( count( $terms ) > 1 ) {
				$multi[] = "$label (" . implode( ', ', $terms ) . ')';
				continue;
			}
			if ( ! isset( Shipcove_Site_Config::REPEATERS[ $terms[0] ] ) ) {
				$unknown[] = "$label ({$terms[0]})";
				continue;
			}
			$by_placement[ $terms[0] ][] = $post;
		}

		$affected = array();
		$migrated = 0;
		foreach ( Shipcove_Site_Config::REPEATERS as $placement => $target ) {
			$page = get_page_by_path( $target['page'] );
			if ( ! $page ) {
				WP_CLI::warning( "$placement: page '{$target['page']}' not found, skipped." );
				continue;
			}
			$rows     = $by_placement[ $placement ] ?? array();
			$existing = get_field( $target['field'], $page->ID );
			if ( is_array( $existing ) && count( $existing ) > 0 && ! $force ) {
				WP_CLI::warning( "$placement: repeater '{$target['field']}' already has " . count( $existing ) . ' row(s), skipped (use --force to overwrite).' );
				continue;
			}
			$out = array();
			foreach ( $rows as $post ) {
				$out[] = array(
					'title'      => html_entity_decode( get_the_title( $post ), ENT_QUOTES ),
					'body'       => (string) get_post_meta( $post->ID, 'body', true ),
					'icon'       => (string) get_post_meta( $post->ID, 'icon', true ),
					'visual'     => (string) get_post_meta( $post->ID, 'visual', true ),
					'badge'      => (string) get_post_meta( $post->ID, 'badge', true ),
					'link_label' => (string) get_post_meta( $post->ID, 'link_label', true ),
					'link_url'   => (string) get_post_meta( $post->ID, 'link_url', true ),
				);
			}
			$migrated += count( $out );
			if ( $dry_run ) {
				WP_CLI::log( "$placement: would copy " . count( $out ) . " card(s) into {$target['page']}.{$target['field']}." );
				continue;
			}
			update_field( "field_sc_{$target['page']}_{$target['field']}", $out, $page->ID );
			$affected[ $target['page'] ] = true;
			WP_CLI::log( "$placement: copied " . count( $out ) . " card(s) into {$target['page']}.{$target['field']}." );
		}

		// Report cards that were not copied.
		$report = static function ( string $label, array $items ): void {
			if ( ! $items ) {
				return;
			}
			WP_CLI::warning( "$label (" . count( $items ) . '): ' . implode( '; ', $items ) );
		};
		$report( 'Drafts not copied', $drafts );
		$report( 'Cards with no placement not copied', $unplaced );
		$report( 'Cards with several placements not copied', $multi );
		$report( 'Cards with an unknown placement not copied', $unknown );

		$placement_terms = get_terms(
			array(
				'taxonomy'   => 'sc_placement',
				'hide_empty' => false,
			)
		);
		$term_count = is_array( $placement_terms ) ? count( $placement_terms ) : 0;

		if ( $dry_run ) {
			WP_CLI::log( 'Would delete ' . count( $all_cards ) . " old card(s) and $term_count placement term(s)." );
			WP_CLI::success( 'Dry run finished.' );
			return;
		}

		// Remove the old post type data (the cards and their placements).
		$deleted = 0;
		foreach ( $all_cards as $post ) {
			if ( wp_delete_post( $post->ID, true ) ) {
				++$deleted;
			}
		}
		foreach ( is_array( $placement_terms ) ? $placement_terms : array() as $term ) {
			wp_delete_term( $term->term_id, 'sc_placement' );
		}
		WP_CLI::log( "Deleted $deleted old card(s) and $term_count placement term(s)." );

		if ( $affected ) {
			foreach ( array_keys( $affected ) as $slug ) {
				Shipcove_Site_Revalidate::queue(
					array(
						'type' => 'page',
						'slug' => $slug,
					)
				);
			}
			Shipcove_Site_Revalidate::flush();
			Shipcove_Site_Revalidate::deliver();
		}

		WP_CLI::success( "Migrated $migrated card(s) into repeaters." );
	}
}
