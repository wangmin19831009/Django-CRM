<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { CASE_STATUS_LABEL } from '#lib/v2/enums.js';
  /**
   * Built for a 390px phone first. The list is a stack of cards rather than a
   * table, because a customer has a handful of requests and a table of six
   * columns is a desktop answer to a phone question.
   */
  import { enhance } from '$app/forms';
  import { resolve } from '$app/paths';
  import PortalShell from '#lib/v2/components/PortalShell.svelte';
  import type { PageProps } from './$types';

  let { data, form }: PageProps = $props();

  let composing = $state(false);

  /**
   * Deflection: show the answer before the request is sent.
   *
   * Debounced so a normal typing speed produces one request per pause rather
   * than one per keystroke, and sequenced so a slow early response cannot
   * overwrite the results of a later query.
   */
  let summary = $state('');
  let suggestions: { id: string; title: string; snippet: string }[] = $state([]);
  let latestQuery = 0;
  let debounce: ReturnType<typeof setTimeout> | undefined;

  function findAnswers() {
    clearTimeout(debounce);
    const query = summary.trim();
    if (query.length < 3) {
      suggestions = [];
      return;
    }
    debounce = setTimeout(async () => {
      const ticket = ++latestQuery;
      const response = await fetch(
        `${resolve('portal/articles/suggestions')}?q=${encodeURIComponent(query)}`
      );
      if (!response.ok) return;
      const body = (await response.json()) as {
        articles?: { id: string; title: string; snippet: string }[];
      };
      if (ticket === latestQuery) suggestions = body.articles ?? [];
    }, 300);
  }

  let filters = $derived([
    { value: '', label: m.common_all() },
    { value: 'New', label: m.enum_case_status_new() },
    { value: 'Pending', label: m.enum_case_status_pending() },
    { value: 'Closed', label: m.enum_case_status_closed() }
  ]);

  const EMPTY_STATUS_MESSAGE: Record<string, () => string> = {
    New: m.portal_cases_no_new_requests,
    Assigned: m.portal_cases_no_assigned_requests,
    Pending: m.portal_cases_no_pending_requests,
    Closed: m.portal_cases_no_closed_requests,
    Rejected: m.portal_cases_no_rejected_requests,
    Duplicate: m.portal_cases_no_duplicate_requests
  };

  const OPEN_STATUSES = new Set(['New', 'Assigned', 'Pending']);

  function formatDate(value: string | null | undefined) {
    if (!value) return '';
    return new Date(value).toLocaleDateString(undefined, {
      day: 'numeric',
      month: 'short',
      year: 'numeric'
    });
  }
</script>

<svelte:head>
  <title>{m.portal_cases_your_support_requests()}</title>
</svelte:head>

