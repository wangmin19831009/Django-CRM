<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { resolve } from '$app/paths';
  /**
   * What happens when a ticket blows its target.
   *
   * One EscalationPolicy per priority, enforced by a unique constraint. The
   * useful question is not "is there a policy", there always is at most one
   * per priority, but "does it do anything", and the model allows two separate
   * ways for the answer to be no:
   *
   *   · is_active is false, so the scan skips the policy whole
   *   · the half's target FK is null, whatever its action and whatever the
   *     notify team (SET_NULL empties it when a profile is removed, silently)
   *
   * Both look identical in v1's form, a row of selects with something chosen.
   * Here the breach count sits next to the outcome, so "11 breaches, nobody
   * told" is one line rather than two screens. The rule itself lives in
   * `outcome.js`, with its tests: see the note there for the three combinations
   * this page used to report as live while the engine did nothing with them.
   *
   * Only four priorities exist and each may have at most one policy
   * (`(org, priority)` unique constraint, enforced again by
   * `EscalationPolicySerializer.validate()` on create). So "New policy"
   * offers only the priorities with no policy yet, and disappears once all
   * four are configured: a disabled button with no explanation is the dead
   * end this phase exists to remove, not a control worth keeping around.
   *
   * `priority` never appears on the edit form. `EscalationPolicyDetailView.put`
   * strips the key from the request body before the serializer sees it, so an
   * edit that offered it would report success and change nothing.
   */
  import { enhance } from '$app/forms';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SettingsCrumb from '#lib/v2/components/SettingsCrumb.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import SettingsFormPanel from '#lib/v2/components/SettingsFormPanel.svelte';
  import ConfirmAction from '#lib/v2/components/ConfirmAction.svelte';
  import { count } from '#lib/v2/format.js';
  import {
    CASE_PRIORITY_LABEL,
    DEFAULT_SLA_HOURS,
    ESCALATION_ACTION_LABEL,
    ESCALATION_PRIORITIES,
    PRIORITY_TONE
  } from '#lib/v2/enums.js';
  import {
    actionNotifies,
    escalationOutcome,
    teamIgnoredNote,
    deadPolicyCount,
    breachesGoingNowhere,
    unconfiguredPriorities,
    joinWithAnd
  } from './outcome.js';
  import { missingOption, inactiveOptionLabel } from '#lib/v2/pickers.js';
  import { TriangleAlert, BellOff, Plus } from '@lucide/svelte';
  import type { PageProps } from './$types';
  import type { EscalationPolicyRow } from '#lib/server/v2/escalation.js';

  let { data, form }: PageProps = $props();

  /**
   * By severity, not by the model's `ordering = ("priority",)`. That sorts
   * the CharField alphabetically and puts Low between High and Normal, which
   * reads as a mistake every single time.
   */
  let policies = $derived(
    [...data.policies].sort(
      (a, b) =>
        ESCALATION_PRIORITIES.indexOf(a.priority) - ESCALATION_PRIORITIES.indexOf(b.priority)
    )
  );

  /** The priorities with no policy yet: what "New policy" is allowed to offer. */
  let availablePriorities = $derived(unconfiguredPriorities(data.policies));
  let allConfigured = $derived(availablePriorities.length === 0);

  let deadCount = $derived(deadPolicyCount(policies));
  let unheard = $derived(breachesGoingNowhere(policies));

  // `null` when the panel is closed, `'new'` when adding, or the policy
  // object when editing that row. One panel, two modes, so two rows can
  // never be open for edit at once.
  let editing = $state<'new' | EscalationPolicyRow | null>(null);

  // Mirrors of the four action/target fields, so the "does nothing" hint can
  // react to what is currently picked in the form, before the policy is saved,
  // rather than only ever telling the admin from the card afterward.
  // `notify_team_id` needs no such mirror: no hint is tied to it on its own,
  // because a team is never a recipient on its own.
  let firstResponseAction = $state('notify');
  let resolutionAction = $state('notify');
  let firstResponseTarget = $state('');
  let resolutionTarget = $state('');
  // A number once an edit prefills them or a number input binds them.
  let firstResponseHours: number | string = $state('');
  let resolutionHours: number | string = $state('');
  let nextResponseHours: number | string = $state('');
  // Tracked so the hour placeholders follow the priority select on a create,
  // where the built-in default changes as you pick.
  let formPriority = $state('Urgent');
  let defaults = $derived(DEFAULT_SLA_HOURS[formPriority] ?? DEFAULT_SLA_HOURS.Normal);

  /**
   * "6h" for a target this org set, "4h default" for one it never touched.
   * The distinction is the point: an unlabelled number reads as a decision.
   */
  function targetLabel(
    policy: EscalationPolicyRow,
    half: 'first_response' | 'resolution' | 'next_response'
  ) {
    const configured = policy[`${half}_hours` as const];
    if (configured) return m.settings_escalation_h({ configured });
    const fallback = (DEFAULT_SLA_HOURS[policy.priority] ?? DEFAULT_SLA_HOURS.Normal)[half];
    return m.settings_escalation_h_default({ fallback });
  }

  function openCreate() {
    editing = 'new';
    firstResponseAction = 'notify';
    resolutionAction = 'notify';
    firstResponseTarget = '';
    resolutionTarget = '';
    formPriority = availablePriorities[0] ?? 'Urgent';
    firstResponseHours = '';
    resolutionHours = '';
    nextResponseHours = '';
  }

  function openEdit(p: EscalationPolicyRow) {
    editing = p;
    firstResponseAction = p.first_response_action;
    resolutionAction = p.resolution_action;
    firstResponseTarget = p.first_response_target?.id ?? '';
    resolutionTarget = p.resolution_target?.id ?? '';
    formPriority = p.priority;
    // Empty means "no override", which the placeholder explains. Rendering a 0
    // or the default here would make an unset target look deliberately chosen.
    firstResponseHours = p.first_response_hours ?? '';
    resolutionHours = p.resolution_hours ?? '';
    // Prefilled like the other two, and not optional: the edit form PUTs every
    // field `readValues` reads, and an input missing from the form reads as ''
    // and clears the override.
    nextResponseHours = p.next_response_hours ?? '';
  }

  /**
   * A stored target the picker cannot offer.
   *
   * `getOrgPeopleAndTeams` only ever returns active profiles, while
   * `EscalationPolicy.first_response_target` / `resolution_target` carry
   * whoever was chosen, deactivated or not, and `cases/tasks.py` escalates to
   * them with no active filter. A select with no matching option submits
   * nothing, `readValues` reads that absence as `''`, and `buildBody` turns
   * `''` into `null`. So without an option of its own, opening this form to
   * change one unrelated field would stop Urgent breaches escalating to
   * anybody. It would also hide the "does nothing" warning at the moment it
   * became true, because the binding keeps the stale id when the browser
   * deselects.
   */
  let missingFirstTarget = $derived(
    editing && editing !== 'new' ? missingOption(data.people, editing.first_response_target) : null
  );
  let missingResolutionTarget = $derived(
    editing && editing !== 'new' ? missingOption(data.people, editing.resolution_target) : null
  );
  // The same for the notify team. Teams have no active flag, so a stored team
  // is missing from the list only when the list failed to load. With no option
  // to match, the select falls back to "No team" and saving clears it.
  let missingTeam = $derived(
    editing && editing !== 'new' ? missingOption(data.teams, editing.notify_team) : null
  );
  // A failed people fetch leaves every stored target unlisted too. Kept all the
  // same, but not labelled "no longer active", which would be untrue.
  const unlistedTargetLabel = (name: string) =>
    data.options_failed ? name : inactiveOptionLabel(name);
