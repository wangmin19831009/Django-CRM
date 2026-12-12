import { m } from '#lib/paraglide/messages.js';
/** Private apps on screen, browser-safe: the fixed copy and plain-word access. */
import { scopeResourceLabel } from '#lib/v2/connected-apps.js';

export const NOT_REVIEWED =
  'BottleCRM has not reviewed this app. Install it only if you trust whoever sent you the file.';
export const TRUST_LABEL = 'I trust whoever wrote this app';

/** The consent screen's access block, as the preview sends it. */
export type Access = { scopes: string[]; added: string[]; removed: string[] };

/** The scopes the app held before: the new list, less what it adds, plus what it drops. */
export const previousScopes = (access: Access): string[] => [
  ...access.scopes.filter((s) => !access.added.includes(s)),
  ...access.removed
];

/** Whether applying keeps the app's key: an update of an app that already held access. */
export const keepsKey = (mode: string, access: Access): boolean =>
  mode === 'upgrade' && previousScopes(access).length > 0;

/** The removal confirmation, naming only what the app has. */
export function removeSentence(name: string, has: { objects: boolean; key: boolean }): string {
  const out = [m.settings_apps_remove_question({ name })];
  if (has.objects) {
    out.push(m.private_apps_remove_objects());
  }
  if (has.key) out.push(m.private_apps_its_key_stops_working_and_its_subscriptions_are_deleted());
  return out.join(' ');
}

const names = (scopes: string[], action: string) =>
  scopes
    .filter((scope) => scope.endsWith(`:${action}`))
    .map((scope) => scope.slice(0, -(action.length + 1)))
    .filter((resource) => action !== 'write' || resource !== 'hooks')
    .map(scopeResourceLabel);

/**
 * What a set of approved scopes means, one sentence each. Empty for no access.
 * `keeps` is true when the app's existing key carries the new scopes.
 */
export function accessSentences(scopes: string[], keeps = false): string[] {
  if (!scopes.length) return [];
  const out: string[] = [];
  const reads = names(scopes, 'read').join(', ');
  const writes = names(scopes, 'write');
  if (reads) out.push(m.private_apps_access_read({ records: reads }));
  if (writes.length) out.push(m.private_apps_access_write({ records: writes.join(', ') }));
  if (scopes.some((s) => s.startsWith('objects:'))) {
    out.push(m.private_apps_object_access());
  }
  if (scopes.includes('hooks:write')) {
    out.push(m.private_apps_it_receives_events_about_the_records_it_may_read());
  }
  out.push(keeps ? m.private_apps_existing_key_access() : m.private_apps_new_key_access());
  return out;
}

/** The custom objects line, or null when the app needs no new place. */
export function objectsLine(objects: { needed: number; included: number; used: number }) {
  if (!objects.needed) return null;
  return m.private_apps_objects_capacity({
    needed: objects.needed,
    included: objects.included,
    used: objects.used
  });
}

/** The consent screen's first line: install, update or install again. */
export function modeLine(mode: string, version: number, installed: number | null): string {
  if (mode === 'upgrade') {
    return installed
      ? m.private_apps_update_from({ installed, version })
      : m.private_apps_update_to({ version });
  }
  if (mode === 'install_again') return m.private_apps_install_again({ version });
  return m.private_apps_install_version({ version });
}

/** The page title once the app is applied. */
export const appliedTitle = (mode: string) =>
  mode === 'upgrade' ? m.crm_contacts_updated() : m.settings_apps_installed();

/**
 * What happened to the key when an apply returned none; empty when there is
 * nothing to say, as after an update of an app that never held access.
 */
export function noNewKeyLine(mode: string, asksAccess: boolean, hadAccess: boolean): string {
  if (mode !== 'upgrade') return m.private_apps_it_asked_for_no_access_so_no_key_was_made();
  if (!hadAccess) return '';
  return asksAccess
    ? m.private_apps_key_kept()
    : m.private_apps_it_no_longer_has_access_so_its_key_has_stopped_working();
}