<PortalShell>
  <header class="head">
    <h1>{m.portal_cases_your_requests()}</h1>
    <div class="actions">
      <a class="btn" href={resolve('portal/articles')}>{m.nav_help()}</a>
      <button type="button" onclick={() => (composing = !composing)}>
        {composing ? m.common_cancel() : m.portal_cases_new_request()}
      </button>
    </div>
  </header>

  {#if composing}
    <form method="POST" action="?/create" use:enhance class="compose">
      <label for="name">{m.portal_cases_what_do_you_need_help_with()}</label>
      <input
        id="name"
        name="name"
        required
        placeholder={m.portal_cases_short_summary()}
        bind:value={summary}
        oninput={findAnswers}
      />

      {#if suggestions.length > 0}
        <aside class="deflect">
          <p class="deflect-head">{m.portal_cases_these_might_already_answer_it()}</p>
          <ul>
            {#each suggestions as article (article.id)}
              <li>
                <a href={resolve(`portal/articles/${article.id}`)}>
                  <span class="deflect-title">{article.title}</span>
                  <span class="deflect-snippet">{article.snippet}</span>
                </a>
              </li>
            {/each}
          </ul>
        </aside>
      {/if}

      <label for="description">{m.portal_cases_any_detail_that_would_help()}</label>
      <textarea id="description" name="description" rows="4"></textarea>

      <label for="priority">{m.portal_cases_how_urgent_is_it()}</label>
      <select id="priority" name="priority">
        <option value="Low">{m.enum_case_priority_low()}</option>
        <option value="Normal" selected>{m.enum_case_priority_normal()}</option>
        <option value="High">{m.enum_case_priority_high()}</option>
      </select>

      {#if form?.error}<p class="err">{form.error}</p>{/if}
      <button type="submit" class="primary">{m.portal_cases_send_request()}</button>
    </form>
  {/if}

  <nav class="filters">
    {#each filters as filter (filter.value)}
      <a
        href={resolve(filter.value ? `portal/cases?status=${filter.value}` : 'portal/cases')}
        class:on={data.status === filter.value}
      >
        {filter.label}
      </a>
    {/each}
  </nav>

  {#if data.cases.length === 0}
    <p class="empty">
      {data.status
        ? (EMPTY_STATUS_MESSAGE[data.status]?.() ??
          m.portal_cases_no_filtered_requests({ status: data.status.toLowerCase() }))
        : m.portal_cases_you_have_not_sent_us_any_requests()}
    </p>
  {:else}
    <ul class="list">
      {#each data.cases as item (item.id)}
        <li>
          <a href={resolve(`portal/cases/${item.id}`)}>
            <span class="name">{item.name}</span>
            <span class="meta">
              <span class="tag" class:open={OPEN_STATUSES.has(item.status)}
                >{CASE_STATUS_LABEL[item.status] ?? item.status}</span
              >
              <span class="when">{formatDate(item.created_at)}</span>
            </span>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</PortalShell>

<style>
  .head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 18px;
  }
  h1 {
    margin: 0;
    font-size: 21px;
    font-weight: 600;
  }
  button {
    min-height: 44px;
    padding: 0 14px;
    font-size: 14px;
    border: 1px solid var(--v2-rule, #d1d5db);
    border-radius: 8px;
    background: none;
    cursor: pointer;
  }
  .actions {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  .btn {
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 14px;
    font-size: 14px;
    border: 1px solid var(--v2-rule, #d1d5db);
    border-radius: 8px;
    text-decoration: none;
    color: inherit;
  }
  .deflect {
    margin-top: 14px;
    padding: 12px 14px;
    border: 1px solid var(--v2-rule, #e5e7eb);
    border-radius: 10px;
    background: var(--v2-rule, #f9fafb);
  }
  .deflect-head {
    margin: 0 0 8px;
    font-size: 12.5px;
    font-weight: 500;
    color: var(--v2-slate, #6b7280);
  }
  .deflect ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 6px;
  }
  .deflect a {
    display: block;
    /* Padding rather than min-height: these stack, and 44px of dead space per
       row pushes the Send button off a 390px screen. */
    padding: 10px 12px;
    border-radius: 8px;
    background: var(--v2-paper, #fff);
    text-decoration: none;
    color: inherit;
  }
  .deflect-title {
    display: block;
    font-size: 14px;
    font-weight: 500;
  }
  .deflect-snippet {
    margin-top: 2px;
    font-size: 12.5px;
    line-height: 1.45;
    color: var(--v2-slate, #6b7280);
    /* Snippets run to 200 characters; two lines is the most a phone can give
       them without burying the form. */
    display: -webkit-box;
    -webkit-line-clamp: 2;
    line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  button.primary {
    width: 100%;
    margin-top: 14px;
    border: 0;
    background: var(--v2-ink, #111827);
    color: #fff;
  }
  .compose {
    border: 1px solid var(--v2-rule, #e5e7eb);
    border-radius: 10px;
    padding: 18px 16px;
    margin-bottom: 20px;
  }
  .compose label {
    display: block;
    margin: 12px 0 6px;
    font-size: 13px;
    font-weight: 500;
  }
  .compose label:first-child {
    margin-top: 0;
  }
  input,
  textarea,
  select {
    width: 100%;
    box-sizing: border-box;
    /* 16px stops iOS Safari zooming the viewport on focus. */
    font-size: 16px;
    padding: 11px;
    border: 1px solid var(--v2-rule, #d1d5db);
    border-radius: 8px;
  }
  .filters {
    display: flex;
    gap: 8px;
    margin-bottom: 16px;
    /* Four short filters fit at 390px; scrolling is the fallback, not the plan. */
    overflow-x: auto;
  }
  .filters a {
    /* inline-flex plus min-height rather than padding alone: padding put these
       at 39px, which measured under the 44px floor at 390px. */
    display: inline-flex;
    align-items: center;
    min-height: 44px;
    padding: 0 16px;
    border-radius: 999px;
    border: 1px solid var(--v2-rule, #e5e7eb);
    font-size: 13px;
    text-decoration: none;
    color: inherit;
    white-space: nowrap;
  }
  .filters a.on {
    background: var(--v2-ink, #111827);
    color: #fff;
    border-color: var(--v2-ink, #111827);
  }
  .list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 10px;
  }
  .list a {
    display: block;
    padding: 14px 16px;
    border: 1px solid var(--v2-rule, #e5e7eb);
    border-radius: 10px;
    text-decoration: none;
    color: inherit;
  }
  .name {
    display: block;
    font-weight: 500;
    margin-bottom: 8px;
  }
  .meta {
    display: flex;
    align-items: center;
    gap: 10px;
    font-size: 12.5px;
    color: var(--v2-slate, #6b7280);
  }
  .tag {
    padding: 2px 9px;
    border-radius: 999px;
    background: var(--v2-rule, #f3f4f6);
  }
  .tag.open {
    background: var(--v2-moss-bg, #dcfce7);
  }
  .empty {
    color: var(--v2-slate, #6b7280);
    font-size: 14px;
  }
  .err {
    margin: 10px 0 0;
    color: var(--v2-rust, #b91c1c);
    font-size: 13px;
  }
</style>
