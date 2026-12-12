<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { CATEGORY_LABEL, PRIORITY_LABEL, STATUS_LABEL } from '../labels.js';
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import { asInternalPath } from '#lib/utils/paths.js';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import { shortDate } from '#lib/v2/format.js';
  import { Paperclip, Send } from '@lucide/svelte';
  import type { Tone } from '#lib/v2/enums.js';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();
  let submitting = $state(false);
  let ticket = $derived(data.ticket);

  const STATUS_TONE: Record<string, Tone> = {
    open: 'rust',
    in_progress: 'clay',
    waiting_on_customer: 'slate',
    resolved: 'moss',
    closed: 'slate'
  };
</script>

<PageHeader title={ticket.subject} center width="840px">
  {#snippet sub()}
    {ticket.reference} · {CATEGORY_LABEL[ticket.category] ?? ticket.categoryLabel}
    {m.support_help_opened({ date: shortDate(ticket.createdAt) })}
  {/snippet}
  {#snippet actions()}
    <Pill tone={STATUS_TONE[ticket.status]}
      >{STATUS_LABEL[ticket.status] ?? ticket.statusLabel}</Pill
    >
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div
    class="v2-pad"
    style="padding-top:18px;padding-bottom:32px;max-width:840px;margin-inline:auto"
  >
    <a class="back" href={resolve('help')}>{m.support_help_back_to_help()}</a>

    <div class="summary v2-card">
      <span><b>{m.common_status()}</b>{STATUS_LABEL[ticket.status] ?? ticket.statusLabel}</span>
      <span
        ><b>{m.common_priority()}</b>{PRIORITY_LABEL[ticket.priority] ?? ticket.priorityLabel}</span
      >
      <span
        ><b>{m.enum_case_status_assigned()}</b>{ticket.assigned
          ? m.support_help_agent_assigned()
          : m.support_help_waiting_for_assignment()}</span
      >
    </div>

    <div class="v2-label" style="margin:22px 0 10px">{m.support_help_conversation()}</div>
    <div class="conversation">
      {#each ticket.messages as message (message.id)}
        <article class:staff={message.authorType === 'staff'} class="message v2-card">
          <div class="meta">
            <b>{message.author}</b>
            <span>{shortDate(message.createdAt)}</span>
          </div>
          {#if message.body}<div class="body">{message.body}</div>{/if}
          {#if message.attachmentUrl}
            <a class="attachment" href={resolve(asInternalPath(message.attachmentUrl))}>
              <Paperclip size={14} />{message.attachmentName}
            </a>
          {/if}
        </article>
      {/each}
    </div>

    {#if form?.error}<p class="v2-card error">{form.error}</p>{/if}
    {#if form?.sent}<p class="v2-card sent">{m.support_help_your_reply_was_sent()}</p>{/if}

    {#if ticket.status === 'closed'}
      <div class="v2-card closed">
        {m.support_help_this_ticket_is_closed_open_a_new()}
        <a class="v2-btn" href={resolve('help/new')}>{m.nav_new_ticket()}</a>
      </div>
    {:else}
      <form
        method="POST"
        action="?/reply"
        enctype="multipart/form-data"
        class="v2-card composer"
        use:enhance={() => {
          submitting = true;
          return async ({ update }) => {
            await update({ reset: true });
            submitting = false;
          };
        }}
      >
        <div class="v2-field">
          <label for="reply">{m.support_help_reply()}</label>
          <textarea
            id="reply"
            class="v2-input"
            name="body"
            rows="5"
            maxlength="10000"
            placeholder={m.support_help_add_any_details_that_will_help_us()}
            >{form?.body ?? ''}</textarea
          >
        </div>
        <div class="compose-actions">
          <input
            class="v2-input"
            type="file"
            name="attachment"
            aria-label={m.support_help_attach_a_file()}
          />
          <button class="v2-btn v2-btn-primary" type="submit" disabled={submitting}
            ><Send />{submitting ? m.auth_sending() : m.support_help_send_reply()}</button
          >
        </div>
      </form>
    {/if}
  </div>
</div>

<style>
  .back {
    color: var(--v2-slate);
    font-size: 12px;
  }
  .summary {
    margin-top: 14px;
    padding: 13px 15px;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
    font-size: 12px;
  }
  .summary span,
  .summary b {
    display: block;
  }
  .summary b {
    margin-bottom: 3px;
    color: var(--v2-slate);
    font-size: 10.5px;
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .conversation {
    display: grid;
    gap: 10px;
  }
  .message {
    padding: 13px 15px;
    margin-right: 42px;
  }
  .message.staff {
    margin-right: 0;
    margin-left: 42px;
    border-color: color-mix(in srgb, var(--v2-moss) 38%, var(--v2-line));
  }
  .meta {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 7px;
    font-size: 11.5px;
    color: var(--v2-slate);
  }
  .body {
    white-space: pre-wrap;
    font-size: 13.5px;
    line-height: 1.55;
  }
  .attachment {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    margin-top: 10px;
    font-size: 12px;
    color: inherit;
  }
  .composer,
  .closed,
  .error,
  .sent {
    margin-top: 18px;
    padding: 15px;
  }
  .compose-actions {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-top: 12px;
  }
  .compose-actions input {
    max-width: 430px;
  }
  .closed {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: 13px;
  }
  .error {
    color: var(--v2-rust);
  }
  .sent {
    color: var(--v2-moss);
  }
  @media (max-width: 768px) {
    .summary {
      grid-template-columns: 1fr;
    }
    .message,
    .message.staff {
      margin-inline: 0;
    }
    .compose-actions,
    .closed {
      align-items: stretch;
      flex-direction: column;
    }
    .compose-actions input {
      max-width: none;
    }
  }
</style>
