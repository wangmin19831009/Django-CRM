import { m } from '#lib/paraglide/messages.js';
/**
 * The line under an installed app that has an update. The server also flags
 * an update at the installed version, when a skipped module has since been
 * switched on, so a version alone would read "Version 2 adds more" under v2.
 */
export function updateLine(app: { version?: unknown; installedVersion?: unknown }) {
  const version = app.version == null ? '' : String(app.version);
  const installed = app.installedVersion == null ? '' : String(app.installedVersion);
  if (version && version === installed) {
    return m.apps_an_update_adds_the_parts_skipped_while_a_module_was_off();
  }
  return version ? m.apps_version_adds_more({ version }) : m.apps_an_update_adds_more();
}
