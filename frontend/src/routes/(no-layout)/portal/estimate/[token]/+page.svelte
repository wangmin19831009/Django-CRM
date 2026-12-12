<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { ESTIMATE_STATUS_LABEL } from '#lib/v2/enums.js';
  /**
   * An estimate, and the one irreversible thing a customer can do in this
   * product: accept it.
   *
   * ── ACCEPT IS A DECISION, NOT A CLICK ────────────────────────────────────
   * `PublicEstimateAcceptView` flips status to `Accepted`, stamps
   * `accepted_at`, and there is no undo endpoint. So the page makes it two
   * steps, press, then confirm against the total. Decline is one step,
   * because decline is recoverable by picking up the phone and accept is not.
   *
   * ── THE TWO THINGS THE SERVER NOW CHECKS ─────────────────────────────────
   * Both of these were once frontend-only pretences; they are enforced in the
   * view now, and this page reflects that.
   *
   * 1. EXPIRY. Accepting past `expiry_date` is rejected server-side, so an
   *    expired quote cannot be accepted at its old price even by POSTing the
   *    token directly. The button is hidden past expiry as a courtesy, not as
   *    the control.
   * 2. WHO ACCEPTED. The acceptor's name and email are required and recorded
   *    (with the request IP and user-agent), acceptance authorises an
   *    invoice, and the record of who gave it is now more than "whoever held
   *    the link".
   */
  import { enhance } from '$app/forms';
  import PortalShell from '#lib/v2/components/PortalShell.svelte';
  import PortalLineItems from '#lib/v2/components/PortalLineItems.svelte';
  import { money, longDate } from '#lib/v2/format.js';
  import { depositOffer } from '#lib/v2/estimates.js';
  import { Download, CheckCircle2, XCircle, AlertTriangle } from '@lucide/svelte';
  import type { PageProps, SubmitFunction } from './$types';

  let { data, form }: PageProps = $props();

  let est = $derived(data.estimate);
  let token = $derived(data.token);
  let offer = $derived(depositOffer(est.deposit));

  /** null when there is no expiry date; negative once it has passed. */
  let daysToExpiry = $derived.by(() => {
    if (!est.expiry_date) return null;
    const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
    return Math.round((startOfDay(new Date(est.expiry_date)) - startOfDay(new Date())) / 86400000);
  });

  let expired = $derived(daysToExpiry !== null && daysToExpiry < 0);

  /** The server's own gate, mirrored so the two cannot drift apart silently. */
  let serverWouldAllow = $derived(['Sent', 'Viewed'].includes(est.status));

  /** Already decided. The page becomes a receipt. */
  let decided = $derived(est.status === 'Accepted' || est.status === 'Declined');

  let confirming = $state(false);
  let submitting = $state(false);
  let acceptedByName = $state('');
  let acceptedByEmail = $state('');

  let addr = $derived(est.client_address || {});
  let addressLines = $derived(
    [addr.line, addr.city, addr.state, addr.postcode, addr.country].filter(Boolean)
  );

  /**
   * Shared enhance handler: reload on completion, close the confirm step only
   * when the server accepted the submission.
   */
  const respond: SubmitFunction = () => {
    submitting = true;
    return async ({ result, update }) => {
      await update();
      submitting = false;
      if (result.type === 'success') confirming = false;
    };
  };
</script>

<svelte:head>
  <title
    >{m.portal_estimate_document_title({
      number: est.estimate_number,
      name: est.org.name ?? ''
    })}</title
  >
</svelte:head>

