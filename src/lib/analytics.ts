/**
 * Searwise analytics events. Names follow Shakewise's, so the two apps can share PostHog charts later.
 * Until PostHog is added to Searwise, track() does nothing; screens call it now so the events are
 * already in place when it's switched on.
 */
export type SignInSource = 'header' | 'save_dish' | 'ingredients' | 'invoice' | 'inventory' | 'mise' | 'temps' | 'team_invite' | 'pricing' | 'arrival' | 'unsaved_banner' | 'menu_report';

type Events = {
  sign_in_opened: { from: SignInSource };
  sign_in_link_requested: { from: SignInSource };
  sign_in_code_used: { from: SignInSource };
  sign_in_provider_clicked: { provider: 'google' | 'apple'; from: SignInSource };
  signed_in: Record<string, never>;
  ingredient_saved: { category: string; is_new: boolean; signed_in: boolean };
  ingredient_deleted: { category: string };
  dish_saved: { is_new: boolean; lines: number };
  menu_list_viewed: { list: string; dishes: number };
  contact_opened: { place: 'top' | 'bottom' };
  contact_sent: { place: 'top' | 'bottom'; signed_in: boolean };
  help_opened: { signed_in: boolean };
  help_asked: { source: 'list' | 'ai' | 'signed_out'; topic?: string };
  help_answered: { source: 'ai' };
  menu_course_set: { course: string };
  menu_signature_set: { on: boolean };
  guest_items_moved: { ingredients: number; dishes: number };
  invoice_scan_started: { kind: 'pdf' | 'photo' };
  invoice_sample_opened: Record<string, never>;
  app_switch_started: { signed_in: boolean; from?: 'header' | 'the_pass' };
  the_pass_viewed: { venues: number };
  venue_opened: { from: 'the_pass'; venues: number };
  venue_added: { venues: number };
  /** Team access: a link made, opened, used; someone removed or leaving. */
  inventory_draft_resumed: { counted: number };
  sales_report_started: { kind: string };
  sales_report_read: { lines: number; matched: number };
  sales_report_applied: { dishes: number };
  sales_report_saved: { dishes: number; where: 'count' | 'next_count' };
  food_cost_compare_viewed: { grain: string; category: string };
  inventory_dates_picked: { custom: boolean };
  inventory_received_updated: { items: number };
  month_totals_read: { found: number };
  inventory_demo_shown: Record<string, never>;
  menu_exported: { format: 'xlsx' | 'pdf'; list: string };
  unsaved_banner_shown: { ingredients: number; dishes: number };
  arrival_hero_shown: { from: 'instagram' };
  arrival_costed: { from: 'instagram' };
  arrival_hero_skip: { from: 'instagram' };
  arrival_hero_try: { from: 'instagram' };
  inventory_demo_save_clicked: { counted: number; seconds: number };
  /** The homepage pricing cards: which button, and whether the visitor was signed in. */
  pricing_cta_clicked: { plan: 'free' | 'pro'; signed_in: boolean; place: 'home' | 'pricing_page' };
  /** The hero buttons under the headline (regular homepage and the Instagram screen). */
  hero_cta_clicked: { cta: 'start_free' | 'see_pro'; place: 'header' | 'instagram' };
  month_totals_saved: { from_file: boolean; replaced: boolean };
  month_totals_removed: Record<string, never>;
  uploads_opened: { uploads: number };
  uploads_view_changed: { grain: string; show: string };
  uploads_exported: { format: string };
  upload_deleted: { kind: string };
  waste_logged: { reason: string; backdated: boolean };
  waste_removed: { reason: string };
  invoice_date_fixed: { cleared: boolean; earlier: boolean };
  team_invite_created: { role: 'manager' | 'staff' };
  team_invite_opened: { signed_in: boolean };
  team_joined: { role: string };
  team_join_failed: Record<string, never>;
  team_member_removed: { self: boolean };
  team_role_changed: { role: 'manager' | 'staff' };
  app_switch_arrived: Record<string, never>;
  inventory_count_saved: { lines: number; with_sales: boolean; prep?: number };
  deliveries_logged: { lines: number };
  invoice_saved: { added: number; updated: number; failed: number; rises: number; dishes_over: number };
  inventory_import_started: { kind: 'excel' | 'csv' | 'pdf' | 'photo' | 'google_sheets' };
  inventory_import_read: { via: 'sheet' | 'ai'; rows: number };
  inventory_imported: { lines: number; new_items: number; matched: number };
  count_sheet_printed: { items: number };
  order_sent: { how: 'copy' | 'share' | 'email'; items: number };
  prep_list_added: { items: number };
  install_opened: { how: 'prompt' | 'tip' | 'auto_tip' | 'steps'; layout?: string };
  install_choice: { outcome: 'accepted' | 'dismissed' };
  app_installed: Record<string, never>;
  search_opened: { kind: 'dish' | 'ingredient' | 'tool'; chars: number };
  handoff_written: { lines: number };
  handoff_seen: Record<string, never>;
  today_opened: { item: string; tab: string };
  temp_logged: { kind: string; ok: boolean };
  temp_log_downloaded: { days: number; readings: number };
  prep_labels_printed: { labels: number; items: number };
  recipe_card_downloaded: { which: 'one' | 'all'; scale: number; cards: number };
  inventory_exported: { format: 'excel' | 'pdf' | 'google_sheets'; combined?: boolean };
  voice_count_listening: { keyboard: boolean };
  voice_count_read: { lines: number; matched: number; seconds: number };
  voice_count_applied: { items: number };
  matrix_checked: { allergens: number; from: 'plate' | 'matrix' };
  matrix_exported: { format: 'print' | 'pdf'; dishes: number };
  checkout_returned: { result: 'success' | 'cancelled' };
  upgrade_clicked: { product: string };
  billing_portal_opened: { product: string };
  mise_listening: Record<string, never>;
  mise_mic_problem: { problem: string };
  mise_keyboard_mic: Record<string, never>;
  mise_saved: { notes: number; todos: number; signed_in: boolean };
};

export function track<E extends keyof Events>(event: E, props: Events[E]): void {
  void event;
  void props;
}
