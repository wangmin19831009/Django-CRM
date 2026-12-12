<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import {
    CASE_STATUS_LABEL,
    CASE_PRIORITY_LABEL,
    CASE_TYPE_LABEL,
    PRIORITY_TONE,
    CASE_STATUS_TONE,
    APPROVAL_STATE_LABEL,
    APPROVAL_STATE_TONE
  } from '#lib/v2/enums.js';
  import { onMount, untrack } from 'svelte';
  import { resolve } from '$app/paths';
  import { enhance, type SubmitFunction } from '$app/forms';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import NextAction from '#lib/v2/components/NextAction.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import Avatar from '#lib/v2/components/Avatar.svelte';
  import MentionTextarea from '#lib/v2/components/MentionTextarea.svelte';
  import MentionBody from '#lib/v2/components/MentionBody.svelte';
  import {
    relativeDays,
    shortAge,
    longDate,
    relativeTime,
    money,
    hoursMinutes as hm
  } from '#lib/v2/format.js';
  import { cascadeSummary } from './close.js';
  import { approvalView } from './approval.js';
  import { insertAtCaret } from './composer.js';
  import {
    BookOpen,
    ChevronRight,
    Eye,
    EyeOff,
    MessageSquareQuote,
    GitBranch,
    GitMerge,
    Lock,
    Paperclip,
    Pencil,
    Play,
    Plus,
    ShieldCheck,
    Square,
    Ticket,
    Trash2,
    Unlink,
    X
  } from '@lucide/svelte';
  import CustomFieldsCard from '#lib/v2/components/CustomFieldsCard.svelte';
  import RelatedRecords from '#lib/v2/components/RelatedRecords.svelte';
  import { relatedView } from '#lib/v2/custom-objects.js';
  import { isOn } from '#lib/v2/modules.js';
  import { isBilled, unbilledEntries } from '#lib/v2/time-entry.js';
  import { localizedLabels } from '#lib/v2/labels.js';
  import { BILL_GROUPINGS } from '#lib/v2/projects.js';
  import { isOrgAdmin } from '#lib/admin.js';
  import type { components } from '#lib/api-schema.js';
  import type { PageData, PageProps } from './$types';

  const BILL_GROUPING_LABEL = localizedLabels({
    single: m.support_tickets_bill_group_single,
    person: m.support_tickets_bill_group_person,
    task: m.support_tickets_bill_group_task,
    entry: m.support_tickets_bill_group_entry
  });

  type TimeEntry = components['schemas']['TimeEntry'];

  let { data, form }: PageProps = $props();

  function approvalDecision(decision: string, approver: string | null, age: string) {
    switch (decision) {
      case 'approved':
        return approver
          ? m.support_tickets_approval_approved_by_when({ name: approver, age })
          : m.support_tickets_approval_approved_when({ age });
      case 'rejected':
        return approver
          ? m.support_tickets_approval_rejected_by_when({ name: approver, age })
          : m.support_tickets_approval_rejected_when({ age });
      case 'cancelled':
        return approver
          ? m.support_tickets_approval_cancelled_by_when({ name: approver, age })
          : m.support_tickets_approval_cancelled_when({ age });
      default:
        return approver
          ? m.support_tickets_approval_other_by_when({ decision, name: approver, age })
          : m.support_tickets_approval_other_when({ decision, age });
    }
  }
  let related = $derived(relatedView(data.related));

  let { ticket, conversation, articles, alsoOpen, contacts, attachments, activity, canReply } =
    $derived(data);

  /*
   * Closing a parent takes a confirm step, because it can close other people's
   * tickets. `data.close` is present only when the ticket has children, so an
   * ordinary ticket keeps the one-click Close it always had.
   *
   * The checkbox starts where the org set it
   * (`auto_close_children_on_parent_close`), which is the only place that
   * setting reaches a web user, and the person closing can always move it. It
   * is disabled when nothing linked is open, since there is nothing for a
   * cascade to do.
   */
  let closePanel = $state(false);
  let cascade = $state(false);
  let hasOpenChildren = $derived((data.close?.descendants ?? []).length > 0);

  function openClosePanel() {
    cascade = hasOpenChildren && data.close?.cascade_default === true;
    closePanel = true;
  }

  /*
   * Merging and unmerging confirm in the page, the same way closing a parent
   * does: picking a target (or pressing Unmerge on a row) only opens the
   * confirm step, and nothing is sent until its own button is pressed. The
   * picker itself is a GET form (`?merge=1&q=`), so searching works without
   * scripting; the candidates are the API's `merge-targets/`, never the list.
   */
  let mergeTarget = $state<PageData['merge']['targets'][number] | null>(null);
  let unmergeSource = $state<PageData['mergedFrom'][number] | null>(null);

  /*
   * Parent and child tickets, the same arrangement: the parent picker is a GET
   * form (`?link=1&lq=`), picking a row opens the confirm step, and detaching
   * asks in the page first. Link and detach are offered only where the API
   * says this person may change the ticket (`canReply`, the write rule
   * `link/` takes). The panel shows for a ticket in a tree, a problem ticket,
   * or while the picker is open.
   */
  let linkTarget = $state<PageData['link']['candidates'][number] | null>(null);
  let confirmDetach = $state(false);
  let inTree = $derived(Boolean(ticket.parent || ticket.child_count > 0 || ticket.is_problem));

  /*
   * The composer owns its own text rather than reading it back from `data`, so
   * a revalidation cannot wipe a half-written reply. It is cleared only on a
   * send that actually succeeded; `update({ reset: false })` below leaves it
   * alone otherwise, which is what makes a rejected send recoverable.
   */
  let body = $state(untrack(() => form?.macroText ?? ''));
  let internal = $state(false);
  let sending = $state(false);

  // The picked file's name, mirrored out of the input so the composer can show
  // and clear it. `fileInput` is the element itself. A file input's value can
  // only be cleared through the DOM, not by rebinding.
  let fileName = $state('');
  let fileInput: HTMLInputElement | undefined = $state();

  function pickFile(e: Event) {
    fileName = (e.currentTarget as HTMLInputElement).files?.[0]?.name ?? '';
  }
  function clearFile() {
    if (fileInput) fileInput.value = '';
    fileName = '';
  }

  // A ticket accepts a file on its own, the API saves the attachment in a block
  // separate from the comment, so the composer sends when there is either text
  // or a file.
  let canSend = $derived(Boolean(body.trim() || fileName));

  /** The reply box, so a saved reply lands at the caret. */
  let replyBox: HTMLTextAreaElement | undefined = $state();
  let macroBusy = $state(false);
  let macroError = $state('');

  /*
   * Macro actions. The macro chosen in the picker (`pickedId`) decides the
   * button: one with text is inserted, one without is applied at once. An
   * inserted macro that carries actions puts them on the composer as chips
   * (`composerMacro`, with `kept` the chips still on); the reply form sends
   * the kept ones and they apply right after the reply posts. The composer is
   * shown only to someone who may change the ticket (`canReply`, the API's
   * write rule), and the API checks it again on apply.
   */
  let pickedId = $state('');
  let picked = $derived(data.macros?.find((m) => m.id === pickedId) ?? null);

  function macroWithActions(id: string | null | undefined) {
    const m = data.macros?.find((x) => x.id === id);
    return m?.chips?.length ? m : null;
  }
  let composerMacro = $state(untrack(() => macroWithActions(form?.macroId)));
  let kept: string[] = $state(
    untrack(() => (macroWithActions(form?.macroId)?.chips ?? []).map((c: { key: string }) => c.key))
  );
  let keptChips = $derived((composerMacro?.chips ?? []).filter((c) => kept.includes(c.key)));

  function dropMacro() {
    composerMacro = null;
    kept = [];
  }

  /*
   * SvelteKit keeps this component when only `[id]` changes (a link to
   * another ticket), and the composer's state is its own rather than read
   * from `data`. Without this, a half-written reply, its macro chips and its
   * file would follow the person onto the next ticket and be sent there. The
   * id it last belonged to is kept so the first run (hydration, possibly with
   * a no-script `form.macroText` in the box) resets nothing.
   */
  let composerFor = untrack(() => ticket.id);
  $effect.pre(() => {
    const id = ticket.id;
    if (id === composerFor) return;
    composerFor = id;
    untrack(() => {
      body = '';
      internal = false;
      clearFile();
      dropMacro();
      pickedId = '';
      macroError = '';
    });
  });

  /*
   * A saved reply is expanded on the server (placeholders, the ticket's read
   * rule, the usage count) and only ever typed into the box: the person reads
   * it and sends it through the ordinary reply, or does not. Without script
   * the form posts and the page comes back with `form.macroText`, which seeds
   * the box; the picker then shows only Insert, and the server applies a
   * macro with no text instead. Apply (a macro with no text) reloads the
   * page, since it changed the ticket.
   */
  const insertMacro: SubmitFunction = ({ formData, action }) => {
    const id = String(formData.get('macro_id') ?? '');
    const applying = action.search.includes('applyMacro');
    macroBusy = true;
    macroError = '';
    return async ({ result, update }) => {
      macroBusy = false;
      if (result.type === 'failure') {
        macroError = result.data?.macroError ?? m.support_tickets_could_not_use_this_saved_reply();
        return;
      }
      if (result.type !== 'success') return;
      // Insert on a macro with no text is applied by the server (the list
      // may have changed since this page loaded), so it reloads like Apply.
      if (applying || result.data?.macroApplied) {
        await update({ reset: false });
        return;
      }
      if (typeof result.data?.macroText === 'string') {
        const next = insertAtCaret(
          body,
          replyBox?.selectionStart ?? null,
          replyBox?.selectionEnd ?? null,
          result.data.macroText
        );
        body = next.text;
        composerMacro = macroWithActions(id);
        kept = (composerMacro?.chips ?? []).map((c) => c.key);
        requestAnimationFrame(() => {
          replyBox?.focus();
          replyBox?.setSelectionRange(next.caret, next.caret);
        });
      }
    };
  };

  const send: SubmitFunction = () => {
    sending = true;
    return async ({ result, update }) => {
      sending = false;
      // `sent` also rides on a failure that came after the reply went out (a
      // refused status change or macro action), so the box clears then too
      // rather than inviting the same reply a second time.
      if (result.type === 'success' || (result.type === 'failure' && result.data?.sent)) {
        body = '';
        clearFile();
        dropMacro();
      }
      await update({ reset: false });
    };
  };

  /*
   * ── Time ──────────────────────────────────────────────────────────────
   *
   * `data.time.entries` holds what THIS person may see: their own rows, or
   * the whole team's for an admin, which is the API's decision. The totals
   * beside the heading come from `ticket.time_summary` instead, computed
   * across everybody, so a ticket three agents have worked does not report a
   * third of its time to each of them. Adding up the rows on screen would.
   *
   * `entries` is null, not empty, when the fetch failed. The two are
   * different answers and the panel says which.
   */
  let time = $derived(data.time);

  /*
   * Approval to close. Shown when a rule gates this ticket or a request was
   * ever filed on it; every action is gated on a fact the API sent (see
   * `approval.js`), and the API decides again on submit.
   */
  let approval = $derived(
    approvalView(data.approvals, data.approvalRule, {
      canReply,
      isOpen: ticket.is_open === true
    })
  );
  let entries = $derived(time.entries);
  let timesheetOn = $derived(isOn(data.modules, 'timesheet'));
  let knowledgeOn = $derived(isOn(data.modules, 'knowledge_base'));
  let timeSummary = $derived(ticket.time_summary);

  /** Minutes since this page loaded, added to the server's own measurement. */
  let sinceLoad = $state(0);
  onMount(() => {
    const opened = Date.now();
    const id = setInterval(() => {
      sinceLoad = Math.floor((Date.now() - opened) / 60000);
    }, 30000);
    return () => clearInterval(id);
  });

  /**
   * How long a running timer has been going.
   *
   * Measured server-side up to page load, ticked locally after that. The
   * browser only ever contributes minutes it watched pass, so a machine with
   * the wrong date cannot report a timer as eight hours old.
   */
  const runningMinutes = (entry: TimeEntry) =>
    Math.floor((Date.parse(time.now) - Date.parse(entry.started_at)) / 60000) + sinceLoad;

  /**
   * Whose entry this is. Both sides are User ids: `user_details.id` on the
   * row, and the JWT's `user_id` passed down by the loader. Comparing the
   * Profile id to it would be false for everyone, silently, and the Stop
   * button would never appear.
   */
  const isMine = (entry: TimeEntry) => entry.profile?.user_details?.id === time.viewerUserId;

  /** This person's own running timer, if they have one on this ticket. */
  let myTimer = $derived((entries ?? []).find((e) => !e.ended_at && isMine(e)));

  let timeBusy = $state(false);

  /* Bill time: admins, while Invoices is on, on a ticket with an account.
     The action works out the entries again from the API; these say only
     whether to offer it and what it would take. */
  let toBill = $derived(unbilledEntries(entries));
  let billOffered = $derived(
    isOrgAdmin(data) && isOn(data.modules, 'invoices') && Boolean(ticket.account?.id)
  );

  /**
   * The entry whose row is asking "delete?", if any.
   *
   * An in-page step rather than the native `confirm()`, which blocks the
   * browser automation this app is smoke-tested with. Deleting is the one
   * control here that needs JavaScript; it is also the only one that destroys
   * something, so a version of this page with scripting off losing it is the
   * right way round.
   */
  let confirmDelete = $state('');

  const timeSubmit: SubmitFunction = () => {
    timeBusy = true;
    return async ({ update }) => {
      timeBusy = false;
      // `reset: false` keeps a rejected "log time" form filled in. Retyping
      // the description because the minutes were wrong is a small insult.
      await update({ reset: false });
    };
  };

  /**
   * The one thing that needs a person right now, said as the state it is.
   * Ember when the ball is in our court, rust when a target has already been
   * missed. Only "needs you" states earn a banner: a ticket waiting on the
   * customer is not blocked on us, so it stays a quiet line below, and a healthy
   * open ticket gets nothing at all.
   *
   * The mock had a `next_action` sentence telling the agent what to do; nothing
   * on `Case` supports inventing that, so this states the situation and stops.
   */
  let alert: { tone: 'ember' | 'rust'; label: string; text: string } | null = $derived.by(() => {
    if (!ticket.is_open) return null;
    if (!ticket.first_response_at) {
      return ticket.first_response_breached
        ? {
            tone: 'rust',
            label: m.support_tickets_first_reply_overdue(),
            text: m.support_tickets_past_its_first_reply_target_and_still()
          }
        : {
            tone: 'ember',
            label: m.support_tickets_needs_a_first_reply(),
            text: m.support_tickets_nobody_has_replied_yet_a_reply_below()
          };
    }
    // Waiting on the customer is not something we can act on, so it is not a
    // banner. It falls through to the quiet line below.
    if (ticket.status === 'Pending') return null;
    if (!ticket.assignee) {
      return {
        tone: 'ember',
        label: m.support_tickets_no_owner(),
        text: m.support_tickets_answered_but_nobody_owns_it_assign_someone()
      };
    }
    return null;
  });

  let waiting = $derived(
    ticket.is_open && ticket.status === 'Pending' && Boolean(ticket.first_response_at)
  );

  /**
   * The three SLA states, in the palette's own terms: rust for missed, clay
   * for the warning band ("aging_status yellow" is exactly what clay is for),
   * and ordinary text for on track. Breached wins, because the two are
   * exclusive server-side and a tie would mean a bug worth seeing as red.
   */
  function slaColor(breached: boolean, atRisk: boolean) {
    if (breached) return 'color:var(--v2-rust)';
    if (atRisk) return 'color:var(--v2-clay)';
    return '';
  }