<PortalShell>
  <article class="doc">
    <header class="doc-head">
      <div>
        <div class="from">{est.org.name}</div>
        <h1>{est.title}</h1>
        <div class="ref">
          {#each messageParts(({ number }) => m.portal_estimate_number_and_date( { number, date: longDate(est.issue_date) } ), 'number') as part, position (position)}
            {#if typeof part === 'string'}{part}
            {:else}<span class="v2-num">{est.estimate_number}</span>
            {/if}
          {/each}
        </div>
      </div>
      <!-- A backend download endpoint, not a SvelteKit route: rel="external"
           forces a real navigation (and the file download) rather than a
           client-side one. -->
      <a
        class="v2-btn v2-btn-sm"
        href="/api/public/estimate/{token}/pdf/"
        rel="external"
        aria-label={m.portal_estimate_download_this_estimate_as_a_pdf()}
      >
        <Download size={13} />{m.portal_estimate_pdf()}
      </a>
    </header>

    <section class="amount">
      <div>
        <div class="amount-label">{m.portal_estimate_total_if_accepted()}</div>
        <div class="amount-value v2-num">{money(est.total_amount, est.currency)}</div>
        <div class="amount-sub">
          {#if expired}
            {m.portal_estimate_expired_date({ date: longDate(est.expiry_date) })}
          {:else if daysToExpiry === 0}
            {m.portal_estimate_valid_until_end_of_today()}
          {:else if daysToExpiry !== null}
            {m.portal_estimate_valid_until({
              date: longDate(est.expiry_date),
              count: daysToExpiry
            })}
          {:else}
            {m.portal_estimate_no_expiry_date_set()}
          {/if}
        </div>
      </div>
    </section>

    {#if form?.error}
      <section class="formerr">
        <AlertTriangle size={16} />
        <p>{form.error}</p>
      </section>
    {/if}

    <!-- The decision. -->
    {#if decided}
      <section class="decided" class:no={est.status === 'Declined'}>
        {#if est.status === 'Accepted'}<CheckCircle2 size={18} />{:else}<XCircle size={18} />{/if}
        <div>
          <b>{ESTIMATE_STATUS_LABEL[est.status] ?? est.status}</b>
          {#if est.status === 'Accepted'}
            <p>
              {m.portal_estimate_accepted_notice({
                name: est.org.name ?? '',
                amount: money(est.total_amount, est.currency)
              })}
              {#if est.deposit}{m.portal_estimate_deposit_follows()}{/if}
            </p>
          {:else}
            <p>
              {m.portal_estimate_declined_notice({ name: est.org.name ?? '' })}
            </p>
          {/if}
        </div>
      </section>
    {:else if expired}
      <!-- Expired: no accept button. The server enforces this too, so it is a
           closed door, not a hidden one. -->
      <section class="expired">
        <AlertTriangle size={17} />
        <div>
          <b>{m.portal_estimate_this_estimate_has_expired()}</b>
          <p>
            {m.portal_estimate_expiry_notice({
              date: longDate(est.expiry_date),
              name: est.org.name ?? ''
            })}
          </p>
        </div>
      </section>
    {:else if serverWouldAllow}
      <section class="decide">
        {#if !confirming}
          <div class="decide-copy">
            <b>{m.portal_estimate_ready_to_go_ahead()}</b>
            <p>{m.portal_estimate_accept_authorisation({ name: est.org.name ?? '' })}</p>
            {#if offer}<p>{offer}</p>{/if}
          </div>
          <div class="decide-actions">
            <button class="v2-btn v2-btn-primary" onclick={() => (confirming = true)}>
              {m.portal_estimate_accept_this_estimate()}
            </button>
            <form method="POST" action="?/decline" use:enhance={respond}>
              <button class="v2-btn" type="submit" disabled={submitting}
                >{m.portal_estimate_decline()}</button
              >
            </form>
          </div>
        {:else}
          <!-- Step two. The total is repeated here on purpose: it is the number
               being agreed to, and it should be under the thumb that agrees. -->
          <form class="confirm" method="POST" action="?/accept" use:enhance={respond}>
            <b
              >{m.portal_estimate_confirm_total({
                amount: money(est.total_amount, est.currency)
              })}</b
            >
            <p>
              {m.portal_estimate_confirm_consequence({ name: est.org.name ?? '' })}
            </p>
            {#if offer}<p>{offer}</p>{/if}
            <label class="field">
              <span>{m.portal_estimate_your_name()}</span>
              <input
                name="name"
                bind:value={acceptedByName}
                placeholder={m.portal_estimate_who_is_accepting()}
                autocomplete="name"
                required
              />
            </label>
            <label class="field">
              <span>{m.portal_estimate_your_email()}</span>
              <input
                name="email"
                type="email"
                bind:value={acceptedByEmail}
                placeholder={m.portal_estimate_name_company_com()}
                autocomplete="email"
                required
              />
            </label>
            <p class="field-note">
              {m.portal_estimate_recorded_acceptor({ name: est.org.name ?? '' })}
            </p>
            <div class="decide-actions">
              <button class="v2-btn v2-btn-primary" type="submit" disabled={submitting}>
                {submitting ? m.portal_estimate_accepting() : m.portal_estimate_yes_accept()}
              </button>
              <button class="v2-btn" type="button" onclick={() => (confirming = false)}>
                {m.common_go_back()}
              </button>
            </div>
          </form>
        {/if}
      </section>
    {/if}

    <section class="block">
      <div class="v2-label">{m.portal_estimate_prepared_for()}</div>
      <div class="addr">
        <div class="addr-name">{est.client_name}</div>
        {#each addressLines as line, i (i)}
          <div>{line}</div>
        {/each}
      </div>
    </section>

    {#if est.introduction}
      <!-- The author's own words: text with its line breaks, never markup. -->
      <section class="block">
        <p class="note">{est.introduction}</p>
      </section>
    {/if}

    <section class="block">
      <div class="v2-label">{m.portal_estimate_what_is_included()}</div>
      <PortalLineItems
        items={est.line_items}
        currency={est.currency}
        subtotal={est.subtotal}
        discountAmount={est.discount_amount}
        discountType={est.discount_type}
        discountValue={est.discount_value}
        taxRate={est.tax_rate}
        taxAmount={est.tax_amount}
        total={est.total_amount}
      />
    </section>

    {#if est.notes}
      <section class="block">
        <div class="v2-label">{m.portal_estimate_notes()}</div>
        <p class="note">{est.notes}</p>
      </section>
    {/if}

    {#if est.terms}
      <section class="block">
        <div class="v2-label">{m.portal_estimate_terms()}</div>
        <p class="note">{est.terms}</p>
      </section>
    {/if}

    <footer class="doc-foot">
      <p>{m.portal_estimate_questions_reply_to_the_email_this_estimate()}</p>
      {#if est.template?.footer_text}
        <p class="foot-org">{est.template.footer_text}</p>
      {/if}
    </footer>
  </article>
</PortalShell>

<style>
  .doc {
    background: var(--v2-card);
    border: 1px solid var(--v2-line);
    border-radius: var(--v2-radius);
    padding: 30px 32px 26px;
  }
  .doc-head {
    display: flex;
    align-items: flex-start;
    gap: 16px;
    padding-bottom: 22px;
    border-bottom: 1px solid var(--v2-line);
  }
  .doc-head > div:first-child {
    min-width: 0;
  }
  .doc-head .v2-btn {
    flex: none;
    margin-left: auto;
  }
  .from {
    font-size: 12px;
    font-weight: 600;
    letter-spacing: 0.02em;
    color: var(--v2-slate);
  }
  h1 {
    margin: 4px 0 0;
    font-size: 21.9px;
    font-weight: 640;
    line-height: 1.2;
    letter-spacing: -0.01em;
  }
  .ref {
    margin-top: 5px;
    font-size: 12.5px;
    color: var(--v2-slate);
  }

  .amount {
    margin: 22px 0;
    padding: 18px 20px;
    border: 1px solid var(--v2-line);
    border-radius: 8px;
    background: var(--v2-line-soft);
  }
  .amount-label {
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.09em;
    text-transform: uppercase;
    color: var(--v2-slate);
  }
  .amount-value {
    margin-top: 3px;
    font-size: 32px;
    font-weight: 650;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }
  .amount-sub {
    margin-top: 5px;
    font-size: 12.5px;
    color: var(--v2-slate);
  }

  .formerr {
    display: flex;
    gap: 10px;
    align-items: flex-start;
    margin: 0 0 22px;
    padding: 13px 16px;
    border: 1px solid var(--v2-ember-line);
    border-radius: 8px;
    background: var(--v2-ember-soft);
    color: var(--v2-rust);
  }
  .formerr :global(svg) {
    flex: none;
    margin-top: 1px;
  }
  .formerr p {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
  }

  .decide {
    display: flex;
    align-items: center;
    gap: 18px;
    flex-wrap: wrap;
    margin: 22px 0;
    padding: 17px 20px;
    border: 1px solid var(--v2-ember-line);
    border-radius: 8px;
    background: var(--v2-ember-soft);
  }
  .decide-copy b,
  .confirm b {
    font-size: 13.5px;
    font-weight: 640;
  }
  .decide-copy p,
  .confirm p {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--v2-slate);
    line-height: 1.5;
  }
  .decide-actions {
    display: flex;
    gap: 8px;
    margin-left: auto;
    flex: none;
    align-items: center;
  }
  .confirm {
    width: 100%;
  }
  .confirm .decide-actions {
    margin: 14px 0 0;
  }
  .field {
    display: block;
    margin-top: 12px;
    max-width: 320px;
  }
  .field span {
    display: block;
    font-size: 11px;
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--v2-slate);
    margin-bottom: 4px;
  }
  .field input {
    width: 100%;
    padding: 7px 10px;
    font: inherit;
    font-size: 13px;
    color: var(--v2-ink);
    background: var(--v2-card);
    border: 1px solid var(--v2-line);
    border-radius: 6px;
  }
  .field input:focus {
    outline: 2px solid var(--v2-ember);
    outline-offset: -1px;
  }
  .field-note {
    margin: 7px 0 0 !important;
    font-size: 11.5px;
  }

  .decided,
  .expired {
    display: flex;
    gap: 11px;
    align-items: flex-start;
    margin: 22px 0;
    padding: 16px 18px;
    border: 1px solid var(--v2-line);
    border-radius: 8px;
    color: var(--v2-moss);
  }
  .decided.no,
  .expired {
    color: var(--v2-clay);
  }
  .decided :global(svg),
  .expired :global(svg) {
    flex: none;
    margin-top: 1px;
  }
  .decided b,
  .expired b {
    font-size: 13.5px;
    color: var(--v2-ink);
  }
  .decided p,
  .expired p {
    margin: 4px 0 0;
    font-size: 12.5px;
    color: var(--v2-slate);
    line-height: 1.5;
  }

  .block {
    margin-top: 26px;
  }
  .addr {
    margin-top: 7px;
    font-size: 13px;
    line-height: 1.55;
    color: var(--v2-slate);
  }
  .addr-name {
    color: var(--v2-ink);
    font-weight: 500;
  }
  .note {
    margin: 7px 0 0;
    font-size: 13px;
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .doc-foot {
    margin-top: 30px;
    padding-top: 18px;
    border-top: 1px solid var(--v2-line);
    font-size: 12px;
    color: var(--v2-slate);
    line-height: 1.55;
  }
  .doc-foot p {
    margin: 0;
  }
  .foot-org {
    margin-top: 7px !important;
    font-size: 11px;
  }

  @media (max-width: 560px) {
    .doc {
      padding: 22px 18px 20px;
    }
    .amount-value {
      font-size: 27px;
    }
    .decide-actions {
      margin-left: 0;
      width: 100%;
    }
    .decide-actions .v2-btn {
      flex: 1;
      justify-content: center;
    }
  }
</style>
