import { m } from '#lib/paraglide/messages.js';
import { localizedLabels } from '#lib/v2/labels.js';
/**
 * Connected apps on screen, browser-safe. The navigation entry shows for an
 * admin where custom objects are offered (`data.customObjects` is not null).
 */
export const CONNECTED_APPS_HREF = '/settings/connected-apps';

const RESOURCE_WORDS = localizedLabels({
  opportunities: m.nav_deals,
  cases: m.nav_tickets,
  objects: m.connected_apps_custom_records,
  leads: m.nav_leads,
  contacts: m.nav_contacts,
  accounts: m.nav_accounts,
  tasks: m.nav_tasks,
  invoices: m.nav_invoices,
  hooks: m.settings_connected_apps_subscriptions
});

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** `leads:read` as "Leads: read"; a string with no action is shown as it is. */
export function scopeLabel(scope: string): string {
  const [resource, action] = scope.split(':');
  const noun = scopeResourceLabel(resource);
  if (action === 'read') return m.connected_apps_scope_can_read({ resource: noun });
  if (action === 'write') return m.connected_apps_scope_can_write({ resource: noun });
  return action ? m.connected_apps_scope_label({ resource: noun, action }) : noun;
}

export function scopeResourceLabel(resource: string): string {
  return RESOURCE_WORDS[resource] ?? capital(resource.replace(/_/g, ' '));
}

/** What an app named `name` is called on screen. */
export function kindLabel(kind: { kind: string; name: string | null }): string {
  return kind.name ?? m.connected_apps_another_app();
}

export const MAX_APP_NAME = 60;

export const KEY_NOTICE = 'Copy this key now. It will not be shown again.';

export const replaceSentence = (name: string) => m.connected_apps_replace_confirmation({ name });

export const disconnectSentence = (name: string) =>
  m.connected_apps_disconnect_confirmation({ name });

/** "Never" for an app that has made no request; otherwise `when` of the date. */
export const lastUsedLabel = (at: string | null, when: (at: string) => string) =>
  at ? when(at) : m.crm_leads_never();