</script>

<PageHeader title={m.settings_escalation_title()}>
  {#snippet crumb()}<SettingsCrumb />{/snippet}
  {#snippet sub()}
    {#if allConfigured}
      {m.settings_escalation_all_priorities_configured()}
    {:else}
      {#each messageParts(({ count }) => m.settings_escalation_configured_total( { count } ), 'count') as part, position (position)}
        {#if typeof part === 'string'}{part}
        {:else}<span class="v2-num">{count(policies.length)}</span>
        {/if}
      {/each}
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if data.can_edit && !editing && availablePriorities.length > 0}
      <button class="v2-btn v2-btn-primary" onclick={openCreate}
        ><Plus />{m.settings_escalation_new_policy()}</button
      >
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-top:18px;padding-bottom:32px">
    {#if editing}
      {@const current = editing}
      <SettingsFormPanel
        title={current === 'new'
          ? m.settings_escalation_new_policy()
          : m.settings_escalation_edit_priority_policy({
              priority: CASE_PRIORITY_LABEL[current.priority] ?? current.priority
            })}
        action={current === 'new' ? '?/create' : '?/update'}
        error={current === 'new' ? form?.create?.error : form?.update?.error}
        submitLabel={current === 'new'
          ? m.settings_escalation_add_policy()
          : m.settings_escalation_save_policy()}
        oncancel={() => (editing = null)}
        ondone={() => (editing = null)}
      >
        {#snippet fields()}
          {#if current !== 'new'}
            <input type="hidden" name="id" value={current.id} />
          {/if}

          <div class="v2-field">
            <label for="e-priority">{m.common_priority()}</label>
            {#if current === 'new'}
              <select
                id="e-priority"
                class="v2-input"
                name="priority"
                bind:value={formPriority}
                required
              >
                {#each availablePriorities as p (p)}
                  <option value={p}>{CASE_PRIORITY_LABEL[p] ?? p}</option>
                {/each}
              </select>
            {:else}
              <div style="font-size:13px">
                {CASE_PRIORITY_LABEL[current.priority] ?? current.priority}
              </div>
              <p class="v2-hint">{m.settings_escalation_priority_immutable_hint()}</p>
            {/if}
          </div>

          <div class="v2-field">
            <label for="e-fr-hours">{m.settings_escalation_first_response_target_hours()}</label>
            <input
              id="e-fr-hours"
              class="v2-input"
              name="first_response_hours"
              type="number"
              inputmode="numeric"
              min="1"
              max="8760"
              placeholder={m.settings_escalation_default({ hours: defaults.first_response })}
              bind:value={firstResponseHours}
            />
            <!-- Says "a ticket at this priority" rather than naming the
                 priority, which produced "a urgent ticket" for three of the
                 four values. -->
            <p class="v2-hint">
              {m.settings_escalation_first_response_target_hint({ hours: defaults.first_response })}
            </p>
          </div>

          <div class="v2-field">
            <label for="e-nr-hours">{m.settings_escalation_next_response_target_hours()}</label>
            <input
              id="e-nr-hours"
              class="v2-input"
              name="next_response_hours"
              type="number"
              inputmode="numeric"
              min="1"
              max="8760"
              placeholder={m.settings_escalation_default({ hours: defaults.next_response })}
              bind:value={nextResponseHours}
            />
            <!-- Scored by `compute_nrt` on wall-clock hours and read by no
                 escalation scan, so the hint says both rather than letting the
                 business-hours note above and the footer imply otherwise. -->
            <p class="v2-hint">
              {m.settings_escalation_next_response_target_hint({ hours: defaults.next_response })}
            </p>
          </div>

          <div class="v2-field">
            <label for="e-res-hours">{m.settings_escalation_resolution_target_hours()}</label>
            <input
              id="e-res-hours"
              class="v2-input"
              name="resolution_hours"
              type="number"
              inputmode="numeric"
              min="1"
              max="8760"
              placeholder={m.settings_escalation_default({ hours: defaults.resolution })}
              bind:value={resolutionHours}
            />
            <p class="v2-hint">
              {m.settings_escalation_resolution_target_hint()}
            </p>
          </div>

          <div class="v2-field">
            <label for="e-fr-action">{m.settings_escalation_first_response_action()}</label>
            <select
              id="e-fr-action"
              class="v2-input"
              name="first_response_action"
              bind:value={firstResponseAction}
            >
              {#each Object.entries(ESCALATION_ACTION_LABEL) as [value, label] (value)}
                <option {value}>{label}</option>
              {/each}
            </select>
          </div>

          <div class="v2-field">
            <label for="e-fr-target">{m.settings_escalation_first_response_target()}</label>
            <select
              id="e-fr-target"
              class="v2-input"
              name="first_response_target_id"
              bind:value={firstResponseTarget}
            >
              <option value="">{m.settings_escalation_nobody()}</option>
              {#if missingFirstTarget}
                <option value={missingFirstTarget.id}>
                  {unlistedTargetLabel(missingFirstTarget.name)}
                </option>
              {/if}
              {#each data.people as p (p.id)}
                <option value={p.id}>{p.name}</option>
              {/each}
            </select>
            <!-- Keyed on what is currently picked, not on what is stored, so
                 changing the select away from a deactivated target clears the
                 warning with it. -->
            {#if missingFirstTarget && firstResponseTarget === missingFirstTarget.id && !data.options_failed}
              <p class="v2-hint">
                {m.settings_escalation_target_inactive_hint()}
              </p>
            {:else if !firstResponseTarget}
              <!-- Not tied to the action. Picking Notify and leaving this empty
                   is the same dead half as picking Reassign and leaving it
                   empty: `_scan_org` never reaches `_dispatch_breach` without a
                   target. The action select is the control an admin is most
                   likely to believe fixed it. -->
              <p class="v2-hint">
                {m.settings_escalation_no_target_hint()}
              </p>
            {:else if !actionNotifies(firstResponseAction)}
              <p class="v2-hint">{m.settings_escalation_reassign_hint()}</p>
            {/if}
          </div>

          <div class="v2-field">
            <label for="e-res-action">{m.settings_escalation_resolution_action()}</label>
            <select
              id="e-res-action"
              class="v2-input"
              name="resolution_action"
              bind:value={resolutionAction}
            >
              {#each Object.entries(ESCALATION_ACTION_LABEL) as [value, label] (value)}
                <option {value}>{label}</option>
              {/each}
            </select>
          </div>

          <div class="v2-field">
            <label for="e-res-target">{m.settings_escalation_resolution_target()}</label>
            <select
              id="e-res-target"
              class="v2-input"
              name="resolution_target_id"
              bind:value={resolutionTarget}
            >
              <option value="">{m.settings_escalation_nobody()}</option>
              {#if missingResolutionTarget}
                <option value={missingResolutionTarget.id}>
                  {unlistedTargetLabel(missingResolutionTarget.name)}
                </option>
              {/if}
              {#each data.people as p (p.id)}
                <option value={p.id}>{p.name}</option>
              {/each}
            </select>
            <!-- Keyed on what is currently picked, not on what is stored, so
                 changing the select away from a deactivated target clears the
                 warning with it. -->
            {#if missingResolutionTarget && resolutionTarget === missingResolutionTarget.id && !data.options_failed}
              <p class="v2-hint">
                {m.settings_escalation_target_inactive_hint()}
              </p>
            {:else if !resolutionTarget}
              <!-- Not tied to the action. Picking Notify and leaving this empty
                   is the same dead half as picking Reassign and leaving it
                   empty: `_scan_org` never reaches `_dispatch_breach` without a
                   target. The action select is the control an admin is most
                   likely to believe fixed it. -->
              <p class="v2-hint">
                {m.settings_escalation_no_target_hint()}
              </p>
            {:else if !actionNotifies(resolutionAction)}
              <p class="v2-hint">{m.settings_escalation_reassign_hint()}</p>
            {/if}
          </div>

          <div class="v2-field">
            <label for="e-team">{m.settings_escalation_notify_team()}</label>
            <select id="e-team" class="v2-input" name="notify_team_id">
              <option value="" selected={current === 'new' || !current.notify_team}
                >{m.settings_escalation_no_team()}</option
              >
              {#if missingTeam}
                <option value={missingTeam.id} selected>{missingTeam.name}</option>
              {/if}
              {#each data.teams as t (t.id)}
                <option
                  value={t.id}
                  selected={current !== 'new' && current.notify_team?.id === t.id}
                >
                  {t.name}
                </option>
              {/each}
            </select>
            {#if data.options_failed}
              <p class="v2-hint" role="alert">
                {current === 'new'
                  ? m.settings_escalation_recipients_unavailable_create()
                  : m.settings_escalation_recipients_unavailable_edit()}
              </p>
            {:else if !data.teams.length}
              <p class="v2-hint">{m.settings_escalation_no_teams_in_this_org_yet()}</p>
            {/if}
          </div>

          {#if current === 'new'}
            <div class="v2-field">
              <label for="e-active">{m.settings_escalation_active()}</label>
              <label style="display:flex;gap:8px;align-items:center;font-weight:400">
                <input id="e-active" type="checkbox" name="is_active" value="true" checked />
                {m.settings_escalation_activate_hint()}
              </label>
            </div>
          {/if}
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

    {#if policies.length === 0}
      <!-- No policy for any priority. Without this the page falls to a header
           over a blank column, the each-block renders nothing and the trailing
           note hangs alone. The empty state says what a policy is and what its
           absence means, and centres itself like every other empty state. -->
      <EmptyState
        title={m.settings_escalation_no_escalation_policies_yet()}
        body={m.settings_escalation_empty_hint()}
      >
        {#snippet icon()}<BellOff size={21} />{/snippet}
      </EmptyState>
    {:else}
      {#if unheard > 0}
        <!-- The headline fact, above the table, because it is the reason to be
           on this page. Derived from the same rows shown below, not a
           separate figure that could disagree with them. -->
        <div class="v2-escalation-banner">
          <BellOff size={17} style="color:var(--v2-clay);flex:none;margin-top:1px" />
          <div>
            <div style="font-weight:600;font-size:13px">
              {#each messageParts(({ count }) => m.settings_escalation_unheard_breach_total( { count } ), 'count') as part, position (position)}
                {#if typeof part === 'string'}{part}
                {:else}<span class="v2-num">{count(unheard)}</span>
                {/if}
              {/each}
            </div>
            <p class="v2-sub" style="font-size:12px;margin:4px 0 0">
              {deadCount === 0
                ? m.settings_escalation_missing_recipients_summary()
                : m.settings_escalation_dead_policy_count({
                    count: deadCount,
                    total: policies.length
                  })}
              {m.settings_escalation_policy_must_fire()}
            </p>
          </div>
        </div>
      {/if}

      <div style="display:flex;flex-direction:column;gap:10px">
        {#each policies as p (p.id)}
          {@const first = escalationOutcome(p, 'first_response')}
          {@const res = escalationOutcome(p, 'resolution')}
          <div class="v2-card" style="padding:15px 16px;opacity:{p.is_active ? 1 : 0.62}">
            <div
              style="display:flex;gap:9px;align-items:center;margin-bottom:12px;justify-content:space-between"
            >
              <div style="display:flex;gap:9px;align-items:center;flex-wrap:wrap">
                <Pill tone={PRIORITY_TONE[p.priority]}
                  >{CASE_PRIORITY_LABEL[p.priority] ?? p.priority}</Pill
                >
                {#if !p.is_active}<Pill tone="slate">{m.automation_status_off()}</Pill>{/if}
                <!-- The promise itself. Naming the source of each number means
                     "4h" never reads as a deliberate choice when it is just the
                     built-in default nobody has changed. -->
                <span class="v2-sub" style="font-size:11.5px">
                  {m.settings_escalation_reply_next_reply_resolve({
                    first_response: targetLabel(p, 'first_response'),
                    next_response: targetLabel(p, 'next_response'),
                    resolution: targetLabel(p, 'resolution')
                  })}
                </span>
              </div>

              {#if data.can_edit}
                <div style="display:flex;gap:6px;align-items:center;flex:none">
                  <button class="v2-btn v2-btn-sm" type="button" onclick={() => openEdit(p)}>
                    {m.common_edit()}
                  </button>
                  {#if p.is_active}
                    <ConfirmAction
                      action="?/deactivate"
                      label={m.settings_escalation_turn_off()}
                      confirmLabel={m.settings_escalation_turn_off()}
                      explain={m.settings_escalation_deactivate_confirm()}
                      hidden={{ id: p.id }}
                    />
                  {:else}
                    <form method="POST" action="?/activate" use:enhance>
                      <input type="hidden" name="id" value={p.id} />
                      <button class="v2-btn v2-btn-sm" type="submit"
                        >{m.settings_escalation_turn_on()}</button
                      >
                    </form>
                  {/if}
                  <ConfirmAction
                    action="?/remove"
                    label={m.common_delete()}
                    confirmLabel={m.common_delete()}
                    explain={m.settings_escalation_delete_policy_confirm()}
                    hidden={{ id: p.id }}
                  />
                </div>
              {/if}
            </div>

            <div class="v2-escalation-halves">
              {#each [{ label: m.settings_escalation_missed_first_response(), note: teamIgnoredNote(p, 'first_response'), o: first, n: p.breaches_last_30d.first_response }, { label: m.settings_escalation_missed_resolution(), note: teamIgnoredNote(p, 'resolution'), o: res, n: p.breaches_last_30d.resolution }] as half (half.label)}
                <div class="v2-escalation-half">
                  <div class="v2-label" style="font-size:10px;margin-bottom:5px">{half.label}</div>
                  <div style="display:flex;gap:7px;align-items:flex-start">
                    {#if half.o.dead}
                      <TriangleAlert
                        size={14}
                        style="color:var(--v2-clay);flex:none;margin-top:2px"
                      />
                    {/if}
                    <span style="font-size:13px;{half.o.dead ? 'color:var(--v2-slate)' : ''}">
                      {half.o.text}
                    </span>
                  </div>
                  {#if half.note}
                    <!-- A `reassign` half never emails anybody: `_dispatch_breach`
                         builds a recipient list only for the two notify actions.
                         A team set on this policy does nothing on this half, and
                         the outcome sentence alone cannot say so without naming
                         a team the half does not use. -->
                    <div class="v2-sub" style="font-size:11.5px;margin-top:4px">
                      {half.note}
                    </div>
                  {/if}
                  <div class="v2-sub" style="font-size:11.5px;margin-top:6px">
                    {#each messageParts(({ count }) => (half.o.dead && half.n > 0 ? m.settings_escalation_unacted_breaches_recent : m.settings_escalation_breaches_recent)( { count } ), 'count') as part, position (position)}
                      {#if typeof part === 'string'}{part}
                      {:else}<span class="v2-num">{count(half.n)}</span>
                      {/if}
                    {/each}
                  </div>
                </div>
              {/each}
            </div>
          </div>
        {/each}
      </div>

      {#if availablePriorities.length > 0}
        <!-- Otherwise invisible. `breaches_last_30d` is attached to policies,
             so a priority with no policy contributes no row and no number
             anywhere, and its breaches escalate to nobody with nothing on the
             page saying so. -->
        <p class="v2-sub" style="font-size:11.5px;margin-top:16px;max-width:64ch">
          {m.settings_escalation_missing_priorities({
            priorities: joinWithAnd(
              availablePriorities.map((priority) => CASE_PRIORITY_LABEL[priority] ?? priority)
            )
          })}
        </p>
      {/if}

      <p class="v2-sub" style="font-size:11.5px;margin-top:16px;max-width:64ch">
        {#each messageParts(({ hours, analytics }) => m.settings_escalation_policy_timing( { hours, analytics } ), 'hours', 'analytics') as part, position (position)}
          {#if typeof part === 'string'}{part}
          {:else if part.slot === 'hours'}<a
              href={resolve('settings/business-hours')}
              style="color:inherit">{m.settings_escalation_business_hours()}</a
            >
          {:else}<a href={resolve('tickets/analytics')} style="color:inherit"
              >{m.settings_escalation_service_analytics()}</a
            >
          {/if}
        {/each}
      </p>
    {/if}
  </div>
</div>

<style>
  .v2-escalation-banner {
    display: flex;
    gap: 11px;
    align-items: flex-start;
    padding: 14px 16px;
    margin-bottom: 18px;
    border: 1px solid var(--v2-line);
    border-radius: var(--v2-radius);
    background: var(--v2-card);
  }
  .v2-escalation-halves {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 18px;
  }
  .v2-escalation-half + .v2-escalation-half {
    border-left: 1px solid var(--v2-line-soft);
    padding-left: 18px;
  }

  /* Class, not an inline grid. An inline grid-template-columns cannot be
     overridden here, which is how four earlier pages stayed two-column on a
     phone. */
  @media (max-width: 768px) {
    .v2-escalation-halves {
      grid-template-columns: 1fr;
    }
    .v2-escalation-half + .v2-escalation-half {
      border-left: 0;
      padding-left: 0;
      border-top: 1px solid var(--v2-line-soft);
      padding-top: 14px;
    }
  }
</style>
