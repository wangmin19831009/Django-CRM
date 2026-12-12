<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  /**
   * Who a new ticket lands on.
   *
   * `cases.routing.evaluate` walks active rules by priority_order, runs the
   * first match, and stops there when stop_processing is set. So the list is
   * ordered because the order IS the behaviour, which means two things this
   * page does that v1's table of names does not:
   *
   * 1. Each rule reads as the sentence it performs, not as four columns
   *    (conditions JSON, strategy slug, assignee ids, a checkbox) that the
   *    reader has to reassemble.
   * 2. A rule that can never run is marked as such. Once an active,
   *    unconditional, stop-processing rule appears, everything below it is
   *    dead, and "matched 0 times" on its own looks like a quiet month.
   */
  import { enhance } from '$app/forms';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SettingsCrumb from '#lib/v2/components/SettingsCrumb.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import StatCard from '#lib/v2/components/StatCard.svelte';
  import SettingsFormPanel from '#lib/v2/components/SettingsFormPanel.svelte';
  import ConfirmAction from '#lib/v2/components/ConfirmAction.svelte';
  import { count } from '#lib/v2/format.js';
  import {
    ROUTING_STRATEGY_NAME,
    CONDITION_FIELD_LABEL,
    CONDITION_OP_LABEL
  } from '#lib/v2/enums.js';
  import { missingOptions, inactiveOptionLabel } from '#lib/v2/pickers.js';
  import { nextInRotation } from './rotation.js';
  import { Plus, GripVertical, TriangleAlert, UserX } from '@lucide/svelte';
  import type { PageProps } from './$types';
  import type { RoutingRuleRow } from '#lib/server/v2/routing.js';

  let { data, form }: PageProps = $props();

  // `null` when the panel is closed, `'new'` when adding, or the rule object
  // when editing that row. One panel, two modes, so two rows can never be
  // open for edit at once.
  let editing = $state<'new' | RoutingRuleRow | null>(null);

  // The strategy currently selected in the form, so the target picker below
  // it (team vs. people) can switch without a round trip. Seeded from the
  // rule being edited.
  let strategy = $state('direct');

  // The repeating condition rows being edited, as `{ field, op, value }`.
  // Held here, rather than read off `editing`, so a row can be added or
  // removed before submitting.
  let conditionRows = $state<{ field: string; op: string; value: string }[]>([]);

  function openCreate() {
    editing = 'new';
    strategy = 'direct';
    conditionRows = [];
  }

  function openEdit(r: RoutingRuleRow) {
    editing = r;
    strategy = r.strategy;
    // Joining an array value into a comma-separated string is the right
    // editing representation for a single text input, and it round-trips: on
    // save, `routing.js`'s `cleanConditions` splits an `in` row's value back
    // on commas. That round trip is lossless for any value made up of
    // entries with no comma in them, which is the whole reason this editor
    // can stay one text input instead of its own repeating sub-list. Known
    // limitation: a value that itself contains a literal comma cannot be
    // expressed here, since splitting can't tell that comma apart from a
    // separator.
    // A stored condition may have no `op`; the engine reads that as `eq`.
    conditionRows = r.conditions.map((c) => ({
      field: c.field,
      op: c.op ?? 'eq',
      value: Array.isArray(c.value) ? c.value.join(', ') : String(c.value ?? '')
    }));
  }

  let totals = $derived(data.totals);

  // Targets the picker cannot offer, because the profile was deactivated
  // after it was chosen. `getOrgPeopleAndTeams` only ever returns active
  // profiles, while the rule's M2M keeps them, which is exactly what the
  // deactivated-target flag on the card below is about. Without an option of
  // their own the multi-select submits nothing for them, so an edit made for
  // another reason would quietly rewrite the rotation.
  let missingAssignees = $derived(
    editing && editing !== 'new' ? missingOptions(data.people, editing.target_assignees) : []
  );

  /**
   * A stored condition field the select cannot show.
   *
   * `custom_fields.<key>` is a first-class field everywhere else: the backend
   * accepts it, `cleanConditions` accepts it, and `when()` below renders it.
   * `CONDITION_FIELD_LABEL` only carries the six fixed ones, so without this
   * the select would have no matching option, would submit nothing, and the
   * row would be dropped or, worse, shift its neighbours.
   */
  function unlistedField(field: string) {
    if (!field || field in CONDITION_FIELD_LABEL) return null;
    return field.startsWith('custom_fields.')
      ? m.settings_routing_custom_field({ name: field.slice('custom_fields.'.length) })
      : field;
  }

  /**
   * Reachability, walked in evaluation order.
   *
   * This is derived on the client rather than sent by the API, and that is
   * deliberate. Unlike a list total, it is not a fact about rows we cannot
   * see. It is a property of this complete ordered list, and it has to stay
   * correct the instant someone drags a rule, before any request goes out.
   */
  let rules = $derived.by(() => {
    let sealed = false;
    return data.rules.map((r) => {
      const unreachable = sealed;
      if (r.is_active && r.stop_processing && r.conditions.length === 0) sealed = true;
      return { ...r, unreachable };
    });
  });

  /** The conditions as one clause. No conditions means every ticket. */
  function when(r: RoutingRuleRow) {
    if (!r.conditions.length) return m.settings_routing_any_ticket();
    return r.conditions
      .map((c) => {
        const field = CONDITION_FIELD_LABEL[c.field] ?? c.field.replace('custom_fields.', '');
        const value = Array.isArray(c.value) ? c.value.join(', ') : c.value;
        const inputs = { field, value: String(value) };
        if (c.op === 'in') return m.settings_routing_condition_in(inputs);
        if (c.op === 'contains') return m.settings_routing_condition_contains(inputs);
        if (c.op === 'regex') return m.settings_routing_condition_regex(inputs);
        return m.settings_routing_condition_eq(inputs);
      })
      .join(m.settings_routing_condition_joiner());
  }

  function then(r: RoutingRuleRow) {
    if (r.strategy === 'by_team') {
      return m.settings_routing_assign_team({ target: r.target_team?.name ?? '—' });
    }
    const target = r.target_assignees.map((a) => a.name).join(', ') || '—';
    if (r.strategy === 'round_robin') return m.settings_routing_assign_round_robin({ target });
    if (r.strategy === 'least_busy') return m.settings_routing_assign_least_busy({ target });
    return m.settings_routing_assign_direct({ target });
  }
