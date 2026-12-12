<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import {
    CASE_PRIORITY_LABEL,
    CASE_TYPE_LABEL,
    APPROVAL_STATE_LABEL,
    APPROVAL_STATE_TONE,
    PRIORITY_TONE
  } from '#lib/v2/enums.js';
  import { resolve } from '$app/paths';
  /**
   * Every row here is a decision, so every row carries the decision. v1 sent
   * you into the case, then into a modal, to answer a yes/no question that was
   * already fully stated in the list.
   *
   * Two things this page refuses to fake:
   *
   * 1. `can_act` comes from the server (Approval.can_be_acted_on_by, minus your
   *    own requests). The client does not recompute it, the answer depends on
   *    rule.approvers and on your role, and guessing wrong means a button that
   *    403s.
   * 2. A row you cannot act on is shown, greyed, with the reason. Hiding it
   *    makes a stuck approval invisible to the only person who might chase the
   *    approver, which is how the oldest one here reached twenty hours.
   */
  import { enhance } from '$app/forms';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SectionTabs from '#lib/v2/components/SectionTabs.svelte';
  import StatCard from '#lib/v2/components/StatCard.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import { count, shortAge, relativeDays } from '#lib/v2/format.js';
  import { ShieldCheck, TriangleAlert, ChevronRight } from '@lucide/svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let totals = $derived(data.totals);
  let pending = $derived(data.approvals.filter((a: { state: string }) => a.state === 'pending'));

  /**
   * The first row you can actually act on. Only that one gets the ember
   * button: same rule as the Today queue, and for the same reason: a column
   * of identical orange buttons is a column with no emphasis in it, so the
   * colour stops meaning "start here". The rest are ordinary buttons and work
   * exactly the same.
   */
  let firstActionable = $derived(pending.find((a: { can_act: boolean }) => a.can_act)?.id ?? null);
  let decided = $derived(data.approvals.filter((a: { state: string }) => a.state !== 'pending'));
  let rules = $derived(data.rules);

  /** The one row whose reject-reason box is open (a rejection needs a reason). */
  let rejectingId = $state<string | null>(null);

  /**
   * Why a non-actionable row is blocked, in the words of the rule that says so.
   * Only called for rows that are neither yours nor actionable. An own request
   * gets its own banner, so this never has to explain that case.
   */
  function blockedReason(a: { rule: { approvers: string[]; approver_role: string } }) {
    if (a.rule.approvers.length)
      return m.support_tickets_approvals_named_approvers({
        names: a.rule.approvers.join(m.support_tickets_approvals_or())
      });
    if (a.rule.approver_role === 'ADMIN') return m.support_tickets_approvals_blocked_admin();
    if (a.rule.approver_role === 'MANAGER') return m.support_tickets_approvals_blocked_manager();
    return m.support_tickets_approvals_blocked_role({ role: a.rule.approver_role });
  }
</script>

