/**
 * Groups of tables a publish can keep from the live site instead of replacing
 * them with the Studio site's (PROTOCOL.md §6.6). The server takes plain table
 * names; these groups are how people choose them.
 */
export interface KeepGroup {
  id: 'comments' | 'orders' | 'forms';
  label: string;
  /** Table names without the prefix, sent as options.keepTables. */
  tables: readonly string[];
  /** The group is offered when the site has at least one of these tables. */
  detect: readonly string[];
  /** Needs the live site's user accounts kept too (preserveUsers). */
  needsUsers: boolean;
}

export type KeepGroupId = KeepGroup['id'];

export const KEEP_GROUPS: readonly KeepGroup[] = [
  {
    id: 'comments',
    label: 'Comments',
    tables: ['comments', 'commentmeta'],
    detect: ['comments'],
    needsUsers: false,
  },
  {
    id: 'orders',
    label: 'WooCommerce orders',
    // High-performance order storage: orders with their items and addresses, the
    // reports tables built from them, download permissions and saved payment methods.
    tables: [
      'wc_orders',
      'wc_orders_meta',
      'wc_order_addresses',
      'wc_order_operational_data',
      'woocommerce_order_items',
      'woocommerce_order_itemmeta',
      'wc_order_stats',
      'wc_order_product_lookup',
      'wc_order_tax_lookup',
      'wc_order_coupon_lookup',
      'wc_customer_lookup',
      'woocommerce_downloadable_product_permissions',
      'woocommerce_payment_tokens',
      'woocommerce_payment_tokenmeta',
    ],
    detect: ['wc_orders'],
    needsUsers: true,
  },
  {
    id: 'forms',
    label: 'Form entries',
    // Gravity Forms, Formidable and WPForms keep entries in tables of their own.
    tables: ['gf_entry', 'gf_entry_meta', 'gf_entry_notes', 'frm_items', 'frm_item_metas', 'wpforms_entries', 'wpforms_entry_fields', 'wpforms_entry_meta'],
    detect: ['gf_entry', 'frm_items', 'wpforms_entries'],
    needsUsers: false,
  },
];

/** The groups a site with these tables (full names, with the prefix) can keep. */
export function keepGroupsFor(tables: readonly string[], prefix: string): KeepGroupId[] {
  const names = new Set(tables.filter((t) => t.startsWith(prefix)).map((t) => t.slice(prefix.length)));
  return KEEP_GROUPS.filter((g) => g.detect.some((t) => names.has(t))).map((g) => g.id);
}

/** Table names for chosen groups, in a stable order and without repeats. Unknown ids are ignored. */
export function keepTablesFor(ids: readonly string[]): string[] {
  const out = new Set<string>();
  for (const group of KEEP_GROUPS) if (ids.includes(group.id)) for (const t of group.tables) out.add(t);
  return [...out].sort();
}
