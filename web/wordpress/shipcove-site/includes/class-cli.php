<?php
/**
 * WP-CLI command that loads the approved website copy (seed/content.json,
 * made from web/src/content/defaults.ts) into WordPress:
 *
 *   wp shipcove-site seed [<file>]
 *
 * Safe to run again: pages, cards, questions and people are updated in place,
 * matched by slug or title; the two menus and the contact form are rebuilt.
 * Use it on a fresh install, locally or on the live CMS.
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

final class Shipcove_Site_CLI {

	public static function init(): void {
		if ( defined( 'WP_CLI' ) && WP_CLI ) {
			WP_CLI::add_command( 'shipcove-site seed', array( __CLASS__, 'seed' ) );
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

		Shipcove_Site_Content_Types::activate();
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

		// Pages, one per website route.
		$page_ids = array();
		foreach ( $data['pages'] as $slug => $page ) {
			$id = $upsert( 'page', $page['title'], array( 'post_content' => $page['content'] ?? '' ), $slug );
			$page_ids[ $slug ] = $id;
			$save_fields( $slug, $page['fields'], $id );
			WP_CLI::log( "Page $slug: #$id" );
		}
		update_option( 'show_on_front', 'page' );
		update_option( 'page_on_front', $page_ids['home'] ?? 0 );

		// Cards, in order, with their placement.
		foreach ( $data['cards'] as $placement => $cards ) {
			foreach ( $cards as $i => $card ) {
				$id = $upsert( 'sc_card', $card['title'], array( 'menu_order' => $i ), $placement . '-' . sanitize_title( $card['title'] ) );
				wp_set_object_terms( $id, $placement, 'sc_placement' );
				unset( $card['title'] );
				$save_fields( 'card', $card, $id );
			}
			WP_CLI::log( "Cards $placement: " . count( $cards ) );
		}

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
		$primary = $fresh_menu( 'Website header' );
		foreach ( $data['menus']['primary'] as $item ) {
			$add_item( $primary, $item['label'], $item['url'] );
		}
		$footer = $fresh_menu( 'Website footer' );
		foreach ( $data['menus']['footer'] as $group ) {
			// A group heading isn't a link on the website; give it the group's first link rather than '#'.
			$parent = $add_item( $footer, $group['title'], $group['items'][0]['url'] ?? '/' );
			foreach ( $group['items'] as $item ) {
				$add_item( $footer, $item['label'], $item['url'], $parent );
			}
		}
		set_theme_mod( 'nav_menu_locations', array( 'primary' => $primary, 'footer' => $footer ) );
		WP_CLI::log( 'Menus: header and footer' );

		// The Contact Form 7 form. Messages go to the contact email in Site settings.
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
		WP_CLI::log( 'Site settings saved' );

		flush_rewrite_rules();
		WP_CLI::success( 'Seeded the approved website content.' );
	}
}
