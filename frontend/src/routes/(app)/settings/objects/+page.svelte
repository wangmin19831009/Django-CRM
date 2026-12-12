<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  /**
   * Custom objects: org-defined record types. Admins add and manage them
   * here; members reach the records from the sidebar.
   */
  import { resolve } from '$app/paths';
  import { asInternalPath } from '#lib/utils/paths.js';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SettingsCrumb from '#lib/v2/components/SettingsCrumb.svelte';
  import SettingsFormPanel from '#lib/v2/components/SettingsFormPanel.svelte';
  import StatCard from '#lib/v2/components/StatCard.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import { objectLimit, suggestKey } from '#lib/v2/custom-objects.js';
  import { billingHref } from '#lib/v2/billing.js';
  import { count } from '#lib/v2/format.js';
  import { Plus } from '@lucide/svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let creating = $state(false);
  let label = $state('');
  let key = $state('');
  let keyEdited = $state(false);

  let objects = $derived(data.answer.objects);
  let archived = $derived(objects.filter((o) => !o.is_active).length);
  let limit = $derived(objectLimit(data.answer));
  let canAdd = $derived(data.can_edit && data.answer.has_custom_objects);
  let plansHref = $derived(billingHref(data));

  function openCreate() {
    label = '';
    key = '';
    keyEdited = false;
    creating = true;
  }

  function onLabel(event: Event) {
    label = (event.currentTarget as HTMLInputElement).value;
    if (!keyEdited) key = suggestKey(label, 28);
  }
</script>

<PageHeader title={m.settings_objects_title()}>
  {#snippet crumb()}<SettingsCrumb />{/snippet}
  {#snippet sub()}
    {#each messageParts(({ count }) => m.settings_objects_in_use_count( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(objects.length - archived)}</span>
      {/if}
    {/each}
  {/snippet}
  {#snippet actions()}
    {#if canAdd && !creating}
      <button class="v2-btn v2-btn-primary" onclick={openCreate}
        ><Plus />{m.settings_objects_new()}</button
      >
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-pad" style="padding-top:16px;flex:none">
  <div class="v2-stats">
    <StatCard
      label={m.settings_objects_active_count()}
      value={count(objects.length - archived)}
      tone="ink"
    />
    <StatCard label={m.settings_objects_archived()} value={count(archived)} tone="slate" />
    <StatCard
      label={m.settings_objects_used_count()}
      value={count(objects.length)}
      tone="slate"
      detail={m.settings_objects_usage_limit({ count: limit })}
    />
  </div>
</div>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-bottom:32px">
    {#if data.can_edit && !data.answer.has_custom_objects}
      <p class="v2-sub" style="font-size:12.5px;margin:0 0 16px;max-width:66ch">
        {m.settings_objects_plan_unavailable_detail()}
        {#if plansHref}
          <a href={resolve(asInternalPath(plansHref))}>{m.settings_objects_see_plans()}</a>
        {/if}
      </p>
    {/if}

    {#if creating && canAdd}
      <SettingsFormPanel
        title={m.settings_objects_create_title()}
        action="?/create"
        error={form?.create?.error}
        submitLabel={m.settings_objects_create_submit()}
        oncancel={() => (creating = false)}
        ondone={() => (creating = false)}
      >
        {#snippet fields()}
          <div class="v2-field">
            <label for="o-label">{m.settings_objects_name_singular()}</label>
            <input
              id="o-label"
              class="v2-input"
              name="label"
              maxlength="64"
              required
              placeholder={m.settings_objects_name_singular_example()}
              value={label}
              oninput={onLabel}
            />
          </div>
          <div class="v2-field">
            <label for="o-plural">{m.settings_objects_name_plural()}</label>
            <input
              id="o-plural"
              class="v2-input"
              name="label_plural"
              maxlength="64"
              required
              placeholder={m.settings_objects_name_plural_example()}
            />
          </div>
          <div class="v2-field">
            <label for="o-key">{m.settings_objects_key()}</label>
            <input
              id="o-key"
              class="v2-input"
              name="key"
              maxlength="28"
              pattern={'[a-z][a-z0-9_]{1,27}'}
              required
              placeholder={m.settings_objects_key_example()}
              bind:value={key}
              oninput={() => (keyEdited = true)}
            />
            <p class="v2-hint">
              {m.settings_objects_key_hint()}
            </p>
          </div>
          <div class="v2-field">
            <label for="o-name-label">{m.settings_objects_record_name_label()}</label>
            <input
              id="o-name-label"
              class="v2-input"
              name="name_label"
              maxlength="64"
              placeholder={m.common_name()}
            />
          </div>
          <div class="v2-field v2-sfp-wide">
            <label for="o-desc">{m.common_description()}</label>
            <textarea id="o-desc" class="v2-input" name="description" rows="2"></textarea>
          </div>
          <fieldset class="v2-field v2-sfp-wide" style="border:0;padding:0;margin:0">
            <legend class="v2-label" style="padding:0"
              >{m.settings_objects_visibility_prompt()}</legend
            >
            <label class="o-choice">
              <input type="radio" name="record_access" value="own" checked />
              {m.settings_objects_visibility_involved()}
            </label>
            <label class="o-choice">
              <input type="radio" name="record_access" value="everyone" />
              {m.settings_objects_visibility_everyone()}
            </label>
          </fieldset>
        {/snippet}
      </SettingsFormPanel>
    {/if}

    {#if !objects.length}
      <EmptyState title={m.settings_objects_empty_title()} body={m.settings_objects_empty_body()} />
    {:else}
      <div class="v2-table-wrap" style="margin-left:0;margin-right:0">
        <table class="v2-table">
          <thead>
            <tr>
              <th>{m.settings_objects_object()}</th>
              <th>{m.common_status()}</th>
              <th>{m.settings_objects_visibility_column()}</th>
              <th>{m.settings_objects_key()}</th>
            </tr>
          </thead>
          <tbody>
            {#each objects as o (o.key)}
              <tr style="opacity:{o.is_active ? 1 : 0.7}">
                <td data-m="title">
                  <a
                    class="v2-row-link o-tap"
                    href={resolve(asInternalPath(`/settings/objects/${o.key}`))}
                  >
                    <div class="v2-table-primary">{o.label_plural}</div>
                    {#if o.description}
                      <div class="v2-table-secondary">{o.description}</div>
                    {/if}
                  </a>
                </td>
                <td data-m="tag">
                  {#if !o.is_active}<Pill tone="slate">{m.settings_objects_archived()}</Pill>{/if}
                </td>
                <td data-m="meta"
                  >{o.record_access === 'everyone'
                    ? m.settings_objects_audience_everyone()
                    : m.settings_objects_audience_involved()}</td
                >
                <td data-m="meta"><code class="o-key">{o.key}</code></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}
  </div>
</div>

<style>
  .o-choice {
    display: flex;
    gap: 8px;
    align-items: center;
    font-weight: 400;
    min-height: 32px;
  }
  .o-key {
    font-family: var(--v2-mono);
    font-size: 11px;
    color: var(--v2-slate);
  }
  .o-tap {
    display: block;
    min-height: 32px;
  }

  @media (max-width: 768px) {
    .o-choice,
    .o-tap {
      min-height: 44px;
    }
  }
</style>
