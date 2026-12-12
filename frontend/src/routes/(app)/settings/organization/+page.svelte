<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { messageParts } from '#lib/v2/message-parts.js';
  import { resolve } from '$app/paths';
  /**
   * The organisation itself (read view).
   *
   * Most of this is the company profile, and the thing worth saying about it
   * is where it ends up: these fields are printed on every invoice and
   * estimate a customer receives. v1 presents them as a generic settings form,
   * so a wrong VAT number looks like a wrong preference rather than a wrong
   * document. The page groups them under that heading instead.
   *
   * Two behaviour switches sit at the bottom. They are not preferences either
   *: one stops customer surveys org-wide, the other changes what a close
   * button offers to do, so each says what turning it off actually causes.
   * They are real `Org` columns and, until this page was wired, had no way to
   * be edited at all.
   *
   * The org API key is NOT here, in any form. It is a credential that
   * authenticates as the org's first admin, so the API never serialises it onto
   * this payload. Rotating it belongs behind an explicit, audited action
   * (`OrgApiKeyView`), not on a page reachable by browsing.
   *
   * Editing is admin-only. `can_edit` (from the JWT role claim) decides whether
   * the "Edit details" link shows; the edit route and the backend PATCH are what
   * enforce it. A member sees this page read-only. Industry apps and sample
   * data are in Settings › Apps.
   */
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import SettingsCrumb from '#lib/v2/components/SettingsCrumb.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import { count, shortDate } from '#lib/v2/format.js';
  import { exampleNumber } from '#lib/v2/document-numbers.js';
  import { todayIn } from '#lib/v2/dates.js';
  import { FileText, ShieldAlert, Pencil } from '@lucide/svelte';
  import { isOn } from '#lib/v2/modules.js';
  import { reminderLabel, numberDatePartLabel } from './labels.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  let org = $derived(data.org);
  let invoicesOn = $derived(isOn(data.modules, 'invoices'));
  let ticketsOn = $derived(isOn(data.modules, 'tickets'));
  let leadsOn = $derived(isOn(data.modules, 'leads'));
  let today = $derived(todayIn(org.timezone || 'UTC'));
  /** "Year, count restarts each year" for the stored date part. */
  let numbering = $derived(numberDatePartLabel[org.number_date_part] ?? '');

  let address = $derived(
    [org.address_line, org.city, org.state, org.postcode, org.country].filter(Boolean).join(', ')
  );
</script>

