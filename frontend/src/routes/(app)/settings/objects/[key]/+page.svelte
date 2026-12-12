<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  /**
   * One custom object's settings: its names, who sees its records, and its
   * fields. When the object's shape is locked (`customizable` is false) only
   * who sees its records, the board, switching fields off or on, archive,
   * restore and delete are offered; the rest reads as plain text. The server
   * refuses what the page hides.
   */
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import { asInternalPath } from '#lib/utils/paths.js';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SettingsFormPanel from '#lib/v2/components/SettingsFormPanel.svelte';
  import ConfirmAction from '#lib/v2/components/ConfirmAction.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import { FIELD_TYPE_LABEL } from '#lib/v2/enums.js';
  import { billingHref } from '#lib/v2/billing.js';
  import { boardFieldOptions } from '#lib/v2/object-board.js';
  import { ChevronLeft, Plus } from '@lucide/svelte';
  import type { PageProps } from './$types';
  import type { ObjectField, ObjectRef } from '#lib/server/v2/custom-objects.js';

  let TYPE_LABEL: Record<string, string> = $derived({
    ...FIELD_TYPE_LABEL,
    link: m.settings_objects_field_type_link()
  });

  let { data, form }: PageProps = $props();

  let def = $derived(data.definition);
  let canWrite = $derived(data.can_edit && def.writable);
  let canCustomize = $derived(data.can_edit && def.customizable);
  let plansHref = $derived(billingHref(data));
  let linkTargets: ObjectRef[] = $derived(data.customObjects?.link_targets ?? []);

  let boardOptions = $derived(boardFieldOptions(data.fields));
  let boardField = $derived(def.board_field);

  let editingObject = $state(false);
  // `null` when closed, `'new'` when adding, or the field being edited.
  let editing = $state<'new' | ObjectField | null>(null);
  let fieldType = $state('text');
  let optionRows = $state<{ value: string; label: string }[]>([]);

  function openNewField() {
    editing = 'new';
    fieldType = 'text';
    optionRows = [];
  }

  function openEditField(f: ObjectField) {
    editing = f;
    fieldType = f.field_type;
    optionRows = (f.options ?? []).map((o) => ({
      value: o.value,
      label: o.label
    }));
  }

  const targetLabel = (target: string | null) =>
    linkTargets.find((t) => t.key === target)?.label_plural ?? target;

  // `fieldOff` and `fieldOn` are `true` after a success and `{ error }` after a refusal.
  let rowErrors = $derived(
    [form?.fieldOff, form?.fieldOn]
      .map((outcome) => (typeof outcome === 'object' ? outcome.error : undefined))
      .concat([form?.restore?.error, form?.archive?.error, form?.destroy?.error])
      .filter(Boolean)
  );
</script>