<PageHeader title={m.support_tickets_approvals()}>
  {#snippet sub()}
    {#each messageParts(({ count }) => m.support_tickets_approvals_waiting_on_you( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.awaiting_you)}</span>
      {/if}
    {/each} ·
    {#each messageParts(({ count }) => m.support_tickets_approvals_org_pending( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(totals.pending)}</span>
      {/if}
    {/each}
  {/snippet}
</PageHeader>

<SectionTabs set="tickets" />

{#if form?.error}
  <div class="v2-pad" style="padding-top:12px;flex:none">
    <div class="v2-approval-error">{form.error}</div>
  </div>
{/if}

<div class="v2-pad" style="padding-top:16px;flex:none">
  <div class="v2-stats">
    <StatCard
      label={m.support_tickets_waiting_on_you()}
      value={count(totals.awaiting_you)}
      tone="clay"
      detail={m.support_tickets_nobody_else_can_clear_these()}
    />
    <StatCard
      label={m.support_tickets_pending_in_the_org()}
      value={count(totals.pending)}
      tone="ink"
    />
    <StatCard
      label={m.support_tickets_oldest_waiting()}
      value={m.support_tickets_duration_hours({ hours: totals.oldest_pending_hours })}
      tone={totals.oldest_pending_hours > 8 ? 'rust' : 'slate'}
      detail={m.support_tickets_a_case_cannot_close_until_this_clears()}
    />
    <StatCard
      label={m.support_tickets_decided_this_week()}
      value={count(totals.decided_this_week)}
      tone="moss"
    />
  </div>
</div>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-bottom:30px">
    {#if pending.length === 0}
      <EmptyState
        title={m.support_tickets_nothing_waiting()}
        body={m.support_tickets_approvals_land_here_when_someone_tries_to()}
      >
        {#snippet icon()}<ShieldCheck size={21} />{/snippet}
      </EmptyState>
    {:else}
      <div class="v2-label" style="margin-bottom:10px">{m.enum_case_status_pending()}</div>
      <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:26px">
        {#each pending as a (a.id)}
          {@const blocked = !a.is_own_request && !a.can_act ? blockedReason(a) : null}
          <div
            class="v2-card"
            style="padding:15px 16px;opacity:{blocked && !a.can_cancel ? 0.62 : 1}"
          >
            <div class="v2-approval">
              <div style="flex:1;min-width:0">
                <div class="v2-sub" style="font-size:11.5px;margin-bottom:3px">
                  {#if a.case.account}{a.case.account.name} ·
                  {/if}{#each messageParts(({ age }) => m.support_tickets_approvals_request_waiting( { name: a.requested_by, age } ), 'age') as part, position (position)}
                    {#if typeof part === 'string'}{part}
                    {:else}<span class="v2-num">{shortAge(a.created_at)}</span>
                    {/if}
                  {/each}
                </div>
                <a
                  href={resolve(`tickets/${a.case.id}`)}
                  style="color:inherit;font-weight:600;font-size:14px;text-decoration:none"
                >
                  {a.case.name}
                </a>
                <div style="display:flex;gap:6px;align-items:center;margin-top:7px;flex-wrap:wrap">
                  <Pill tone={PRIORITY_TONE[a.case.priority]}
                    >{CASE_PRIORITY_LABEL[a.case.priority] ?? a.case.priority}</Pill
                  >
                  <span class="v2-sub" style="font-size:11.5px">{a.rule.name}</span>
                </div>
              </div>

              <!-- The decision, in the row. Approve is the one ember control
                   on this page; reject is quiet, because the destructive
                   option should not be the eye-catching one. -->
              <div class="v2-approval-actions">
                {#if a.can_act}
                  {#if rejectingId === a.id}
                    <form method="POST" action="?/reject" use:enhance class="v2-reject-form">
                      <input type="hidden" name="id" value={a.id} />
                      <!-- svelte-ignore a11y_autofocus -->
                      <input
                        name="reason"
                        placeholder={m.support_tickets_reason_required()}
                        required
                        autofocus
                        class="v2-reject-input"
                      />
                      <button class="v2-btn" type="submit">{m.common_confirm()}</button>
                      <button class="v2-btn" type="button" onclick={() => (rejectingId = null)}>
                        {m.common_cancel()}
                      </button>
                    </form>
                  {:else}
                    <button class="v2-btn" onclick={() => (rejectingId = a.id)}
                      >{m.support_tickets_reject()}</button
                    >
                    <form method="POST" action="?/approve" use:enhance>
                      <input type="hidden" name="id" value={a.id} />
                      <button
                        class="v2-btn"
                        class:v2-btn-primary={a.id === firstActionable}
                        type="submit"
                      >
                        {m.support_tickets_approve()}
                      </button>
                    </form>
                  {/if}
                {:else if blocked}
                  <span class="v2-sub v2-approval-reason">
                    {blocked}
                  </span>
                {/if}
                <!-- `can_cancel` is the cancel endpoint's rule: the requester,
                     or an admin on anyone's request. Filing it is not the test. -->
                {#if a.can_cancel && rejectingId !== a.id}
                  <form method="POST" action="?/cancel" use:enhance>
                    <input type="hidden" name="id" value={a.id} />
                    <button class="v2-btn" type="submit">{m.support_tickets_withdraw()}</button>
                  </form>
                {/if}
              </div>
            </div>

            {#if a.is_own_request}
              <!-- Separation of duties is now enforced in ApprovalApproveView:
                   the requester cannot approve or reject their own request, so
                   `can_act` is false here and the buttons above are absent.
                   This explains why. -->
              <div
                style="display:flex;gap:9px;align-items:center;margin-top:12px;padding-top:11px;border-top:1px solid var(--v2-line-soft)"
              >
                <TriangleAlert size={15} style="color:var(--v2-clay);flex:none" />
                <span class="v2-sub" style="font-size:12px">
                  {m.support_tickets_you_raised_this_request_so_you_cannot()}
                </span>
              </div>
            {/if}
          </div>
        {/each}
      </div>
    {/if}

    {#if decided.length}
      <div class="v2-label" style="margin-bottom:10px">{m.support_tickets_recently_decided()}</div>
      <div class="v2-card" style="overflow:hidden;margin-bottom:26px">
        {#each decided as a (a.id)}
          <div
            style="display:flex;gap:12px;align-items:flex-start;padding:12px 15px;border-bottom:1px solid var(--v2-line-soft)"
          >
            <div style="flex:1;min-width:0">
              <a
                href={resolve(`tickets/${a.case.id}`)}
                style="color:inherit;font-size:13px;font-weight:550;text-decoration:none"
              >
                {a.case.name}
              </a>
              <div class="v2-sub" style="font-size:11.5px;margin-top:2px">
                {a.state === 'cancelled'
                  ? m.support_tickets_approvals_withdrawn_by({ name: a.requested_by })
                  : m.support_tickets_approvals_decided_by({
                      decision: APPROVAL_STATE_LABEL[a.state],
                      name: a.approver,
                      date: relativeDays(a.decided_at)
                    })}
              </div>
              <!-- A rejection always carries a reason: the endpoint returns
                   400 without one, so the column is never empty. -->
              {#if a.reason}
                <div class="v2-sub" style="font-size:12px;margin-top:5px;white-space:normal">
                  “{a.reason}”
                </div>
              {:else if a.note}
                <div class="v2-sub" style="font-size:12px;margin-top:5px;white-space:normal">
                  “{a.note}”
                </div>
              {/if}
            </div>
            <Pill tone={APPROVAL_STATE_TONE[a.state]}>{APPROVAL_STATE_LABEL[a.state]}</Pill>
          </div>
        {/each}
      </div>
    {/if}

    <div class="v2-label" style="margin-bottom:10px">
      {m.support_tickets_rules_that_gate_a_close()}
    </div>
    <div class="v2-card" style="overflow:hidden">
      {#each rules as r (r.id)}
        <div class="v2-setting">
          <div class="v2-setting-body">
            <b>{r.name}</b>
            <span class="v2-sub" style="font-size:11.5px">
              <!-- What the rule matches, in the order a person would say it.
                   A rule with no filters matches every close, which is worth
                   reading as a sentence rather than as three empty columns. -->
              {[
                r.match_priority
                  ? m.support_tickets_approvals_matching_priority({
                      priority: CASE_PRIORITY_LABEL[r.match_priority] ?? r.match_priority
                    })
                  : null,
                r.match_case_type
                  ? (CASE_TYPE_LABEL[r.match_case_type]?.toLowerCase() ??
                    r.match_case_type.toLowerCase())
                  : null,
                r.match_team
                  ? m.support_tickets_approvals_matching_team({ name: r.match_team.name })
                  : null
              ]
                .filter(Boolean)
                .join(' · ') || m.support_tickets_every_case()}
              <span aria-hidden="true">→</span>
              <span
                >{r.approvers.length
                  ? m.support_tickets_approvals_cleared_by_named({
                      names: r.approvers.join(m.support_tickets_approvals_or())
                    })
                  : r.approver_role === 'ADMIN'
                    ? m.support_tickets_approvals_cleared_by_admin()
                    : r.approver_role === 'MANAGER'
                      ? m.support_tickets_approvals_cleared_by_manager()
                      : m.support_tickets_approvals_cleared_by_role({
                          role: r.approver_role
                        })}</span
              >
            </span>
          </div>
          {#if r.pending_count}
            <span class="v2-sub v2-num" style="font-size:12px"
              >{m.support_tickets_approvals_waiting({ count: r.pending_count })}</span
            >
          {/if}
          <Pill tone={r.is_active ? 'moss' : 'slate'}
            >{r.is_active ? m.support_tickets_active() : m.support_tickets_off()}</Pill
          >
          <ChevronRight size={15} style="color:var(--v2-slate);flex:none" />
        </div>
      {/each}
    </div>

    <!-- MANAGER is a valid approver_role on the model but not a valid
         Profile.role, so a rule set to MANAGER currently matches nobody. Said
         here rather than left for someone to discover via a stuck queue. -->
    {#if rules.some((r: { is_active: boolean; approver_role: string; approvers: string[] }) => r.is_active && r.approver_role === 'MANAGER' && !r.approvers.length)}
      <p class="v2-sub" style="font-size:12px;margin-top:12px">
        {m.support_tickets_one_active_rule_is_cleared_by_managers()}
      </p>
    {/if}
  </div>
</div>

<style>
  .v2-approval {
    display: flex;
    gap: 12px;
    align-items: flex-start;
  }
  .v2-approval-actions {
    display: flex;
    gap: 7px;
    flex: none;
    align-items: center;
  }
  .v2-approval-actions form {
    display: contents;
  }
  .v2-reject-form {
    display: flex !important;
    gap: 6px;
    align-items: center;
  }
  .v2-reject-input {
    font: inherit;
    font-size: 12.5px;
    padding: 5px 9px;
    border: 1px solid var(--v2-line);
    border-radius: 6px;
    background: var(--v2-bg);
    color: inherit;
    min-width: 160px;
  }
  .v2-approval-error {
    padding: 11px 14px;
    border: 1px solid var(--v2-rust);
    border-radius: 8px;
    background: color-mix(in srgb, var(--v2-rust) 8%, transparent);
    color: var(--v2-rust);
    font-size: 13px;
  }
  .v2-approval-reason {
    font-size: 11.5px;
    max-width: 230px;
    text-align: right;
  }

  /* At 414px the desktop row leaves the ticket title about five words per
     line while the reason text takes half the width. Stack instead: the
     question first, the answer under it. */
  @media (max-width: 768px) {
    .v2-approval {
      flex-wrap: wrap;
    }
    .v2-approval-actions {
      width: 100%;
      margin-top: 12px;
      justify-content: flex-end;
    }
    /* flex:1 so the reason fills the row and reads from the left margin.
       Right-aligned prose in a flex-end container looks like a caption. */
    .v2-approval-reason {
      flex: 1;
      max-width: none;
      text-align: left;
    }
  }
</style>