<PageHeader title={m.settings_organization_title()}>
  {#snippet crumb()}<SettingsCrumb />{/snippet}
  {#snippet sub()}
    {#each messageParts(({ count }) => m.settings_organization_member_total( { count } ), 'count') as part, position (position)}
      {#if typeof part === 'string'}{part}
      {:else}<span class="v2-num">{count(org.member_count)}</span>
      {/if}
    {/each}
    · {m.settings_organization_created_on({ date: shortDate(org.created_at) })}
  {/snippet}
  {#snippet actions()}
    {#if data.can_edit}
      <a class="v2-btn v2-btn-primary" href={resolve('settings/organization/edit')}>
        <Pencil size={13} />{m.settings_organization_edit_details()}
      </a>
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div class="v2-pad" style="padding-top:18px;padding-bottom:32px">
    <div class="v2-split">
      <div>
        <div class="v2-label" style="margin-bottom:10px">
          {m.settings_organization_customer_details()}
        </div>
        <div class="v2-card" style="padding:16px 18px;margin-bottom:12px">
          <dl class="v2-kv">
            <dt>{m.settings_organization_legal_name()}</dt>
            <dd>{org.company_name || '—'}</dd>
            <dt>{m.settings_organization_trading_as()}</dt>
            <dd>{org.name}</dd>
            <dt>{m.settings_organization_address()}</dt>
            <dd>{address || '—'}</dd>
            <dt>{m.settings_organization_tax_id()}</dt>
            <dd class="v2-num" style="font-size:12px">{org.tax_id || '—'}</dd>
            <dt>{m.settings_organization_email()}</dt>
            <dd>{org.email || '—'}</dd>
            <dt>{m.settings_organization_phone()}</dt>
            <dd class="v2-num" style="font-size:12px">{org.phone || '—'}</dd>
            <dt>{m.settings_organization_website()}</dt>
            <dd>{org.website || '—'}</dd>
            <dt>{m.settings_organization_logo()}</dt>
            <dd>{org.logo_url ? m.settings_organization_logo_set() : m.common_not_set()}</dd>
          </dl>
        </div>

        {#if invoicesOn}
          <div class="v2-card" style="padding:14px 16px">
            <div style="display:flex;gap:10px;align-items:flex-start">
              <FileText size={16} style="color:var(--v2-slate);flex:none;margin-top:2px" />
              <p class="v2-sub" style="font-size:12.5px;margin:0;line-height:1.5">
                {#each messageParts(({ link }) => m.settings_organization_customer_documents( { link } ), 'link') as part, position (position)}
                  {#if typeof part === 'string'}{part}
                  {:else}<a href={resolve('invoices/templates')} style="color:inherit"
                      >{m.settings_organization_invoice_templates()}</a
                    >
                  {/if}
                {/each}
              </p>
            </div>
          </div>
        {/if}
      </div>

      <div>
        <div class="v2-label" style="margin-bottom:10px">{m.settings_organization_defaults()}</div>
        <div class="v2-card" style="overflow:hidden;margin-bottom:20px">
          <div class="v2-setting">
            <div class="v2-setting-body">
              <b>{m.common_currency()}</b>
              <span class="v2-sub" style="font-size:11.5px">
                {invoicesOn
                  ? m.settings_organization_currency_invoice_hint()
                  : m.settings_organization_currency_record_hint()}
              </span>
            </div>
            <span class="v2-num" style="font-size:13px">{org.default_currency || '—'}</span>
          </div>
          <div class="v2-setting">
            <div class="v2-setting-body">
              <b>{m.settings_organization_country()}</b>
              <span class="v2-sub" style="font-size:11.5px"
                >{m.settings_organization_country_default_hint()}</span
              >
            </div>
            <span style="font-size:13px">{org.default_country || '—'}</span>
          </div>
          <div class="v2-setting">
            <div class="v2-setting-body">
              <b>{m.settings_organization_time_zone()}</b>
              <span class="v2-sub" style="font-size:11.5px">
                {m.settings_organization_time_zone_hint()}
              </span>
            </div>
            <span style="font-size:13px">{(org.timezone || 'UTC').replace(/_/g, ' ')}</span>
          </div>
        </div>

        {#if invoicesOn}
          <div class="v2-label" style="margin-bottom:10px">
            {m.settings_organization_invoice_numbers()}
          </div>
          <div class="v2-card" style="overflow:hidden;margin-bottom:20px">
            <div class="v2-setting">
              <div class="v2-setting-body">
                <b>{m.settings_organization_new_invoices()}</b>
                <span class="v2-sub" style="font-size:11.5px">
                  {m.settings_organization_invoice_number_hint({ numbering })}
                </span>
              </div>
              <span class="v2-num" style="font-size:13px"
                >{exampleNumber(org, 'invoice', today)}</span
              >
            </div>
            <div class="v2-setting">
              <div class="v2-setting-body">
                <b>{m.settings_organization_new_estimates()}</b>
                <span class="v2-sub" style="font-size:11.5px"
                  >{m.settings_organization_estimate_number_hint()}</span
                >
              </div>
              <span class="v2-num" style="font-size:13px"
                >{exampleNumber(org, 'estimate', today)}</span
              >
            </div>
          </div>
        {/if}

        {#if leadsOn}
          <div class="v2-label" style="margin-bottom:10px">{m.nav_leads()}</div>
          <div class="v2-card" style="overflow:hidden;margin-bottom:20px">
            <div class="v2-setting">
              <div class="v2-setting-body">
                <b>{m.settings_organization_waiting_reminder()}</b>
                <span class="v2-sub" style="font-size:11.5px">
                  {m.settings_organization_waiting_reminder_hint()}
                </span>
              </div>
              <Pill tone={org.lead_reminder_minutes ? 'moss' : 'slate'}>
                {reminderLabel(org.lead_reminder_minutes)}
              </Pill>
            </div>
          </div>
        {/if}

        {#if ticketsOn}
          <div class="v2-label" style="margin-bottom:10px">
            {m.settings_organization_behaviour()}
          </div>
          <div class="v2-card" style="overflow:hidden">
            <div class="v2-setting">
              <div class="v2-setting-body">
                <b>{m.settings_organization_satisfaction_surveys()}</b>
                <!-- Org-level kill switch: the post-close signal short-circuits
                     before any email is sent. Off is silent, everywhere. -->
                <span class="v2-sub" style="font-size:11.5px">
                  {m.settings_organization_surveys_off_hint()}
                </span>
              </div>
              <Pill tone={org.csat_enabled ? 'moss' : 'slate'}>
                {org.csat_enabled
                  ? m.settings_organization_survey_sending()
                  : m.settings_organization_off()}
              </Pill>
            </div>
            <div class="v2-setting">
              <div class="v2-setting-body">
                <b>{m.settings_organization_close_children()}</b>
                <!-- Only the DEFAULT state of the prompt; the person closing the
                     ticket still confirms. This used to claim the prompt without
                     saying where it is, and there is no such prompt on the web:
                     `close-with-children` has no caller in `frontend/src`, so
                     closing a parent here leaves its children open. The phone is
                     the client that asks, and the one this setting reaches. -->
                <span class="v2-sub" style="font-size:11.5px">
                  {m.settings_organization_close_children_hint()}
                </span>
              </div>
              <Pill tone={org.auto_close_children_on_parent_close ? 'clay' : 'slate'}>
                {org.auto_close_children_on_parent_close
                  ? m.settings_organization_children_offered_on()
                  : m.settings_organization_children_offered_off()}
              </Pill>
            </div>
          </div>
        {/if}

        <div class="v2-card" style="padding:14px 16px;margin-top:20px">
          <div style="display:flex;gap:10px;align-items:flex-start">
            <ShieldAlert size={16} style="color:var(--v2-slate);flex:none;margin-top:2px" />
            <div>
              <div style="font-weight:600;font-size:13px">
                {m.settings_organization_api_key_title()}
              </div>
              <p class="v2-sub" style="font-size:12.5px;margin:5px 0 0;line-height:1.5">
                {#each messageParts(({ link }) => m.settings_organization_api_token_guidance( { link } ), 'link') as part, position (position)}
                  {#if typeof part === 'string'}{part}
                  {:else}<a href={resolve('settings/api-tokens')} style="color:inherit"
                      >{m.settings_organization_api_tokens()}</a
                    >
                  {/if}
                {/each}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</div>