<PageHeader title={def.label_plural}>
  {#snippet crumb()}
    <a class="o-back" href={resolve(asInternalPath('/settings/objects'))}
      ><ChevronLeft size={13} />{m.settings_objects_title()}</a
    >
  {/snippet}
  {#snippet sub()}
    <code class="o-key">{def.key}</code>
    {#if !def.is_active}<Pill tone="slate">{m.settings_objects_archived()}</Pill>{/if}
  {/snippet}
  {#snippet actions()}
    {#if data.can_edit}
      {#if def.is_active}
        <ConfirmAction
          action="?/archive"
          label={m.settings_objects_archive()}
          confirmLabel={m.settings_objects_archive()}
          explain={m.settings_objects_archive_explanation()}
        />
      {:else}
        <form method="POST" action="?/restore" use:enhance>
          <button class="v2-btn" type="submit">{m.settings_objects_restore()}</button>
        </form>
        <ConfirmAction
          action="?/destroy"
          label={m.common_delete_for_good()}
          confirmLabel={m.common_delete_for_good()}
          explain={m.settings_objects_destroy_explanation()}
        />
      {/if}
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-top:16px;padding-bottom:32px">
    {#each rowErrors as message (message)}
      <p class="v2-error" style="margin:0 0 12px">{message}</p>
    {/each}

    {#if data.can_edit && !def.customizable}
      <p class="v2-sub" style="font-size:12.5px;margin:0 0 16px;max-width:66ch">
        {m.settings_objects_plan_unavailable()}
        {#if plansHref}
          <a href={resolve(asInternalPath(plansHref))}>{m.settings_objects_see_plans()}</a>
        {/if}
      </p>
    {/if}

    {#if editingObject && canWrite}
      <SettingsFormPanel
        title={m.settings_objects_edit_title({ name: def.label })}
        action="?/update"
        error={form?.update?.error}
        submitLabel={m.settings_objects_save()}
        oncancel={() => (editingObject = false)}
        ondone={() => (editingObject = false)}
      >
        {#snippet fields()}
          {#if !def.customizable}
            <input type="hidden" name="customizable" value="false" />
          {:else}
            <div class="v2-field">
              <label for="o-label">{m.settings_objects_name_singular()}</label>
              <input
                id="o-label"
                class="v2-input"
                name="label"
                maxlength="64"
                required
                value={def.label}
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
                value={def.label_plural}
              />
            </div>
            <div class="v2-field">
              <label for="o-name-label">{m.settings_objects_record_name_label()}</label>
              <input
                id="o-name-label"
                class="v2-input"
                name="name_label"
                maxlength="64"
                value={def.name_label ?? ''}
              />
            </div>
            <div class="v2-field v2-sfp-wide">
              <label for="o-desc">{m.common_description()}</label>
              <textarea id="o-desc" class="v2-input" name="description" rows="2"
                >{def.description ?? ''}</textarea
              >
            </div>
          {/if}
          <fieldset class="v2-field v2-sfp-wide" style="border:0;padding:0;margin:0">
            <legend class="v2-label" style="padding:0"
              >{m.settings_objects_visibility_prompt()}</legend
            >
            <label class="o-choice">
              <input
                type="radio"
                name="record_access"
                value="own"
                checked={def.record_access !== 'everyone'}
              />
              {m.settings_objects_visibility_involved()}
            </label>
            <label class="o-choice">
              <input
                type="radio"
                name="record_access"
                value="everyone"
                checked={def.record_access === 'everyone'}
              />
              {m.settings_objects_visibility_everyone()}
            </label>
          </fieldset>
        {/snippet}
      </SettingsFormPanel>
    {:else}
      <div class="v2-card o-summary">
        <dl>
          <div>
            <dt class="v2-label">{m.common_name()}</dt>
            <dd>{def.label} / {def.label_plural}</dd>
          </div>
          <div>
            <dt class="v2-label">{m.settings_objects_record_name_label_summary()}</dt>
            <dd>{def.name_label || m.common_name()}</dd>
          </div>
          <div>
            <dt class="v2-label">{m.settings_objects_visibility_prompt()}</dt>
            <dd>
              {def.record_access === 'everyone'
                ? m.settings_objects_visibility_everyone()
                : m.settings_objects_visibility_involved()}
            </dd>
          </div>
          {#if def.description}
            <div>
              <dt class="v2-label">{m.common_description()}</dt>
              <dd>{def.description}</dd>
            </div>
          {/if}
        </dl>
        {#if canWrite}
          <button class="v2-btn" type="button" onclick={() => (editingObject = true)}>
            {m.settings_objects_edit()}
          </button>
        {/if}
      </div>
    {/if}

    {#if data.can_edit && def.is_active}
      <form
        class="v2-card o-board"
        method="POST"
        action="?/board"
        use:enhance={() =>
          async ({ update }) =>
            update({ reset: false })}
      >
        <div class="v2-field" style="margin:0">
          <label for="o-board">{m.settings_objects_board()}</label>
          <select
            id="o-board"
            class="v2-input"
            name="board_field"
            disabled={!def.writable}
            value={boardOptions.some((o) => o.value === boardField) ? boardField : ''}
          >
            <option value="">{m.common_none()}</option>
            {#each boardOptions as o (o.value)}
              <option value={o.value}>{o.label}</option>
            {/each}
          </select>
          <p class="v2-hint">
            {boardOptions.length > 0
              ? m.settings_objects_board_hint()
              : m.settings_objects_board_no_dropdowns()}
          </p>
          {#if form?.board?.error}<p class="v2-error" role="alert">{form.board.error}</p>{/if}
        </div>
        <button class="v2-btn" type="submit" disabled={!def.writable}
          >{m.settings_objects_save_board()}</button
        >
      </form>
    {/if}

    <div class="o-fields-head">
      <h2 class="v2-label" style="margin:0">{m.settings_objects_fields()}</h2>
      {#if canCustomize && !editing}
        <button class="v2-btn v2-btn-sm o-add" type="button" onclick={openNewField}>
          <Plus />{m.settings_objects_new_field()}
        </button>
      {/if}
    </div>

    {#if editing && canCustomize}
      {@const current = editing}
      <SettingsFormPanel
        title={current === 'new'
          ? m.settings_objects_new_field()
          : m.settings_objects_edit_field_title({ name: current.label })}
        action={current === 'new' ? '?/createField' : '?/updateField'}
        error={current === 'new' ? form?.createField?.error : form?.updateField?.error}
        submitLabel={current === 'new'
          ? m.settings_objects_create_field()
          : m.settings_objects_save_field()}
        oncancel={() => (editing = null)}
        ondone={() => (editing = null)}
      >
        {#snippet fields()}
          {#if current !== 'new'}
            <input type="hidden" name="field_key" value={current.key} />
            <input type="hidden" name="field_type" value={current.field_type} />
          {/if}

          <div class="v2-field">
            <label for="f-label">{m.settings_objects_field_label()}</label>
            <input
              id="f-label"
              class="v2-input"
              name="label"
              maxlength="128"
              required
              value={current === 'new' ? '' : current.label}
            />
          </div>

          <div class="v2-field">
            <label for="f-key">{m.settings_objects_key()}</label>
            {#if current === 'new'}
              <input
                id="f-key"
                class="v2-input"
                name="key"
                maxlength="64"
                pattern="[a-z][a-z0-9_]*"
                required
                placeholder={m.settings_objects_field_key_example()}
              />
              <p class="v2-hint">
                {m.settings_objects_key_hint()}
              </p>
            {:else}
              <code class="o-key">{current.key}</code>
              <p class="v2-hint">{m.settings_objects_fixed_after_creation()}</p>
            {/if}
          </div>

          <div class="v2-field">
            <label for="f-type">{m.settings_objects_field_type()}</label>
            {#if current === 'new'}
              <select id="f-type" class="v2-input" name="field_type" bind:value={fieldType}>
                {#each Object.entries(TYPE_LABEL) as [value, label] (value)}
                  <option {value}>{label}</option>
                {/each}
              </select>
            {:else}
              <div style="font-size:13px">{TYPE_LABEL[current.field_type]}</div>
              <p class="v2-hint">{m.settings_objects_fixed_after_creation()}</p>
            {/if}
          </div>

          {#if fieldType === 'link'}
            {#if current === 'new'}
              <div class="v2-field">
                <label for="f-target">{m.settings_objects_links_to()}</label>
                <select id="f-target" class="v2-input" name="target" required>
                  {#each linkTargets as t (t.key)}
                    <option value={t.key}>{t.label_plural}</option>
                  {/each}
                </select>
              </div>
              <div class="v2-field">
                <label for="f-many">{m.settings_objects_link_cardinality()}</label>
                <select id="f-many" class="v2-input" name="many">
                  <option value="false">{m.settings_objects_link_one()}</option>
                  <option value="true">{m.settings_objects_link_many()}</option>
                </select>
              </div>
            {:else}
              <div class="v2-field">
                <label for="f-linked">{m.settings_objects_links_to()}</label>
                <div id="f-linked" style="font-size:13px">
                  {(current.many
                    ? m.settings_objects_linked_many_records
                    : m.settings_objects_linked_one_records)({
                    target: targetLabel(current.target) ?? ''
                  })}
                </div>
                <p class="v2-hint">{m.settings_objects_fixed_after_creation()}</p>
              </div>
            {/if}
          {/if}

          {#if fieldType === 'dropdown'}
            <div class="v2-field v2-sfp-wide">
              <label for="f-choices">{m.settings_objects_choices()}</label>
              {#each optionRows as row, i (i)}
                <div class="o-option">
                  <input type="hidden" name="option_value" value={row.value} />
                  <input
                    id={i === 0 ? 'f-choices' : undefined}
                    class="v2-input"
                    name="option_label"
                    bind:value={row.label}
                    required
                  />
                  <button
                    class="v2-btn v2-btn-sm"
                    type="button"
                    onclick={() => (optionRows = optionRows.filter((_, j) => j !== i))}
                  >
                    {m.settings_objects_remove_choice()}
                  </button>
                </div>
              {/each}
              <button
                class="v2-btn v2-btn-sm o-add"
                type="button"
                style="align-self:flex-start"
                onclick={() => (optionRows = [...optionRows, { value: '', label: '' }])}
              >
                {m.settings_objects_add_choice()}
              </button>
            </div>
          {/if}

          <div class="v2-field">
            <label for="f-order">{m.settings_objects_order()}</label>
            <input
              id="f-order"
              class="v2-input"
              type="number"
              name="display_order"
              min="0"
              value={current === 'new' ? '' : current.display_order}
            />
          </div>

          {#if fieldType !== 'link'}
            <div class="v2-field">
              <label for="f-required">{m.settings_objects_required()}</label>
              <label class="o-choice">
                <input
                  id="f-required"
                  type="checkbox"
                  name="is_required"
                  value="true"
                  checked={current !== 'new' && current.is_required}
                />
                {m.settings_objects_required_hint()}
              </label>
            </div>
          {/if}
        {/snippet}
      </SettingsFormPanel>
    {/if}

    {#if !data.fields.length}
      <EmptyState
        title={m.settings_objects_fields_empty_title()}
        body={m.settings_objects_fields_empty_body()}
      />
    {:else}
      <div class="v2-card" style="overflow:hidden">
        {#each data.fields as f (f.key)}
          <div class="v2-setting o-field" style="opacity:{f.is_active ? 1 : 0.6}">
            <div class="v2-setting-body">
              <div style="display:flex;gap:7px;align-items:baseline;flex-wrap:wrap">
                <b style="display:inline">{f.label}</b>
                <code class="o-key">{f.key}</code>
              </div>
              <span class="v2-sub" style="font-size:11.5px">
                {TYPE_LABEL[f.field_type] ?? f.field_type}
                {#if f.field_type === 'link'}
                  · {f.many
                    ? m.settings_objects_link_summary_many({ target: targetLabel(f.target) ?? '' })
                    : m.settings_objects_link_summary_one({ target: targetLabel(f.target) ?? '' })}
                {/if}
                {#if f.options}
                  · {f.options.map((o) => o.label).join(', ')}
                {/if}
              </span>
            </div>
            {#if !f.is_active}
              <Pill tone="slate">{m.settings_objects_field_off()}</Pill>
            {:else if f.is_required}
              <Pill tone="clay">{m.settings_objects_required()}</Pill>
            {/if}
            {#if canWrite}
              <div class="o-actions">
                {#if canCustomize}
                  <button class="v2-btn v2-btn-sm" type="button" onclick={() => openEditField(f)}>
                    {m.common_edit()}
                  </button>
                {/if}
                {#if f.is_active}
                  <ConfirmAction
                    action="?/fieldOff"
                    label={m.settings_objects_deactivate_field()}
                    confirmLabel={m.settings_objects_deactivate_field()}
                    explain={m.settings_objects_deactivate_field_explanation()}
                    hidden={{ field_key: f.key }}
                  />
                {:else}
                  <form method="POST" action="?/fieldOn" use:enhance>
                    <input type="hidden" name="field_key" value={f.key} />
                    <button class="v2-btn v2-btn-sm" type="submit"
                      >{m.settings_objects_activate_field()}</button
                    >
                  </form>
                {/if}
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}
  </div>
</div>

<style>
  .o-board {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: flex-end;
    padding: 12px 16px;
    margin-top: 16px;
  }
  .o-board .v2-field {
    flex: 1 1 220px;
    min-width: 0;
  }
  @media (max-width: 767px) {
    .o-board .v2-btn {
      min-height: 44px;
    }
  }
  .o-back {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: inherit;
    text-decoration: none;
  }
  .o-back:hover {
    color: var(--v2-ink);
    text-decoration: underline;
  }
  .o-key {
    font-family: var(--v2-mono);
    font-size: 11px;
    color: var(--v2-slate);
    background: var(--v2-hover);
    border-radius: 3px;
    padding: 1px 4px;
  }
  .o-choice {
    display: flex;
    gap: 8px;
    align-items: center;
    font-weight: 400;
    min-height: 32px;
  }
  .o-summary {
    padding: 16px 17px;
    margin-bottom: 18px;
    display: flex;
    gap: 16px;
    align-items: flex-start;
    justify-content: space-between;
  }
  .o-summary dl {
    margin: 0;
    display: grid;
    gap: 10px;
    min-width: 0;
  }
  .o-summary dd {
    margin: 2px 0 0;
    font-size: 13px;
  }
  .o-fields-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin: 4px 0 10px;
  }
  .o-option {
    display: flex;
    gap: 7px;
    align-items: center;
    margin-bottom: 6px;
  }
  .o-actions {
    display: flex;
    gap: 6px;
    align-items: center;
    flex: none;
  }

  @media (max-width: 768px) {
    .o-summary {
      flex-direction: column;
    }
    .o-field {
      flex-wrap: wrap;
    }
    .o-actions {
      width: 100%;
      justify-content: flex-end;
      flex-wrap: wrap;
    }
    .o-actions :global(.v2-btn),
    .o-back,
    .o-choice,
    .o-add,
    .o-option :global(.v2-btn) {
      min-height: 44px;
    }
  }
</style>
