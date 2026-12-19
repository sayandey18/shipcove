<?php
/**
 * Plugin Name:       Shipcove Site
 * Description:       Runs this WordPress as the headless CMS of the Shipcove website: content types, Secure Custom Fields groups, a small read-only REST API, change notifications and draft preview for the Next.js site.
 * Version:           0.1.0
 * Requires at least: 7.1
 * Requires PHP:      8.3
 * Requires Plugins:  secure-custom-fields, contact-form-7
 * Author:            Shipcove
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       shipcove-site
 *
 * Settings live in wp-config.php, never in the database:
 *   SHIPCOVE_SITE_FRONTEND_URL      The public Next.js site, e.g. https://shipcove.example
 *   SHIPCOVE_SITE_WEBHOOK_URL       Optional. Where change notifications go (default: FRONTEND_URL/api/revalidate)
 *   SHIPCOVE_SITE_REVALIDATE_SECRET Shared with REVALIDATE_SECRET on Vercel
 *   SHIPCOVE_SITE_PREVIEW_SECRET    Shared with PREVIEW_SECRET on Vercel
 *   SHIPCOVE_SITE_FORWARD_SECRET    Shared with CONTACT_FORWARD_SECRET on Vercel
 *
 * @package ShipcoveSite
 */

defined( 'ABSPATH' ) || exit;

const SHIPCOVE_SITE_VERSION = '0.1.0';
define( 'SHIPCOVE_SITE_DIR', __DIR__ );

require_once __DIR__ . '/includes/class-config.php';
require_once __DIR__ . '/includes/class-content-types.php';
require_once __DIR__ . '/includes/class-fields.php';
require_once __DIR__ . '/includes/class-rest.php';
require_once __DIR__ . '/includes/class-headless.php';
require_once __DIR__ . '/includes/class-revalidate.php';
require_once __DIR__ . '/includes/class-preview.php';
require_once __DIR__ . '/includes/class-contact.php';
require_once __DIR__ . '/includes/class-admin.php';
require_once __DIR__ . '/includes/class-cli.php';

Shipcove_Site_Content_Types::init();
Shipcove_Site_Fields::init();
Shipcove_Site_Rest::init();
Shipcove_Site_Headless::init();
Shipcove_Site_Revalidate::init();
Shipcove_Site_Preview::init();
Shipcove_Site_Contact::init();
Shipcove_Site_Admin::init();
Shipcove_Site_CLI::init();

register_activation_hook( __FILE__, array( 'Shipcove_Site_Content_Types', 'activate' ) );