</script>

<PageHeader title={ticket.name} record>
  {#snippet leading()}
    <!-- Whose ticket this is, at a glance. The account's mark where there is
         one; a ticket glyph where nobody is attached. -->
    {#if ticket.account}
      <Avatar name={ticket.account.name} size={42} />
    {:else}
      <span class="ticket-glyph" aria-hidden="true"><Ticket size={20} /></span>
    {/if}
  {/snippet}
  {#snippet crumb()}
    <a href={resolve('tickets')}>{m.nav_tickets()}</a>
    {#if ticket.account}
      <ChevronRight size={12} />
      <a href={resolve(`accounts/${ticket.account.id}`)}>{ticket.account.name}</a>
    {/if}
  {/snippet}
  {#snippet actions()}
    <!-- Anyone who may open the ticket may watch it. The state is the API's
         `is_current_user_watching`; hidden when that could not be loaded. -->
    {#if data.watchers}
      <form
        method="POST"
        action={data.watchers.watching ? '?/unwatch' : '?/watch'}
        use:enhance
        style="display:contents"
      >
        <button class="v2-btn" aria-pressed={data.watchers.watching}>
          {#if data.watchers.watching}<EyeOff size={12} />{m.support_tickets_unwatch()}{:else}<Eye
              size={12}
            />{m.support_tickets_watch()}{/if}
        </button>
      </form>
    {/if}
    {#if canReply}
      <a class="v2-btn" href={resolve(`tickets/${ticket.id}/edit`)}
        ><Pencil size={12} />{m.common_edit()}</a
      >
    {/if}
    {#if data.canMerge && !data.merge.open}
      <a class="v2-btn" href={resolve(`tickets/${ticket.id}?merge=1`)}
        ><GitMerge size={12} />{m.support_tickets_merge_into()}</a
      >
    {/if}
    {#if canReply && !inTree && !data.link.open}
      <a class="v2-btn" href={resolve(`tickets/${ticket.id}?link=1`)}
        ><GitBranch size={12} />{m.support_tickets_link_parent()}</a
      >
    {/if}
    <!-- Status changes and the close-with-children cascade take the ticket's
         write rule on the server (`comment_permission`); a reader who may not
         reply is not offered them. The API refuses them anyway. -->
    {#if canReply && ticket.is_open}
      <form method="POST" action="?/setStatus" use:enhance style="display:contents">
        {#if ticket.status !== 'Pending'}
          <button class="v2-btn" name="status" value="Pending"
            >{m.support_tickets_set_to_pending()}</button
          >
        {/if}
        {#if !data.close}
          <button class="v2-btn v2-btn-primary" name="status" value="Closed"
            >{m.support_tickets_close()}</button
          >
        {/if}
      </form>
      <!-- A parent ticket closes through a confirm step, since the same click
           can close tickets belonging to other people. Outside the form above
           so this button never submits it. -->
      {#if data.close && !closePanel}
        <button class="v2-btn v2-btn-primary" type="button" onclick={openClosePanel}
          >{m.support_tickets_close()}</button
        >
      {/if}
    {:else if canReply}
      <form method="POST" action="?/setStatus" use:enhance style="display:contents">
        <button class="v2-btn" name="status" value="New">{m.support_tickets_reopen()}</button>
      </form>
    {/if}
  {/snippet}
</PageHeader>

<div style="display:flex;flex:1;min-height:0;overflow:hidden">
  <div class="v2-main">
    <div
      class="v2-pad"
      style="padding-top:12px;display:flex;gap:7px;align-items:center;flex-wrap:wrap;flex:none"
    >
      <Pill tone={PRIORITY_TONE[ticket.priority]}
        >{CASE_PRIORITY_LABEL[ticket.priority] ?? ticket.priority}</Pill
      >
      <Pill tone={CASE_STATUS_TONE[ticket.status]}
        >{CASE_STATUS_LABEL[ticket.status] ?? ticket.status}</Pill
      >
      {#if ticket.case_type}<Pill tone="slate"
          >{CASE_TYPE_LABEL[ticket.case_type] ?? ticket.case_type}</Pill
        >{/if}
      <span class="v2-sub">
        <!-- There is no ticket number. `Case` has a UUID and a subject, so the
             subject is the identifier and the age is the useful fact. -->
        {m.support_tickets_opened_ago({ age: shortAge(ticket.opened_at) })}
        {#if ticket.first_response_at}
          {m.support_tickets_first_reply_time({ time: relativeTime(ticket.first_response_at) })}
        {/if}
        {#if ticket.escalation_count > 0}
          · <span style="color:var(--v2-rust)"
            >{m.support_tickets_escalation_count({ count: ticket.escalation_count })}</span
          >
        {/if}
      </span>
    </div>

    <div class="v2-scroll">
      <div class="v2-pad" style="padding-top:14px;padding-bottom:24px">
        {#if form?.error}
          <p
            class="v2-card"
            style="padding:10px 13px;margin-bottom:16px;color:var(--v2-rust);font-size:13px"
          >
            {form.error}
          </p>
        {/if}

        {#if form?.closed}
          <p class="v2-card" style="padding:10px 13px;margin-bottom:16px;font-size:13px">
            {form.closed}
          </p>
        {/if}

        {#if form?.unmerged}
          <p class="v2-card" style="padding:10px 13px;margin-bottom:16px;font-size:13px">
            {form.unmerged}
          </p>
        {/if}

        {#if form?.detached}
          <p class="v2-card" style="padding:10px 13px;margin-bottom:16px;font-size:13px">
            {form.detached}
          </p>
        {/if}

        {#if data.merge.open}
          <section class="v2-card merge-panel">
            <div style="font-weight:600;font-size:13.5px">
              {m.support_tickets_merge_heading({ name: ticket.name })}
            </div>
            <form method="GET" class="merge-search">
              <input type="hidden" name="merge" value="1" />
              <input
                class="v2-input"
                type="search"
                name="q"
                value={data.merge.q}
                maxlength="200"
                placeholder={m.support_tickets_search_by_subject()}
                aria-label={m.support_tickets_search_tickets_to_merge_into()}
              />
              <button class="v2-btn">{m.common_search()}</button>
              <a class="v2-btn" href={resolve(`tickets/${ticket.id}`)}>{m.common_cancel()}</a>
            </form>

            {#if data.merge.error}
              <p class="v2-error" style="margin:12px 0 0">{data.merge.error}</p>
            {:else if data.merge.targets.length === 0}
              <p class="v2-sub" style="font-size:12.5px;margin:12px 0 0">
                {data.merge.q
                  ? m.support_tickets_no_ticket_you_could_merge_this_into()
                  : m.support_tickets_there_is_no_ticket_you_could_merge()}
              </p>
            {:else}
              <ul class="merge-list">
                {#each data.merge.targets as target (target.id)}
                  <li>
                    <button
                      type="button"
                      class="merge-option"
                      class:picked={mergeTarget?.id === target.id}
                      onclick={() => (mergeTarget = target)}
                    >
                      <span class="merge-option-name">{target.name}</span>
                      <span class="v2-sub" style="font-size:11.5px">
                        {CASE_STATUS_LABEL[target.status] ?? target.status} · {CASE_PRIORITY_LABEL[
                          target.priority
                        ] ?? target.priority}{target.account_name
                          ? ` · ${target.account_name}`
                          : ''}
                      </span>
                    </button>
                  </li>
                {/each}
              </ul>
            {/if}

            {#if mergeTarget}
              <form method="POST" action="?/merge" use:enhance class="merge-confirm">
                <input type="hidden" name="into" value={mergeTarget.id} />
                <p style="margin:0;font-size:12.5px;line-height:1.5">
                  {m.support_tickets_merge_confirm({
                    source: ticket.name,
                    target: mergeTarget.name
                  })}
                </p>
                <div class="merge-actions">
                  <button class="v2-btn v2-btn-primary" type="submit"
                    >{m.support_tickets_merge()}</button
                  >
                  <button class="v2-btn" type="button" onclick={() => (mergeTarget = null)}>
                    {m.common_cancel()}
                  </button>
                </div>
              </form>
            {/if}
          </section>
        {/if}

        <!--
          The confirm step for closing a parent. It names the tickets that go
          with it before anything happens, because they may belong to someone
          else and nobody is asked twice.

          The list is the subtree the API would actually close: open, active
          descendants of THIS ticket. Not the whole tree it sits in, which is
          what `/tree/` returns and what the earlier unwired version of this
          feature showed.
        -->
        {#if closePanel && data.close}
          <div class="v2-card v2-close-panel">
            <form
              method="POST"
              action="?/closeWithChildren"
              use:enhance={() =>
                async ({ update }) => {
                  await update();
                  closePanel = false;
                }}
            >
              <div style="font-weight:600;font-size:13.5px">
                {m.support_tickets_close_heading({ name: ticket.name })}
              </div>
              <p class="v2-sub" style="font-size:12.5px;margin:6px 0 0;line-height:1.5">
                {cascadeSummary({
                  count: data.close.descendants.length,
                  truncated: data.close.truncated
                })}
              </p>

              {#if hasOpenChildren}
                <ul class="v2-close-list">
                  {#each data.close.descendants as child (child.id)}
                    <li>
                      <span class="v2-close-name">{child.name}</span>
                      <Pill tone={CASE_STATUS_TONE[child.status]}
                        >{CASE_STATUS_LABEL[child.status] ?? child.status}</Pill
                      >
                    </li>
                  {/each}
                </ul>

                <label class="v2-close-check">
                  <input type="checkbox" name="cascade" bind:checked={cascade} />
                  <span>
                    <span style="font-weight:600">{m.support_tickets_close_these_as_well()}</span>
                    <span class="v2-sub" style="display:block;font-size:11.5px;margin-top:2px">
                      {m.support_tickets_each_one_gets_a_note_saying_it()}
                    </span>
                  </span>
                </label>

                <div class="v2-field" style="margin-top:12px">
                  <label for="close-comment">{m.support_tickets_why_optional()}</label>
                  <textarea
                    id="close-comment"
                    class="v2-input"
                    name="resolution_comment"
                    rows="2"
                    maxlength="1000"
                    placeholder={m.support_tickets_recorded_against_every_ticket_closed_with_this()}
                  ></textarea>
                </div>
              {/if}

              <div style="display:flex;gap:8px;margin-top:14px">
                <button class="v2-btn v2-btn-primary" type="submit">
                  {cascade
                    ? m.support_tickets_close_all_of_them()
                    : m.support_tickets_close_this_ticket()}
                </button>
                <button class="v2-btn" type="button" onclick={() => (closePanel = false)}>
                  {m.common_cancel()}
                </button>
              </div>
            </form>
          </div>
        {/if}

        {#if alert}
          <div style="margin-bottom:18px">
            <NextAction label={alert.label} text={alert.text} tone={alert.tone} />
          </div>
        {:else if waiting}
          <p class="v2-sub" style="margin:0 0 18px;font-size:12.5px">
            {m.support_tickets_waiting_on_the_customer_the_first_reply()}
          </p>
        {/if}

        {#if ticket.description}
          <div class="v2-card" style="padding:13px 15px;margin-bottom:18px">
            <div class="v2-label" style="margin-bottom:7px">
              {m.support_tickets_what_was_reported()}
            </div>
            <div style="font-size:13.5px;line-height:1.55;white-space:pre-wrap">
              {ticket.description}
            </div>
          </div>
        {/if}

        {#if data.customFields?.length}
          <div style="margin-bottom:18px">
            <CustomFieldsCard fields={data.customFields} flush />
          </div>
        {/if}

        {#if data.mergedFrom.length}
          <section class="v2-card merge-panel">
            <div class="v2-label" style="display:flex;align-items:center;gap:6px">
              <GitMerge size={12} />{m.support_tickets_merged_from()}
            </div>
            <ul class="merge-list">
              {#each data.mergedFrom as src (src.id)}
                <li class="merged-row">
                  <div style="min-width:0">
                    {#if src.restricted}
                      <span class="merge-option-name">{src.name}</span>
                    {:else}
                      <a class="merge-option-name" href={resolve(`tickets/${src.id}`)}>{src.name}</a
                      >
                    {/if}
                    {#if src.merged_at}
                      <div class="v2-sub" style="font-size:11.5px">
                        {m.support_tickets_merged_when({ time: relativeTime(src.merged_at) })}
                      </div>
                    {/if}
                  </div>
                  {#if src.can_unmerge && unmergeSource?.id !== src.id}
                    <button class="v2-btn" type="button" onclick={() => (unmergeSource = src)}>
                      {m.support_tickets_unmerge()}
                    </button>
                  {/if}
                  {#if unmergeSource?.id === src.id}
                    <form
                      method="POST"
                      action="?/unmerge"
                      use:enhance={() =>
                        async ({ update }) => {
                          await update();
                          unmergeSource = null;
                        }}
                      class="merge-confirm"
                    >
                      <input type="hidden" name="source_id" value={src.id} />
                      <p style="margin:0;font-size:12.5px;line-height:1.5">
                        {m.support_tickets_unmerge_confirm({ name: src.name })}
                      </p>
                      <div class="merge-actions">
                        <button class="v2-btn v2-btn-primary" type="submit"
                          >{m.support_tickets_unmerge()}</button
                        >
                        <button class="v2-btn" type="button" onclick={() => (unmergeSource = null)}>
                          {m.common_cancel()}
                        </button>
                      </div>
                    </form>
                  {/if}
                </li>
              {/each}
            </ul>
          </section>
        {/if}

        <!--
          Parent and child tickets, as the phone shows them: the parent this
          ticket sits under, then the whole tree it is part of (from the top,
          which is what `/tree/` returns), this ticket in bold. A ticket the
          viewer may not open keeps its place and its status but no name and no
          link. Everything stacks, so it holds at 390px.
        -->
        {#if inTree || data.link.open}
          <section class="v2-card tree-panel">
            <div class="tree-head">
              <div class="v2-label" style="display:flex;align-items:center;gap:6px">
                <GitBranch size={12} />{m.support_tickets_linked_tickets()}
                {#if ticket.is_problem}<Pill tone="rust">{m.support_tickets_problem()}</Pill>{/if}
              </div>
              {#if canReply && !data.link.open}
                <a class="v2-btn v2-btn-sm" href={resolve(`tickets/${ticket.id}?link=1`)}>
                  {ticket.parent
                    ? m.support_tickets_change_parent()
                    : m.support_tickets_link_parent()}
                </a>
              {/if}
            </div>

            {#if ticket.parent}
              <div class="tree-parent">
                <div style="min-width:0;flex:1">
                  <div class="v2-sub" style="font-size:11.5px">{m.support_tickets_parent()}</div>
                  {#if ticket.parent.restricted}
                    <span class="tree-name tree-restricted">{m.tickets_restricted()}</span>
                  {:else}
                    <a class="tree-name" href={resolve(`tickets/${ticket.parent.id}`)}
                      >{ticket.parent.name}</a
                    >
                  {/if}
                </div>
                {#if ticket.parent.status}
                  <Pill tone={CASE_STATUS_TONE[ticket.parent.status]}
                    >{CASE_STATUS_LABEL[ticket.parent.status] ?? ticket.parent.status}</Pill
                  >
                {/if}
                {#if canReply && !confirmDetach}
                  <button
                    class="v2-btn v2-btn-sm"
                    type="button"
                    onclick={() => (confirmDetach = true)}
                  >
                    <Unlink size={11} />{m.support_tickets_detach()}
                  </button>
                {/if}
              </div>
              {#if confirmDetach}
                <form
                  method="POST"
                  action="?/detachParent"
                  use:enhance={() =>
                    async ({ update }) => {
                      await update();
                      confirmDetach = false;
                    }}
                  class="merge-confirm"
                >
                  <p style="margin:0;font-size:12.5px;line-height:1.5">
                    {ticket.parent.restricted
                      ? m.support_tickets_detach_confirm_restricted()
                      : m.support_tickets_detach_confirm({ name: ticket.parent.name ?? '' })}
                  </p>
                  <div class="merge-actions">
                    <button class="v2-btn v2-btn-primary" type="submit"
                      >{m.support_tickets_detach()}</button
                    >
                    <button class="v2-btn" type="button" onclick={() => (confirmDetach = false)}>
                      {m.common_cancel()}
                    </button>
                  </div>
                </form>
              {/if}
            {/if}

            {#if data.tree && data.tree.rows.length > 1}
              <ul class="tree-list" aria-label={m.support_tickets_ticket_tree()}>
                {#each data.tree.rows as row (row.id)}
                  <li class="tree-row" class:tree-focus={row.focus} style="--depth:{row.depth}">
                    {#if row.restricted || row.focus}
                      <span class="tree-name" class:tree-restricted={row.restricted}
                        >{row.name}</span
                      >
                    {:else}
                      <a class="tree-name" href={resolve(`tickets/${row.id}`)}>{row.name}</a>
                    {/if}
                    {#if row.status}
                      <Pill tone={CASE_STATUS_TONE[row.status]}
                        >{CASE_STATUS_LABEL[row.status] ?? row.status}</Pill
                      >
                    {/if}
                  </li>
                  {#if row.truncated}
                    <li class="v2-sub tree-row" style="--depth:{row.depth + 1};font-size:11.5px">
                      {m.support_tickets_more_tickets_further_down_are_not_shown()}
                    </li>
                  {/if}
                {/each}
              </ul>
            {:else if ticket.child_count > 0}
              <p class="v2-sub" style="font-size:12.5px;margin:10px 0 0">
                {m.support_tickets_tree_load_failed_count({ count: ticket.child_count })}
              </p>
            {:else if !ticket.parent}
              <p class="v2-sub" style="font-size:12.5px;margin:10px 0 0">
                {m.support_tickets_not_linked_to_another_ticket_yet()}
              </p>
            {/if}

            {#if data.link.open}
              <div class="tree-picker">
                <div style="font-weight:600;font-size:13.5px">
                  {m.support_tickets_link_heading({ name: ticket.name })}
                </div>
                <form method="GET" class="merge-search">
                  <input type="hidden" name="link" value="1" />
                  <input
                    class="v2-input"
                    type="search"
                    name="lq"
                    value={data.link.q}
                    maxlength="200"
                    placeholder={m.support_tickets_search_by_subject()}
                    aria-label={m.support_tickets_search_tickets_to_link_under()}
                  />
                  <button class="v2-btn">{m.common_search()}</button>
                  <a class="v2-btn" href={resolve(`tickets/${ticket.id}`)}>{m.common_cancel()}</a>
                </form>

                {#if data.link.error}
                  <p class="v2-error" style="margin:12px 0 0">{data.link.error}</p>
                {:else if data.link.candidates.length === 0}
                  <p class="v2-sub" style="font-size:12.5px;margin:12px 0 0">
                    {data.link.q
                      ? m.support_tickets_no_ticket_you_could_link_this_under()
                      : m.support_tickets_there_is_no_ticket_you_could_link()}
                  </p>
                {:else}
                  <ul class="merge-list">
                    {#each data.link.candidates as candidate (candidate.id)}
                      <li>
                        <button
                          type="button"
                          class="merge-option"
                          class:picked={linkTarget?.id === candidate.id}
                          onclick={() => (linkTarget = candidate)}
                        >
                          <span class="merge-option-name">{candidate.name}</span>
                          <span class="v2-sub" style="font-size:11.5px">
                            {CASE_STATUS_LABEL[candidate.status] ?? candidate.status} · {CASE_PRIORITY_LABEL[
                              candidate.priority
                            ] ?? candidate.priority}
                          </span>
                        </button>
                      </li>
                    {/each}
                  </ul>
                {/if}

                {#if linkTarget}
                  <form
                    method="POST"
                    action="?/linkParent"
                    use:enhance={() =>
                      async ({ update }) => {
                        await update();
                        linkTarget = null;
                      }}
                    class="merge-confirm"
                  >
                    <input type="hidden" name="parent_id" value={linkTarget.id} />
                    <p style="margin:0;font-size:12.5px;line-height:1.5">
                      {ticket.parent
                        ? m.support_tickets_link_replace_parent({
                            name: ticket.name,
                            parent: linkTarget.name
                          })
                        : m.support_tickets_link_confirm({
                            name: ticket.name,
                            parent: linkTarget.name
                          })}
                    </p>
                    <div class="merge-actions">
                      <button class="v2-btn v2-btn-primary" type="submit"
                        >{m.support_tickets_link()}</button
                      >
                      <button class="v2-btn" type="button" onclick={() => (linkTarget = null)}>
                        {m.common_cancel()}
                      </button>
                    </div>
                  </form>
                {/if}
              </div>
            {/if}
          </section>
        {/if}

        {#if approval.show}
          {@const a = approval.latest}
          <!-- Approval to close. Above the time panel: when a rule gates the
               ticket, this is what stands between the agent and Close. -->
          <section class="v2-card approval-panel">
            <div class="approval-head">
              <ShieldCheck size={15} />
              <div class="v2-label">{m.support_tickets_approval()}</div>
              {#if a}
                <Pill tone={APPROVAL_STATE_TONE[a.state] ?? 'slate'}>
                  {APPROVAL_STATE_LABEL[a.state] ?? a.state}
                </Pill>
              {/if}
            </div>

            {#if data.approvalRule}
              <p class="v2-sub approval-line">
                {#each messageParts(({ rule }) => m.support_tickets_close_under_rule( { rule } ), 'rule') as part, position (position)}
                  {#if typeof part === 'string'}{part}
                  {:else}<b>{data.approvalRule.name}</b>
                  {/if}
                {/each}
              </p>
            {/if}

            {#if approval.failed}
              <p class="v2-sub approval-line">
                {m.support_tickets_the_approval_requests_could_not_be_loaded()}
              </p>
            {:else if a}
              <p class="v2-sub approval-line">
                {a.requested_by
                  ? m.support_tickets_approval_requested_by({
                      name: a.requested_by,
                      age: shortAge(a.created_at)
                    })
                  : m.support_tickets_approval_requested_by_unknown({
                      age: shortAge(a.created_at)
                    })}
              </p>
              {#if a.state !== 'pending' && a.decided_at}
                <p class="v2-sub approval-line">
                  {approvalDecision(a.state, a.approver, shortAge(a.decided_at))}
                </p>
              {/if}
              {#if a.rule.name && a.rule.id !== data.approvalRule?.id}
                <p class="v2-sub approval-line">
                  {m.support_tickets_approval_rule({ name: a.rule.name })}
                </p>
              {/if}
              {#if a.note}<p class="approval-note">{a.note}</p>{/if}
              {#if a.state === 'rejected' && a.reason}
                <p class="approval-reason">
                  {m.support_tickets_approval_rejection_reason({ reason: a.reason })}
                </p>
              {/if}
              {#if a.is_own_request && a.state === 'pending'}
                <p class="v2-sub approval-line">
                  {m.support_tickets_you_asked_for_this_so_another_approver()}
                </p>
              {/if}
            {:else}
              <p class="v2-sub approval-line">{m.support_tickets_no_approval_requested_yet()}</p>
            {/if}

            {#if approval.canDecide || approval.canWithdraw || approval.canRequest}
              <div class="approval-actions">
                {#if approval.canDecide}
                  <form method="POST" action="?/approveApproval" use:enhance>
                    <input type="hidden" name="approval_id" value={a.id} />
                    <button class="v2-btn v2-btn-primary">{m.support_tickets_approve()}</button>
                  </form>
                  <details class="approval-more">
                    <summary class="v2-btn">{m.support_tickets_reject()}</summary>
                    <form method="POST" action="?/rejectApproval" use:enhance class="approval-form">
                      <input type="hidden" name="approval_id" value={a.id} />
                      <div class="v2-field">
                        <label for="ap-reason">{m.support_tickets_reason()}</label>
                        <textarea id="ap-reason" name="reason" class="v2-input" rows="2" required
                        ></textarea>
                      </div>
                      <button class="v2-btn">{m.support_tickets_reject_request()}</button>
                    </form>
                  </details>
                {/if}
                {#if approval.canWithdraw}
                  <form method="POST" action="?/withdrawApproval" use:enhance>
                    <input type="hidden" name="approval_id" value={a.id} />
                    <button class="v2-btn">{m.support_tickets_withdraw_request()}</button>
                  </form>
                {/if}
                {#if approval.canRequest}
                  <details class="approval-more">
                    <summary class="v2-btn"
                      >{a
                        ? m.support_tickets_request_again()
                        : m.support_tickets_request_approval()}</summary
                    >
                    <form
                      method="POST"
                      action="?/requestApproval"
                      use:enhance
                      class="approval-form"
                    >
                      <div class="v2-field">
                        <label for="ap-note"
                          >{m.support_tickets_note_for_the_approver_optional()}</label
                        >
                        <textarea id="ap-note" name="note" class="v2-input" rows="2"></textarea>
                      </div>
                      <button class="v2-btn v2-btn-primary"
                        >{m.support_tickets_send_request()}</button
                      >
                    </form>
                  </details>
                {/if}
              </div>
            {/if}

            {#if form?.approvalError}
              <p class="v2-error approval-line">{form.approvalError}</p>
            {/if}
          </section>
        {/if}

        <!--
          Time on this ticket.

          Above the conversation rather than under it. The timer is what an
          agent reaches for on arriving, and a forty-message thread would
          otherwise sit between them and the button. Every control is a form
          post, so the panel works by keyboard and, apart from the delete
          confirm, without JavaScript at all; `enhance` only saves the reload.
        -->
        {#if timesheetOn}
          <section class="v2-card time-panel">
            <div class="time-head">
              <div class="time-title">
                <div class="v2-label">{m.support_tickets_time()}</div>
                <div class="v2-sub time-total">
                  {#if timeSummary?.total_minutes}
                    {#each messageParts(({ duration }) => m.support_tickets_time_logged( { duration } ), 'duration') as part, position (position)}
                      {#if typeof part === 'string'}{part}
                      {:else}<b class="v2-num">{hm(timeSummary.total_minutes)}</b>
                      {/if}
                    {/each}
                    {#if timeSummary.billable_minutes}
                      {m.support_tickets_time_billable_duration({
                        duration: hm(timeSummary.billable_minutes)
                      })}
                    {/if}
                  {:else}
                    {m.support_tickets_nothing_logged_yet()}
                  {/if}
                </div>
              </div>

              <!-- The person's own timer, and only theirs. An admin sees the
                 team's rows here, and stopping someone else's clock from a
                 button labelled "Stop" with no name on it is not something to
                 do by accident; that one is on its row. -->
              {#if myTimer}
                <form
                  method="POST"
                  action="?/stopTimer"
                  use:enhance={timeSubmit}
                  class="time-timer"
                >
                  <input type="hidden" name="entry_id" value={myTimer.id} />
                  <button class="v2-btn v2-btn-primary" disabled={timeBusy}>
                    <Square size={12} />{m.support_tickets_stop_running_timer({
                      time: hm(runningMinutes(myTimer))
                    })}
                  </button>
                </form>
              {:else if canReply}
                <!-- Starting a timer and logging time are work on the ticket, so
                   they take the rule replying takes (`comment_permission`);
                   the API answers anyone else 403. Stopping stays above. -->
                <form
                  method="POST"
                  action="?/startTimer"
                  use:enhance={timeSubmit}
                  class="time-timer"
                >
                  <button class="v2-btn" disabled={timeBusy}
                    ><Play size={12} />{m.support_tickets_start_timer()}</button
                  >
                </form>
              {/if}

              <!-- Native disclosure, so the form opens without JavaScript. Open,
                 it takes a row of its own rather than the button's column. -->
              {#if canReply}
                <details class="time-log">
                  <summary class="v2-btn"><Plus size={12} />{m.support_tickets_log_time()}</summary>
                  <form
                    method="POST"
                    action="?/logTime"
                    use:enhance={timeSubmit}
                    class="time-log-form"
                  >
                    <div class="v2-field">
                      <label for="time-minutes">{m.activity_minutes()}</label>
                      <input
                        id="time-minutes"
                        class="v2-input"
                        name="minutes"
                        type="number"
                        inputmode="numeric"
                        min="1"
                        max="1440"
                        step="1"
                        value="30"
                        required
                      />
                    </div>
                    <div class="v2-field">
                      <label for="time-rate">{m.projects_rate_per_hour()}</label>
                      <input
                        id="time-rate"
                        class="v2-input"
                        name="hourly_rate"
                        type="number"
                        inputmode="decimal"
                        min="0"
                        step="0.01"
                        placeholder={m.common_optional()}
                      />
                    </div>
                    <div class="v2-field time-wide">
                      <label for="time-what">{m.support_tickets_what_was_done()}</label>
                      <input
                        id="time-what"
                        class="v2-input"
                        name="description"
                        placeholder={m.support_tickets_traced_the_failed_import_to_the_csv()}
                        required
                      />
                    </div>
                    <div class="time-wide time-log-foot">
                      <label class="time-check">
                        <input type="checkbox" name="billable" />
                        {m.support_tickets_billable()}
                      </label>
                      <button class="v2-btn v2-btn-primary" disabled={timeBusy}
                        >{m.support_tickets_log_time()}</button
                      >
                    </div>
                    <p class="v2-hint time-wide">
                      {m.support_tickets_counted_back_from_now_to_record_a()}
                    </p>
                  </form>
                </details>
              {/if}

              {#if billOffered && toBill.ids.length}
                <details class="time-log">
                  <summary class="v2-btn">{m.support_tickets_bill_time()}</summary>
                  <form
                    method="POST"
                    action="?/billTime"
                    use:enhance={timeSubmit}
                    class="time-log-form"
                  >
                    <input type="hidden" name="account_id" value={ticket.account?.id} />
                    <p class="time-wide time-bill-text">
                      {#each messageParts(({ count, duration }) => m.support_tickets_bill_invoice_preview( { count, duration, account: ticket.account?.name ?? '' } ), 'count', 'duration') as part, position (position)}
                        {#if typeof part === 'string'}{part}
                        {:else if part.slot === 'count'}<b class="v2-num">{toBill.ids.length}</b>
                        {:else}<b class="v2-num">{hm(toBill.minutes)}</b>
                        {/if}
                      {/each}
                    </p>
                    {#if toBill.currencies.length > 1}
                      <p class="v2-error time-wide">
                        {m.support_tickets_bill_multiple_currencies({
                          currencies: toBill.currencies.join(m.support_tickets_currency_separator())
                        })}
                      </p>
                    {:else}
                      <div class="v2-field time-wide">
                        <label for="time-group">{m.support_tickets_invoice_lines()}</label>
                        <select id="time-group" class="v2-input" name="group_by" value="entry">
                          {#each BILL_GROUPINGS.filter((g) => g.value !== 'task') as g (g.value)}
                            <option value={g.value}
                              >{BILL_GROUPING_LABEL[g.value] ?? g.label}</option
                            >
                          {/each}
                        </select>
                      </div>
                      <div class="time-wide time-log-foot">
                        <button class="v2-btn v2-btn-primary" disabled={timeBusy}>
                          {m.support_tickets_create_draft_invoice()}
                        </button>
                      </div>
                    {/if}
                  </form>
                </details>
              {/if}
            </div>

            {#if form?.timeError}
              <p class="v2-error time-error">
                <span>{form.timeError}</span>
                {#if form.runningProjectId}
                  <a href={resolve(`projects/${form.runningProjectId}`)}
                    >{m.support_tickets_open_that_project()}</a
                  >
                {:else if form.runningTicketId}
                  <a href={resolve(`tickets/${form.runningTicketId}`)}
                    >{m.support_tickets_open_that_ticket()}</a
                  >
                {/if}
              </p>
            {/if}

            {#if entries === null}
              <p class="v2-sub time-empty">
                {m.support_tickets_the_time_entries_could_not_be_loaded()}
              </p>
            {:else if entries.length === 0}
              <p class="v2-sub time-empty">
                {canReply
                  ? m.support_tickets_no_time_logged_yet_start_the_timer()
                  : m.support_tickets_no_time_logged_yet()}
              </p>
            {:else}
              <div class="v2-table-wrap">
                <table class="v2-table">
                  <thead>
                    <tr>
                      <th>{m.support_tickets_what_was_done()}</th>
                      <th>{m.support_tickets_who()}</th>
                      <th>{m.support_tickets_when()}</th>
                      <th class="v2-r">{m.support_tickets_logged()}</th>
                      <th class="v2-r">{m.support_tickets_billing()}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {#each entries as e (e.id)}
                      <tr>
                        <td data-m="title">
                          {e.description || m.support_tickets_no_description()}
                          {#if !e.ended_at}<span class="time-running"
                              >{m.support_tickets_running()}</span
                            >{/if}
                          {#if e.auto_stopped}
                            <span
                              class="v2-sub"
                              title={m.support_tickets_stopped_automatically_after_running_overnight()}
                              >{m.support_tickets_auto_stopped()}</span
                            >
                          {/if}
                        </td>
                        <td data-m="meta">
                          {e.profile?.user_details?.name ||
                            e.profile?.user_details?.email ||
                            m.common_someone()}
                        </td>
                        <td data-m="meta"
                          >{m.support_tickets_time_started_ago({ age: shortAge(e.started_at) })}</td
                        >
                        <td class="v2-num v2-r" data-m="tag">
                          {e.ended_at ? hm(e.duration_minutes) : hm(runningMinutes(e))}
                        </td>
                        <td class="v2-r time-row-actions">
                          {#if !e.ended_at}
                            <form method="POST" action="?/stopTimer" use:enhance={timeSubmit}>
                              <input type="hidden" name="entry_id" value={e.id} />
                              <button class="v2-btn v2-btn-sm" disabled={timeBusy}>
                                <Square size={11} />{m.support_tickets_stop()}
                              </button>
                            </form>
                          {:else if isBilled(e)}
                            <!-- Billed. The toggle and the delete are both gone:
                               the API refuses to delete an invoiced entry, and
                               flipping one to non-billable after it has been
                               charged for would leave the invoice standing. -->
                            {#if e.invoice}
                              <a class="v2-sub" href={resolve(`invoices/${e.invoice}`)}
                                >{m.support_tickets_invoiced()}</a
                              >
                            {:else}
                              <span class="v2-sub">{m.support_tickets_invoiced()}</span>
                            {/if}
                          {:else if confirmDelete === e.id}
                            <form method="POST" action="?/deleteTime" use:enhance={timeSubmit}>
                              <input type="hidden" name="entry_id" value={e.id} />
                              <button class="v2-btn v2-btn-sm time-danger" disabled={timeBusy}>
                                {m.common_delete()}
                              </button>
                            </form>
                            <button
                              type="button"
                              class="v2-btn v2-btn-sm"
                              onclick={() => (confirmDelete = '')}
                            >
                              {m.support_tickets_keep()}
                            </button>
                          {:else}
                            <form method="POST" action="?/setBillable" use:enhance={timeSubmit}>
                              <input type="hidden" name="entry_id" value={e.id} />
                              <!-- The value to move to, decided when the row was
                                 rendered, so two quick clicks cannot both send
                                 "make it billable". -->
                              <input
                                type="hidden"
                                name="billable"
                                value={e.billable ? 'false' : 'true'}
                              />
                              <button
                                class="v2-btn v2-btn-sm"
                                class:time-billable={e.billable}
                                disabled={timeBusy}
                                title={e.billable
                                  ? m.support_tickets_mark_as_non_billable()
                                  : m.support_tickets_mark_as_billable()}
                              >
                                {#if e.billable}
                                  {e.hourly_rate
                                    ? m.projects_per_hour({
                                        amount: money(e.hourly_rate, e.currency)
                                      })
                                    : m.support_tickets_billable()}
                                {:else}
                                  {m.support_tickets_not_billable()}
                                {/if}
                              </button>
                            </form>
                            <button
                              type="button"
                              class="v2-btn v2-btn-sm"
                              aria-label={m.support_tickets_delete_this_entry()}
                              title={m.support_tickets_delete_this_entry()}
                              onclick={() => (confirmDelete = e.id)}
                            >
                              <Trash2 size={11} />
                            </button>
                          {/if}
                        </td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {/if}
          </section>
        {/if}

        {#if knowledgeOn && (articles.length || canReply)}
          <!-- Knowledge-base articles filed against this ticket. In the main
               column rather than the rail, which is hidden below 1180px, so a
               phone sees them too. Linking and unlinking take the ticket's
               write rule (`comment_permission`), as on mobile. -->
          <section class="v2-card articles-panel" id="articles">
            <div class="articles-head">
              <BookOpen size={14} />
              <div class="v2-label">{m.support_tickets_articles()}</div>
              {#if articles.length}<span class="v2-sub v2-num">{articles.length}</span>{/if}
            </div>

            {#if articles.length}
              <ul class="articles-list">
                {#each articles as a (a.id)}
                  <li class="articles-row">
                    <a href={resolve(`solutions/${a.id}`)} class="articles-link">
                      <span class="articles-title">{a.title}</span>
                      <span class="v2-sub articles-meta">
                        {(a.is_published
                          ? m.support_tickets_article_published_updated
                          : m.support_tickets_article_unpublished_updated)({
                          date: relativeDays(a.updated_at)
                        })}
                      </span>
                    </a>
                    {#if canReply}
                      <form method="POST" action="?/unlinkArticle" use:enhance>
                        <input type="hidden" name="article_id" value={a.id} />
                        <button
                          class="v2-btn v2-btn-sm"
                          aria-label={m.support_tickets_article_unlink_title({ title: a.title })}
                          >{m.support_tickets_unlink()}</button
                        >
                      </form>
                    {/if}
                  </li>
                {/each}
              </ul>
            {:else}
              <p class="v2-sub articles-empty">
                {m.support_tickets_no_article_is_linked_to_this_ticket()}
              </p>
            {/if}

            {#if canReply}
              <form method="GET" action="#articles" class="articles-search">
                <input
                  name="aq"
                  class="v2-input"
                  placeholder={m.support_tickets_find_an_article_to_link()}
                  value={data.articlePicker.q}
                  aria-label={m.support_tickets_find_an_article_to_link()}
                />
                <button class="v2-btn">{m.common_search()}</button>
              </form>
              {#if data.articlePicker.candidates === null}
                <p class="v2-sub articles-empty">
                  {m.support_tickets_the_articles_could_not_be_loaded()}
                </p>
              {:else if data.articlePicker.candidates.length}
                <div class="v2-sub articles-sub">
                  {data.articlePicker.q
                    ? m.support_tickets_matching_published_articles()
                    : m.support_tickets_suggested_for_this_ticket()}
                </div>
                <ul class="articles-list">
                  {#each data.articlePicker.q ? data.articlePicker.candidates : data.articlePicker.candidates.slice(0, 3) as c (c.id)}
                    <li class="articles-row">
                      <a href={resolve(`solutions/${c.id}`)} class="articles-link">
                        <span class="articles-title">{c.title}</span>
                        {#if c.snippet}<span class="v2-sub articles-meta">{c.snippet}</span>{/if}
                      </a>
                      <form method="POST" action="?/linkArticle" use:enhance>
                        <input type="hidden" name="article_id" value={c.id} />
                        <button
                          class="v2-btn v2-btn-sm"
                          aria-label={m.support_tickets_article_link_title({ title: c.title })}
                          >{m.support_tickets_link()}</button
                        >
                      </form>
                    </li>
                  {/each}
                </ul>
              {:else if data.articlePicker.q}
                <p class="v2-sub articles-empty">
                  {m.support_tickets_no_published_article_matches_that()}
                </p>
              {/if}
            {/if}

            {#if form?.articleError}
              <p class="v2-error articles-empty">{form.articleError}</p>
            {/if}
          </section>
        {/if}

        <RelatedRecords {related} error={form?.related?.error} />

        {#if conversation.length === 0}
          <p class="v2-sub" style="margin:0 0 18px;font-size:12.5px">
            {m.support_tickets_nothing_has_been_said_on_this_ticket()}
          </p>
        {/if}

        {#each conversation as message (message.id)}
          {#if message.direction === 'note'}
            <!-- An internal note is not part of the conversation with the
                 customer, so it does not sit on either side of it. -->
            <div
              class="v2-card"
              style="padding:11px 13px;margin-bottom:14px;border-style:dashed;background:transparent"
            >
              <div
                class="v2-sub"
                style="font-size:11.5px;margin-bottom:5px;display:flex;align-items:center;gap:5px"
              >
                <Lock size={11} />
                <b style="color:var(--v2-ink);font-weight:600">{message.author}</b>
                {m.support_tickets_thread_internal_note({ age: shortAge(message.at) })}
              </div>
              <div style="font-size:13.5px;line-height:1.55;white-space:pre-wrap">
                <MentionBody body={message.body} people={data.mentionPeople} />
              </div>
            </div>
          {:else}
            <div
              style="display:flex;gap:12px;margin-bottom:14px;{message.direction === 'out'
                ? 'flex-direction:row-reverse'
                : ''}"
            >
              <Avatar name={message.author} size={30} />
              <div
                class="v2-card"
                style="padding:12px 14px;max-width:72%;{message.direction === 'out'
                  ? 'background:var(--v2-line-soft)'
                  : ''}"
              >
                <div class="v2-sub" style="font-size:11.5px;margin-bottom:5px">
                  <b style="color:var(--v2-ink);font-weight:600">{message.author}</b>
                  {message.kind === 'email'
                    ? m.support_tickets_thread_email_age({ age: shortAge(message.at) })
                    : m.support_tickets_thread_age({ age: shortAge(message.at) })}
                </div>
                {#if message.subject}
                  <div style="font-size:12.5px;font-weight:600;margin-bottom:4px">
                    {message.subject}
                  </div>
                {/if}
                <!-- The backend reads mentions in comments and notes, never in emails. -->
                <div style="font-size:13.5px;line-height:1.55;white-space:pre-wrap">
                  {#if message.kind === 'email'}{message.body}{:else}<MentionBody
                      body={message.body}
                      people={data.mentionPeople}
                    />{/if}
                </div>
              </div>
            </div>
          {/if}
        {/each}

        {#if canReply}
          {#if data.macros?.length}
            <!-- Its own form, outside the reply: picking a saved reply must not
                 post the reply, its attachment or its status. -->
            <form method="POST" action="?/renderMacro" use:enhance={insertMacro} class="macro-pick">
              <label for="macro-id" class="v2-sub macro-label"
                ><MessageSquareQuote size={13} />{m.support_tickets_saved_reply()}</label
              >
              <select
                id="macro-id"
                name="macro_id"
                class="v2-input macro-select"
                required
                bind:value={pickedId}
              >
                <option value="">{m.support_tickets_choose_one()}</option>
                {#each data.macros as m (m.id)}
                  <option value={m.id}>{m.title}</option>
                {/each}
              </select>
              {#if picked && !picked.has_body}
                <!-- Nothing to insert, so nothing to wait for: its actions
                     are the whole macro, and they apply now. -->
                <button class="v2-btn" formaction="?/applyMacro" disabled={macroBusy}
                  >{m.common_apply()}</button
                >
              {:else}
                <button class="v2-btn" disabled={macroBusy}>{m.support_tickets_insert()}</button>
              {/if}
            </form>
            {#if picked && !picked.has_body && picked.chips.length}
              <p class="v2-sub macro-note">
                {m.support_tickets_macro_applies_now({
                  actions: picked.chips.map((c) => c.label).join(' · ')
                })}
              </p>
            {/if}
            {#if macroError || form?.macroError}
              <p class="v2-error macro-error">{macroError || form?.macroError}</p>
            {/if}
            {#if form?.macroApplied}
              <p class="v2-sub macro-note">{form.macroApplied}</p>
            {/if}
          {/if}
          <form method="POST" action="?/reply" enctype="multipart/form-data" use:enhance={send}>
            <div
              class="v2-card"
              style="padding:13px 14px;margin-top:{data.macros?.length ? 10 : 18}px"
            >
              {#if composerMacro}
                <input type="hidden" name="macro_id" value={composerMacro.id} />
              {/if}
              {#if keptChips.length}
                <!-- The macro's actions, applied right after this reply posts.
                     Each can be taken off; what is left is what applies. -->
                <div class="macro-chips">
                  <span class="v2-sub macro-chips-label">{m.support_tickets_also_on_send()}</span>
                  {#each keptChips as chip (chip.key)}
                    <span class="v2-chip">
                      {chip.label}
                      <input type="hidden" name="macro_action" value={chip.key} />
                      <button
                        type="button"
                        aria-label={m.support_tickets_macro_drop_action_label({
                          label: chip.label
                        })}
                        title={m.support_tickets_macro_drop_action_title()}
                        onclick={() => (kept = kept.filter((k) => k !== chip.key))}
                      >
                        <X size={12} />
                      </button>
                    </span>
                  {/each}
                </div>
              {/if}
              <MentionTextarea
                bind:ref={replyBox}
                bind:value={body}
                people={data.mentionPeople}
                name="body"
                rows={3}
                placeholder={internal
                  ? m.support_tickets_note_for_the_team()
                  : m.support_tickets_write_reply()}
                style="width:100%;border:none;background:transparent;resize:vertical;font:inherit;font-size:13.5px;line-height:1.55;color:var(--v2-ink);outline:none"
              />
              <div
                style="display:flex;gap:9px;align-items:center;border-top:1px solid var(--v2-line);padding-top:12px;flex-wrap:wrap"
              >
                <label
                  class="v2-sub"
                  style="display:flex;align-items:center;gap:5px;font-size:12px;cursor:pointer"
                >
                  <input type="checkbox" name="internal" bind:checked={internal} />
                  {m.support_tickets_internal_note()}
                </label>
                <!-- The whole chip is the click target: a label wrapping a hidden
                     input. A file may ride with the reply or go on its own. -->
                <label class="attach" class:has-file={fileName}>
                  <Paperclip size={13} />
                  <span class="attach-label">{fileName || m.support_tickets_attach()}</span>
                  <input
                    bind:this={fileInput}
                    type="file"
                    name="attachment"
                    onchange={pickFile}
                    hidden
                  />
                </label>
                {#if fileName}
                  <button
                    type="button"
                    class="clear-file"
                    onclick={clearFile}
                    title={m.common_remove_file()}
                  >
                    <X size={12} />
                  </button>
                {/if}
                {#if kept.includes('status')}
                  <!-- The macro's status chip sets it; two status controls
                       on one send would contradict each other. -->
                  <span class="v2-sub" style="margin-left:auto;font-size:11.5px"
                    >{m.support_tickets_status_set_by_the_macro()}</span
                  >
                {:else}
                  <span class="v2-sub" style="margin-left:auto;font-size:11.5px"
                    >{m.support_tickets_status_on_send()}</span
                  >
                  <!-- Answering and moving the ticket is one decision, so it is
                       one submit. Empty means "leave the status alone". -->
                  <select name="status" class="v2-input" style="width:auto;font-size:12px">
                    <option value="">{m.support_tickets_unchanged()}</option>
                    <option value="Assigned">{m.enum_case_status_assigned()}</option>
                    <option value="Pending">{m.enum_case_status_pending()}</option>
                  </select>
                {/if}
                <button class="v2-btn v2-btn-primary" disabled={sending || !canSend}>
                  {sending
                    ? m.auth_sending()
                    : body.trim()
                      ? internal
                        ? m.support_tickets_add_note()
                        : m.support_tickets_send_reply()
                      : fileName
                        ? m.comments_attach_file()
                        : internal
                          ? m.support_tickets_add_note()
                          : m.support_tickets_send_reply()}
                </button>
              </div>
            </div>
            {#if form?.macroNote}
              <p class="v2-sub macro-note">{form.macroNote}</p>
            {/if}
            {#if internal}
              <p class="v2-sub" style="margin:8px 2px 0;font-size:11.5px">
                {m.support_tickets_a_note_stays_inside_the_team_and()}
              </p>
            {:else}
              <p class="v2-sub" style="margin:8px 2px 0;font-size:11.5px">
                {m.support_tickets_a_reply_is_emailed_to_the_contacts()}
              </p>
            {/if}
          </form>
        {:else}
          <p class="v2-sub" style="margin-top:18px;font-size:12.5px">
            {m.support_tickets_you_can_read_this_ticket_but_not()}
          </p>
        {/if}
      </div>
    </div>
  </div>

  <aside class="v2-rail">
    <div class="v2-label v2-rail-head">{m.support_tickets_ticket()}</div>
    <dl class="v2-kv">
      <dt>{m.common_priority()}</dt>
      <dd>
        <Pill tone={PRIORITY_TONE[ticket.priority]}
          >{CASE_PRIORITY_LABEL[ticket.priority] ?? ticket.priority}</Pill
        >
      </dd>
      <dt>{m.common_status()}</dt>
      <dd>
        <Pill tone={CASE_STATUS_TONE[ticket.status]}
          >{CASE_STATUS_LABEL[ticket.status] ?? ticket.status}</Pill
        >
      </dd>
      <dt>{m.support_tickets_type()}</dt>
      <dd>
        {ticket.case_type
          ? (CASE_TYPE_LABEL[ticket.case_type] ?? ticket.case_type)
          : m.common_not_set()}
      </dd>
      <dt>{m.support_tickets_assignee()}</dt>
      <dd>
        {ticket.assignee ?? m.support_tickets_unassigned()}
        {#if ticket.assignee_count > 1}
          <span class="v2-sub">+{ticket.assignee_count - 1}</span>
        {/if}
      </dd>
      <dt>{m.support_tickets_opened()}</dt>
      <dd>{longDate(ticket.opened_at)}</dd>
      <dt>{m.support_tickets_first_reply()}</dt>
      <dd>
        {#if ticket.first_response_at}
          {relativeTime(ticket.first_response_at)}
        {:else if ticket.first_response_deadline}
          <span style={slaColor(ticket.first_response_breached, ticket.first_response_at_risk)}>
            {m.support_tickets_first_reply_due({
              time: relativeTime(ticket.first_response_deadline)
            })}
          </span>
        {:else}
          {m.support_tickets_no_target()}
        {/if}
      </dd>
      {#if ticket.resolved_at}
        <dt>{m.support_tickets_resolved()}</dt>
        <dd>{longDate(ticket.resolved_at)}</dd>
      {:else if ticket.resolution_deadline}
        <dt>{m.support_tickets_resolve_by()}</dt>
        <dd>
          <span style={slaColor(ticket.resolution_breached, ticket.resolution_at_risk)}>
            {relativeTime(ticket.resolution_deadline)}
          </span>
        </dd>
      {/if}
      {#if ticket.paused_at}
        <dt>{m.support_tickets_sla()}</dt>
        <dd>{m.support_tickets_paused_while_pending()}</dd>
      {/if}
    </dl>

    {#if ticket.account}
      <div class="v2-label v2-rail-head">{m.common_account()}</div>
      <a
        class="v2-rail-row"
        href={resolve(`accounts/${ticket.account.id}`)}
        style="color:inherit;text-decoration:none"
      >
        <Avatar name={ticket.account.name} size={29} />
        <div>
          <div style="font-size:12.5px;font-weight:550">{ticket.account.name}</div>
          <div class="v2-sub" style="font-size:11px">
            {#if contacts.length === 1}
              {m.support_tickets_reported_by({ name: contacts[0].name })}
            {:else if contacts.length > 1}
              {m.support_tickets_contact_count({ count: contacts.length })}
            {:else}
              {m.support_tickets_nobody_named_on_this_ticket()}
            {/if}
          </div>
        </div>
      </a>
    {/if}

    {#if contacts.length}
      <div class="v2-label v2-rail-head">{m.support_tickets_people()}</div>
      {#each contacts as c (c.id)}
        <a
          class="v2-rail-row"
          href={resolve(`contacts/${c.id}`)}
          style="color:inherit;text-decoration:none"
        >
          <Avatar name={c.name} size={26} />
          <div style="font-size:12.5px;font-weight:550">{c.name}</div>
        </a>
      {/each}
    {/if}

    {#if attachments.length}
      <div class="v2-label v2-rail-head">{m.support_tickets_attachments()}</div>
      {#each attachments as f (f.id)}
        {#if f.url}
          <!-- A download now, not dead text: the path was always in the payload
               and the rail simply never linked it. -->
          <a
            class="v2-rail-row att"
            href={f.url}
            target="_blank"
            rel="external noreferrer noopener"
            style="color:inherit;text-decoration:none"
          >
            <Paperclip size={13} />
            <div style="font-size:12.5px;font-weight:550;overflow-wrap:anywhere">{f.name}</div>
          </a>
        {:else}
          <div class="v2-rail-row">
            <Paperclip size={13} />
            <div style="font-size:12.5px;font-weight:550;overflow-wrap:anywhere">{f.name}</div>
          </div>
        {/if}
      {/each}
    {/if}

    {#if alsoOpen.length}
      <div class="v2-label v2-rail-head">{m.support_tickets_also_open_here()}</div>
      {#each alsoOpen as t (t.id)}
        <a
          class="v2-rail-row"
          href={resolve(`tickets/${t.id}`)}
          style="color:inherit;text-decoration:none"
        >
          <div>
            <div style="font-size:12.5px;font-weight:550;line-height:1.35">{t.name}</div>
            <div class="v2-sub" style="font-size:11px">
              {m.support_tickets_related_priority_age({
                priority: CASE_PRIORITY_LABEL[t.priority] ?? t.priority,
                age: shortAge(t.opened_at)
              })}
            </div>
          </div>
        </a>
      {/each}
    {/if}

    {#if activity.length}
      <div class="v2-label v2-rail-head">{m.support_tickets_history()}</div>
      {#each activity.slice(0, 8) as a (a.id)}
        <div class="v2-rail-row">
          <div>
            <div style="font-size:12.5px;font-weight:550;line-height:1.35">{a.label}</div>
            <div class="v2-sub" style="font-size:11px">
              {m.support_tickets_history_actor_age({
                actor: a.by ?? m.support_tickets_history_system(),
                age: shortAge(a.at)
              })}
            </div>
          </div>
        </div>
      {/each}
    {/if}
  </aside>
</div>

<style>
  /* The confirm step for closing a parent. Everything in it stacks, so it
     holds at 390px without a media query of its own. */
  .v2-close-panel {
    padding: 15px 16px;
    margin-bottom: 18px;
  }
  .v2-close-list {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
    max-height: 180px;
    overflow-y: auto;
  }
  .v2-close-list li {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
  }
  /* The name truncates and the status pill never does: which tickets these are
     matters less than the fact that they are open. */
  .v2-close-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .v2-close-check {
    display: flex;
    gap: 9px;
    align-items: flex-start;
    margin-top: 13px;
    font-size: 12.5px;
    cursor: pointer;
  }
  .v2-close-check input {
    margin-top: 2px;
    flex: none;
  }

  /* Merge picker, confirm steps and the "Merged from" list. Everything
     stacks, so it holds at 390px; the 768px rule only lifts tap targets. */
  .merge-panel {
    padding: 13px 15px;
    margin-bottom: 18px;
  }
  .merge-search {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 10px;
  }
  .merge-search .v2-input {
    flex: 1 1 12rem;
    min-width: 0;
  }
  .merge-list {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .merge-option {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 2px;
    width: 100%;
    text-align: left;
    padding: 8px 10px;
    font: inherit;
    color: inherit;
    background: transparent;
    border: 1px solid var(--v2-line);
    border-radius: var(--v2-radius);
    cursor: pointer;
  }
  .merge-option:hover,
  .merge-option.picked {
    border-color: var(--v2-slate);
    background: var(--v2-hover);
  }
  .merge-option-name {
    font-size: 12.5px;
    font-weight: 550;
    color: inherit;
    overflow-wrap: anywhere;
  }
  .merged-row {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
  }
  .merge-confirm {
    flex: 1 0 100%;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--v2-line);
  }
  .merge-actions {
    display: flex;
    gap: 8px;
    margin-top: 12px;
  }

  /* Parent and child tickets. Rows indent by depth, which `/tree/` caps at
     three levels, so the deepest row starts 42px in and still fits 390px. */
  .tree-panel {
    padding: 13px 15px;
    margin-bottom: 18px;
  }
  .tree-head {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    flex-wrap: wrap;
  }
  .tree-parent {
    display: flex;
    gap: 8px;
    align-items: center;
    flex-wrap: wrap;
    margin-top: 10px;
  }
  .tree-list {
    list-style: none;
    margin: 12px 0 0;
    padding: 10px 0 0;
    border-top: 1px solid var(--v2-line);
    display: flex;
    flex-direction: column;
    gap: 4px;
  }
  .tree-row {
    display: flex;
    gap: 8px;
    align-items: center;
    justify-content: space-between;
    padding-left: calc(var(--depth, 0) * 14px);
  }
  .tree-name {
    min-width: 0;
    font-size: 12.5px;
    font-weight: 550;
    color: inherit;
    overflow-wrap: anywhere;
  }
  .tree-focus .tree-name {
    font-weight: 700;
  }
  .tree-restricted {
    font-style: italic;
    font-weight: 450;
    color: var(--v2-slate);
  }
  .tree-picker {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--v2-line);
  }

  /* Identity mark for a ticket that has no account to show a face for. */
  .ticket-glyph {
    display: grid;
    place-items: center;
    width: 42px;
    height: 42px;
    border-radius: 50%;
    background: var(--v2-line-soft);
    border: 1px solid var(--v2-line);
    color: var(--v2-slate);
  }

  /* The composer's attach control, sized to sit in the action row beside the
     Internal-note toggle. */
  .attach {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    padding: 5px 9px;
    font-size: 12px;
    color: var(--v2-slate);
    border: 1px solid var(--v2-line);
    border-radius: 7px;
    cursor: pointer;
  }
  .attach:hover,
  .attach.has-file {
    color: var(--v2-ink);
    border-color: var(--v2-slate);
  }
  .attach .attach-label {
    max-width: 140px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .clear-file {
    display: grid;
    place-items: center;
    padding: 4px;
    border: none;
    background: transparent;
    color: var(--v2-slate);
    cursor: pointer;
    border-radius: 6px;
  }
  .clear-file:hover {
    color: var(--v2-rust);
    background: var(--v2-hover);
  }

  /* The whole attachment row lifts slightly on hover to read as a download. */
  .att:hover {
    background: var(--v2-hover);
  }

  /* ── time panel ─────────────────────────────────────────────────────── */
  .time-panel {
    margin-bottom: 18px;
    padding: 13px 15px;
  }

  .articles-panel {
    margin-bottom: 18px;
    padding: 13px 15px;
  }
  .articles-head {
    display: flex;
    align-items: center;
    gap: 7px;
  }
  .articles-list {
    list-style: none;
    margin: 10px 0 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .articles-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .articles-link {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    color: inherit;
    text-decoration: none;
    padding: 4px 0;
  }
  .articles-title {
    font-size: 13px;
    font-weight: 550;
    overflow-wrap: anywhere;
  }
  .articles-meta {
    font-size: 11.5px;
    overflow-wrap: anywhere;
  }
  .articles-empty,
  .articles-sub {
    font-size: 12.5px;
    margin: 10px 0 0;
  }
  .articles-search {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 12px;
  }
  .articles-search .v2-input {
    flex: 1 1 12rem;
    min-width: 0;
  }
  .macro-pick {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    margin-top: 18px;
  }
  .macro-label {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
  }
  .macro-select {
    flex: 1 1 12rem;
    min-width: 0;
    width: auto;
  }
  .macro-error {
    margin: 8px 2px 0;
    font-size: 12px;
  }
  .macro-note {
    margin: 8px 2px 0;
    font-size: 11.5px;
  }
  .macro-chips {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 10px;
  }
  .macro-chips-label {
    font-size: 11.5px;
  }
  /* A long assignee list must wrap inside the chip, not push the composer
     wider than a phone. */
  .macro-chips .v2-chip {
    max-width: 100%;
    overflow-wrap: anywhere;
  }
  @media (max-width: 768px) {
    .articles-panel .v2-btn,
    .macro-pick .v2-btn,
    .macro-select,
    .articles-search .v2-input {
      min-height: 44px;
    }
    .articles-link {
      min-height: 44px;
      justify-content: center;
    }
  }

  .approval-panel {
    margin-bottom: 18px;
    padding: 13px 15px;
  }
  .approval-head {
    display: flex;
    align-items: center;
    gap: 7px;
    flex-wrap: wrap;
  }
  .approval-line {
    font-size: 12.5px;
    margin: 8px 0 0;
    overflow-wrap: anywhere;
  }
  .approval-note,
  .approval-reason {
    font-size: 13px;
    margin: 8px 0 0;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .approval-reason {
    color: var(--v2-rust);
  }
  .approval-actions {
    display: flex;
    gap: 8px;
    flex-wrap: wrap;
    align-items: flex-start;
    margin-top: 12px;
  }
  /* The summary is the button, as on "Log time". Open, the disclosure takes
     the whole row so its form is not squeezed beside the other buttons. */
  .approval-more > summary {
    list-style: none;
    cursor: pointer;
  }
  .approval-more > summary::-webkit-details-marker {
    display: none;
  }
  .approval-more[open] {
    flex: 1 0 100%;
  }
  .approval-form {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 10px;
    margin-top: 12px;
    padding-top: 12px;
    border-top: 1px solid var(--v2-line);
  }
  .approval-form .v2-field {
    width: 100%;
    margin-bottom: 0;
  }
  @media (max-width: 768px) {
    .approval-panel .v2-btn {
      min-height: 44px;
    }
  }
  .time-head {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    flex-wrap: wrap;
  }
  /* Pushes the two controls to the right without either of them owning a
     margin, so they stay put when the disclosure below drops to its own row. */
  .time-title {
    margin-right: auto;
  }
  .time-total {
    font-size: 12.5px;
    margin-top: 3px;
  }
  /* The summary is the button; the default triangle would sit inside it. */
  .time-log > summary {
    list-style: none;
    cursor: pointer;
  }
  .time-log > summary::-webkit-details-marker {
    display: none;
  }
  .time-log[open] > summary {
    border-color: var(--v2-slate);
  }
  /* Open, the disclosure claims the whole row: a two-column form inside a
     button-width column would be two columns of nothing. Closed, it is just
     the button and sits beside Start. */
  .time-log[open] {
    flex: 1 0 100%;
  }
  .time-log-form {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
    margin-top: 12px;
    padding-top: 13px;
    border-top: 1px solid var(--v2-line);
  }
  .time-wide {
    grid-column: 1 / -1;
  }
  .time-log-form .v2-field {
    margin-bottom: 0;
  }
  .time-log-foot {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-wrap: wrap;
  }
  .time-check {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 12.5px;
    cursor: pointer;
  }
  .time-log-form .v2-hint {
    margin: 0;
  }
  .time-bill-text {
    margin: 0;
    font-size: 12.5px;
  }
  .time-error {
    margin: 12px 0 0;
    gap: 8px;
    flex-wrap: wrap;
  }
  .time-empty {
    font-size: 12.5px;
    margin: 12px 0 2px;
  }
  .time-panel .v2-table-wrap {
    margin: 12px -15px -13px;
    border: 0;
  }
  .time-running {
    color: var(--v2-ember);
    font-size: 11.5px;
    font-weight: 600;
    margin-left: 6px;
  }
  .time-row-actions {
    display: flex;
    gap: 6px;
    justify-content: flex-end;
    align-items: center;
  }
  .time-billable {
    color: var(--v2-moss);
    border-color: color-mix(in srgb, var(--v2-moss) 40%, transparent);
  }
  .time-danger {
    color: var(--v2-rust);
    border-color: color-mix(in srgb, var(--v2-rust) 40%, transparent);
  }

  @media (max-width: 768px) {
    .merge-panel .v2-btn,
    .merge-search .v2-input,
    .merge-option,
    .tree-panel .v2-btn,
    .tree-row {
      min-height: 44px;
    }
    /* One field per line, and both controls full width: two half-width
       buttons at the top of a 390px card are two small targets. */
    .time-log-form {
      grid-template-columns: 1fr;
    }
    .time-title,
    .time-timer,
    .time-log {
      flex: 1 0 100%;
    }
    .time-timer .v2-btn,
    .time-log > summary {
      width: 100%;
      justify-content: center;
      min-height: 44px;
    }
    /* A row's controls are the smallest things on the panel and the ones
       pressed with a thumb, so they get 44px in both directions, the delete
       button included: it holds an icon and nothing else, and 12px of padding
       around a 11px trash can is a 40px target. */
    .time-row-actions {
      justify-content: flex-start;
      margin-top: 8px;
    }
    .time-row-actions .v2-btn {
      min-height: 44px;
      min-width: 44px;
      padding-inline: 12px;
    }
    .time-log-form .v2-btn,
    .time-check {
      min-height: 44px;
    }
  }
</style>