</script>

<PageHeader title={m.settings_routing_title()}>
  {#snippet crumb()}<SettingsCrumb />{/snippet}
  {#snippet sub()}
    {#each messageParts(({ count }) => m.settings_routing_active_count( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.active)}</span>
      {/if}
    {/each}
  {/snippet}
  {#snippet actions()}
    {#if data.can_edit && !editing}
      <button class="v2-btn v2-btn-primary" onclick={openCreate}
        ><Plus />{m.settings_routing_new_rule()}</button
      >
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-pad" style="padding-top:16px;flex:none">
  <div class="v2-stats">
    <StatCard label={m.settings_routing_active_rules()} value={count(totals.active)} tone="ink" />
    <StatCard
      label={m.settings_routing_rules_off()}
      value={count(totals.count - totals.active)}
      tone="slate"
    />
    <StatCard
      label={m.settings_routing_unrouted_count()}
      value={count(totals.unrouted_last_30d)}
      tone={totals.unrouted_last_30d > 0 ? 'clay' : 'slate'}
      detail={m.settings_routing_unrouted_detail()}
    />
  </div>
</div>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-bottom:32px">
    {#if editing}
      {@const current = editing}
      <SettingsFormPanel
        title={current === 'new'
          ? m.settings_routing_new_rule()
          : m.settings_routing_edit_title({ name: current.name })}
        action={current === 'new' ? '?/create' : '?/update'}
        error={current === 'new' ? form?.create?.error : form?.update?.error}
        submitLabel={current === 'new'
          ? m.settings_routing_add_rule()
          : m.settings_routing_save_rule()}
        oncancel={() => (editing = null)}
        ondone={() => (editing = null)}
      >
        {#snippet fields()}
          {#if current !== 'new'}
            <input type="hidden" name="id" value={current.id} />
          {/if}

          <div class="v2-field">
            <label for="r-name">{m.common_name()}</label>
            <input
              id="r-name"
              class="v2-input"
              name="name"
              maxlength="128"
              required
              value={current === 'new' ? '' : current.name}
            />
          </div>

          <div class="v2-field">
            <label for="r-priority">{m.common_priority()}</label>
            <input
              id="r-priority"
              class="v2-input"
              type="number"
              name="priority_order"
              min="0"
              value={current === 'new' ? 0 : current.priority_order}
            />
            <p class="v2-hint">{m.settings_routing_priority_hint()}</p>
          </div>

          <div class="v2-field">
            <label for="r-strategy">{m.settings_routing_strategy()}</label>
            <select id="r-strategy" class="v2-input" name="strategy" bind:value={strategy}>
              {#each Object.entries(ROUTING_STRATEGY_NAME) as [value, label] (value)}
                <option {value}>{label}</option>
              {/each}
            </select>
          </div>

          {#if strategy === 'by_team'}
            <div class="v2-field">
              <label for="r-team">{m.settings_routing_team()}</label>
              <select id="r-team" class="v2-input" name="target_team_id" required>
                <option value="" disabled selected={current === 'new' || !current.target_team}>
                  {m.settings_routing_choose_team()}
                </option>
                {#each data.teams as t (t.id)}
                  <option
                    value={t.id}
                    selected={current !== 'new' && current.target_team?.id === t.id}
                  >
                    {t.name}
                  </option>
                {/each}
              </select>
              {#if !data.teams.length}
                <p class="v2-hint">{m.settings_routing_no_teams()}</p>
              {/if}
            </div>
          {:else}
            <div class="v2-field">
              <label for="r-people">{m.settings_routing_who()}</label>
              <select
                id="r-people"
                class="v2-input"
                name="target_assignee_ids"
                multiple
                style="height:118px"
              >
                <!-- A target whose profile has been deactivated is not in
                     `data.people`, so it gets an option of its own. Dropping
                     it would be a change to who tickets go to, made by an
                     edit that was about something else. -->
                {#each missingAssignees as a (a.id)}
                  <option value={a.id} selected>{inactiveOptionLabel(a.name)}</option>
                {/each}
                {#each data.people as p (p.id)}
                  <option
                    value={p.id}
                    selected={current !== 'new' &&
                      current.target_assignees.some((a) => a.id === p.id)}
                  >
                    {p.name}
                  </option>
                {/each}
              </select>
              <p class="v2-hint">
                {#if strategy === 'direct'}
                  {m.settings_routing_direct_hint()}
                {:else}
                  {m.settings_routing_rotation_hint()}
                {/if}
              </p>
              {#if missingAssignees.length}
                <p class="v2-hint">
                  {m.settings_routing_form_inactive_targets({
                    names: missingAssignees.map((a) => a.name).join(', ')
                  })}
                </p>
              {/if}
            </div>
          {/if}

          <div class="v2-field">
            <label for="r-stop">{m.settings_routing_stop_processing()}</label>
            <label style="display:flex;gap:8px;align-items:center;font-weight:400">
              <input
                id="r-stop"
                type="checkbox"
                name="stop_processing"
                value="true"
                checked={current !== 'new' && current.stop_processing}
              />
              {m.settings_routing_stop_processing_hint()}
            </label>
          </div>

          {#if current === 'new'}
            <div class="v2-field">
              <label for="r-active">{m.settings_routing_active()}</label>
              <label style="display:flex;gap:8px;align-items:center;font-weight:400">
                <input id="r-active" type="checkbox" name="is_active" value="true" checked />
                {m.settings_routing_active_hint()}
              </label>
            </div>
          {/if}

          <div class="v2-field v2-sfp-wide">
            <label for="r-cond-0">{m.settings_routing_conditions()}</label>
            <!-- One indexed name per row, not three parallel `condition_field`
                 / `condition_op` / `condition_value` lists. A select with no
                 matching option submits no entry at all, so parallel lists
                 paired by position silently shifted every row after the gap.
                 Indexed names make a row's three inputs travel together, and
                 `readConditionRows` in `routing.js` pairs them by index. -->
            {#each conditionRows as row, i (i)}
              {@const unlisted = unlistedField(row.field)}
              <div style="margin-bottom:6px">
                <div style="display:flex;gap:7px;align-items:center">
                  <select
                    id={i === 0 ? 'r-cond-0' : undefined}
                    class="v2-input"
                    name="condition_field_{i}"
                    bind:value={row.field}
                  >
                    <option value="">{m.common_choose_a_field()}</option>
                    {#if unlisted}
                      <!-- A stored `custom_fields.<key>` condition. The label
                           map carries only the six fixed fields, so without
                           this option the select would match nothing and the
                           condition would not survive an unrelated edit. -->
                      <option value={row.field}>{unlisted}</option>
                    {/if}
                    {#each Object.entries(CONDITION_FIELD_LABEL) as [value, label] (value)}
                      <option {value}>{label}</option>
                    {/each}
                  </select>
                  <select class="v2-input" name="condition_op_{i}" bind:value={row.op}>
                    {#each Object.entries(CONDITION_OP_LABEL) as [value, label] (value)}
                      <option {value}>{label}</option>
                    {/each}
                  </select>
                  <input
                    class="v2-input"
                    name="condition_value_{i}"
                    bind:value={row.value}
                    placeholder={m.common_value()}
                  />
                  <button
                    class="v2-btn v2-btn-sm"
                    type="button"
                    onclick={() => (conditionRows = conditionRows.filter((_, j) => j !== i))}
                  >
                    {m.settings_routing_remove_condition()}
                  </button>
                </div>
                {#if row.op === 'in'}
                  <!-- Only for `in`: `eq`, `contains` and `regex` all take the
                       value as one plain string, so this hint would be wrong
                       for them. -->
                  <p class="v2-hint">
                    {m.settings_routing_multi_value_hint()}
                  </p>
                {/if}
              </div>
            {/each}
            <button
              class="v2-btn v2-btn-sm"
              type="button"
              style="align-self:flex-start"
              onclick={() =>
                (conditionRows = [...conditionRows, { field: '', op: 'eq', value: '' }])}
            >
              {m.settings_routing_add_condition()}
            </button>
            {#if !conditionRows.some((row) => row.field)}
              <p class="v2-error" style="margin-top:8px">
                <TriangleAlert size={13} style="flex:none;margin-top:1px" />
                <span>{m.settings_routing_catch_all_hint()}</span>
              </p>
            {/if}
          </div>
        {/snippet}
      </SettingsFormPanel>
    {/if}

    {#if form?.deactivate?.error}
      <p class="v2-error" style="margin-bottom:12px">{form.deactivate.error}</p>
    {/if}
    {#if form?.activate?.error}
      <p class="v2-error" style="margin-bottom:12px">{form.activate.error}</p>
    {/if}
    {#if form?.remove?.error}
      <p class="v2-error" style="margin-bottom:12px">{form.remove.error}</p>
    {/if}

    <div class="v2-label" style="margin-bottom:10px">{m.settings_routing_evaluation_order()}</div>

    <div style="display:flex;flex-direction:column;gap:9px">
      {#each rules as r, i (r.id)}
        {@const next = nextInRotation(r)}
        {@const inactiveTargets = r.target_assignees.filter((a) => !a.is_active)}
        <div class="v2-card v2-rule" style="opacity:{r.is_active && !r.unreachable ? 1 : 0.62}">
          <!-- The handle and the number say the same thing: this position is
               the logic. Dragging is the edit; the number is the reading. -->
          <div class="v2-rule-order">
            <GripVertical size={14} style="color:var(--v2-slate)" />
            <span class="v2-num">{i + 1}</span>
          </div>

          <div style="flex:1;min-width:0">
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
              <b style="font-size:13.5px">{r.name}</b>
              {#if !r.is_active}<Pill tone="slate">{m.settings_routing_off()}</Pill>{/if}
              {#if r.unreachable && r.is_active}<Pill tone="rust"
                  >{m.settings_routing_never_runs()}</Pill
                >{/if}
            </div>

            <div class="v2-sub" style="font-size:12.5px;margin-top:5px;white-space:normal">
              <span
                ><b style="font-weight:600;color:var(--v2-ink)"
                  >{m.settings_routing_conditions_label()}</b
                >
                {when(r)}</span
              >
              <b style="font-weight:600;color:var(--v2-ink)" aria-hidden="true">→</b>
              <span
                ><b style="font-weight:600;color:var(--v2-ink)"
                  >{m.settings_routing_action_label()}</b
                >
                {then(r)}</span
              >
            </div>

            {#if next}
              <div class="v2-sub" style="font-size:11.5px;margin-top:5px">
                {m.settings_routing_next_assignee({ name: next.name ?? '' })}
              </div>
            {/if}

            {#if inactiveTargets.length}
              <!-- A deactivated profile stays in target_assignees; the M2M has
                   no active filter and the engine does not skip them. -->
              <div class="v2-rule-flag">
                <UserX size={14} style="color:var(--v2-clay);flex:none" />
                <span>
                  {m.settings_routing_rule_inactive_targets({
                    names: inactiveTargets.map((a) => a.name).join(', ')
                  })}
                </span>
              </div>
            {/if}

            {#if r.unreachable && r.is_active}
              <div class="v2-rule-flag">
                <TriangleAlert size={14} style="color:var(--v2-rust);flex:none" />
                <span>
                  {m.settings_routing_unreachable_explanation({
                    position:
                      rules.findIndex(
                        (x) => x.is_active && x.stop_processing && !x.conditions.length
                      ) + 1
                  })}
                </span>
              </div>
            {/if}
          </div>

          <div class="v2-rule-stat">
            <span class="v2-num" style="font-size:15px;font-weight:600">
              {count(r.matched_last_30d)}
            </span>
            <span class="v2-sub" style="font-size:10.5px"
              >{m.settings_routing_matched_recently()}</span
            >
            {#if !r.stop_processing && r.is_active}
              <span class="v2-sub" style="font-size:10.5px;margin-top:4px"
                >{m.settings_routing_falls_through()}</span
              >
            {/if}
          </div>

          {#if data.can_edit}
            <div class="v2-rule-actions">
              <button class="v2-btn v2-btn-sm" type="button" onclick={() => openEdit(r)}>
                {m.common_edit()}
              </button>
              {#if r.is_active}
                <ConfirmAction
                  action="?/deactivate"
                  label={m.settings_routing_deactivate()}
                  confirmLabel={m.settings_routing_deactivate()}
                  explain={m.settings_routing_deactivate_explanation()}
                  hidden={{ id: r.id }}
                />
              {:else}
                <form method="POST" action="?/activate" use:enhance>
                  <input type="hidden" name="id" value={r.id} />
                  <button class="v2-btn v2-btn-sm" type="submit"
                    >{m.settings_routing_activate()}</button
                  >
                </form>
              {/if}
              <ConfirmAction
                action="?/remove"
                label={m.common_delete()}
                confirmLabel={m.common_delete()}
                explain={m.settings_routing_delete_explanation()}
                hidden={{ id: r.id }}
              />
            </div>
          {/if}
        </div>
      {/each}
    </div>

    <p class="v2-sub" style="font-size:11.5px;margin-top:16px;max-width:62ch">
      {m.settings_routing_first_match_hint()}
    </p>
  </div>
</div>

<style>
  .v2-rule {
    display: flex;
    gap: 13px;
    align-items: flex-start;
    padding: 14px 16px;
  }
  .v2-rule-order {
    display: flex;
    align-items: center;
    gap: 2px;
    flex: none;
    font-size: 12px;
    color: var(--v2-slate);
    padding-top: 1px;
  }
  .v2-rule-stat {
    flex: none;
    display: flex;
    flex-direction: column;
    align-items: flex-end;
    text-align: right;
  }
  .v2-rule-actions {
    flex: none;
    display: flex;
    gap: 6px;
    align-items: center;
  }
  .v2-rule-flag {
    display: flex;
    gap: 7px;
    align-items: flex-start;
    margin-top: 9px;
    font-size: 12px;
    color: var(--v2-slate);
    line-height: 1.45;
  }

  /* The match count is a footnote at 414px, not a column. Stacking keeps the
     sentence full-width, which is the part you came to read. */
  @media (max-width: 768px) {
    .v2-rule {
      flex-wrap: wrap;
    }
    .v2-rule-stat {
      flex-direction: row;
      align-items: baseline;
      gap: 5px;
      width: 100%;
      margin-top: 10px;
      padding-left: 30px;
    }
    /* Same reflow as `.v2-rule-stat` above: a flex:none column becomes its
       own full-width row, indented to align under the card's main content
       rather than the grip handle. `flex-wrap` is added here (unlike the
       stat block) because an armed `ConfirmAction` grows into a button pair
       plus a sentence of explain text, which does not fit one line at
       390px. */
    .v2-rule-actions {
      flex-wrap: wrap;
      width: 100%;
      margin-top: 10px;
      padding-left: 30px;
    }
  }
</style>
