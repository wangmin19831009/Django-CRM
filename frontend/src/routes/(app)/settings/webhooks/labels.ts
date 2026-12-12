import { m } from '#lib/paraglide/messages.js';
import { localizedLabels } from '#lib/v2/labels.js';

export const webhookFormatLabel = localizedLabels({
  json: m.settings_webhooks_format_json,
  slack: m.settings_webhooks_format_slack,
  teams: m.settings_webhooks_format_teams
});

const shortFormatLabel = localizedLabels({
  json: m.settings_webhooks_format_json_short,
  slack: m.settings_webhooks_format_slack_short,
  teams: m.settings_webhooks_format_teams_short
});

export function webhookFormatName(format: string) {
  return shortFormatLabel[format] ?? format;
}
