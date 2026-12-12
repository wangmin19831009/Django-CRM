<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { DOCS_WEBHOOKS, WEBHOOK_FORMATS } from '#lib/v2/lead-alerts.js';
  import { localizedLabels } from '#lib/v2/labels.js';
  import { webhookFormatLabel } from './labels.js';

  const endpointExample = 'https://hooks.zapier.com/hooks/catch/...';
  /**
   * The fields a webhook is made of, shared by the create panel and the edit
   * panel so the two cannot drift. The event checkboxes are drawn from the
   * catalogue the API returns, grouped by module; the serializer is what
   * refuses a name outside it.
   */
  let {
    catalogue,
    values = {},
    idPrefix
  }: {
    catalogue: { module: string; label: string; events: string[] }[];
    values?: { url?: string; description?: string; format?: string; events?: string[] };
    idPrefix: string;
  } = $props();

  // A stored format outside the list keeps an option, or the select would
  // submit its first entry in its place.
  let unknownFormat = $derived(
    values.format && !WEBHOOK_FORMATS.some((f) => f.value === values.format) ? values.format : ''
  );

  let chosen = $derived(new Set(values.events ?? []));

  const eventLabel = localizedLabels({
    created: m.settings_webhooks_event_created,
    updated: m.settings_webhooks_event_updated,
    deleted: m.settings_webhooks_event_deleted,
    won: m.settings_webhooks_event_won,
    lost: m.settings_webhooks_event_lost,
    comment_added: m.settings_webhooks_event_comment_added,
    paid: m.settings_webhooks_event_paid
  });

  /** "ticket.comment_added" reads as "Comment added". */
  const actionLabel = (name: string) => {
    const action = name.split('.')[1] ?? name;
    return (
      eventLabel[action] ?? (action.charAt(0).toUpperCase() + action.slice(1)).replaceAll('_', ' ')
    );
  };
</script>

<div class="wh-fields">
  <div class="v2-field">
    <label for="{idPrefix}-url">{m.settings_webhooks_endpoint_url()}</label>
    <input
      id="{idPrefix}-url"
      name="url"
      type="url"
      required
      maxlength="500"
      inputmode="url"
      autocomplete="off"
      class="v2-input"
      placeholder={endpointExample}
      value={values.url ?? ''}
    />
    <span class="v2-sub" style="font-size:11.5px">
      {m.settings_webhooks_endpoint_url_hint()}
    </span>
  </div>

  <div class="v2-field">
    <label for="{idPrefix}-description">{m.settings_webhooks_description_prompt()}</label>
    <input
      id="{idPrefix}-description"
      name="description"
      maxlength="255"
      class="v2-input"
      placeholder={m.settings_webhooks_description_example()}
      value={values.description ?? ''}
    />
  </div>

  <div class="v2-field">
    <label for="{idPrefix}-format">{m.settings_webhooks_format()}</label>
    <select id="{idPrefix}-format" name="format" class="v2-input">
      {#each WEBHOOK_FORMATS as f (f.value)}
        <option value={f.value} selected={(values.format ?? 'json') === f.value}
          >{webhookFormatLabel[f.value] ?? f.label}</option
        >
      {/each}
      {#if unknownFormat}
        <option value={unknownFormat} selected
          >{m.settings_webhooks_current_format({ format: unknownFormat })}</option
        >
      {/if}
    </select>
    <p class="v2-hint">
      {m.settings_webhooks_teams_format_hint()}
      <a href={DOCS_WEBHOOKS} target="_blank" rel="noopener noreferrer"
        >{m.settings_webhooks_read_more()}</a
      >
    </p>
  </div>

  <fieldset class="wh-events">
    <legend class="v2-label">{m.settings_webhooks_events()}</legend>
    {#each catalogue as group (group.module)}
      <div class="wh-group">
        <div class="wh-group-label">{group.label}</div>
        <div class="wh-boxes">
          {#each group.events as name (name)}
            <label class="wh-box">
              <input type="checkbox" name="events" value={name} checked={chosen.has(name)} />
              <span>{actionLabel(name)}</span>
            </label>
          {/each}
        </div>
      </div>
    {/each}
  </fieldset>
</div>

<style>
  .wh-fields {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .wh-events {
    border: 0;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .wh-group-label {
    font-size: 12px;
    font-weight: 600;
    margin-bottom: 4px;
  }
  .wh-boxes {
    display: flex;
    flex-wrap: wrap;
    gap: 2px 14px;
  }
  /* 44px tall so each box is a thumb-sized target on a phone. */
  .wh-box {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: 44px;
    font-size: 13px;
    font-weight: 400;
  }
  .wh-box input {
    width: 18px;
    height: 18px;
  }
</style>
