import { m } from '#lib/paraglide/messages.js';
/**
 * The settings hub's rows. Browser-safe, so the derivation can be tested.
 *
 * A switched-off module's rows are left out, and every value read from a
 * skipped call is read null-safely: the numbers and the module list come from
 * one read, but a row must still never throw on a missing total.
 */
import { isOrgAdmin } from '#lib/admin.js';
import { hubValue, showAutomationSetting } from '#lib/v2/automation.js';
import { BILLING_HREF } from '#lib/v2/billing.js';
import { CONNECTED_APPS_HREF } from '#lib/v2/connected-apps.js';
import { showObjectsSetting } from '#lib/v2/custom-objects.js';
import { isOn, productsOn, wordsOn, type ModuleRow } from '#lib/v2/modules.js';
import type { Billing } from '#lib/server/v2/billing.js';
import type { ObjectList } from '#lib/server/v2/custom-objects.js';
import type { getSettingsHub } from '#lib/server/v2/settings.js';

/** The hub load (`getSettingsHub`) plus the shell's facts. */
type HubData = Awaited<ReturnType<typeof getSettingsHub>> & {
  modules: ModuleRow[] | null;
  customObjects: ObjectList | null;
  billing: Billing | null;
  is_organization_admin?: boolean;
};

/** @param data the hub load plus the shell's admin fact */
export function hubGroups(data: HubData): {
  label: string;
  items: { href: string; title: string; body: string; value: string | null; warn: boolean }[];
}[] {
  const org = data.org;
  const ticketsOn = isOn(data.modules, 'tickets');
  const switchedOff = Array.isArray(data.modules)
    ? data.modules.filter((m) => !m.enabled).length
    : null;

  /**
   * Weekday hours as one line. When the days do not all match it says so
   * rather than printing the first day's hours; "09:00-17:00" beside a
   * calendar where four days run to 17:30 is a summary that is simply wrong,
   * and this is the number an SLA is measured against.
   */
  const hoursSummary = (() => {
    if (!data.calendar) return '';
    const open: { open: unknown; close: unknown }[] = data.calendar.days.filter(
      (d: { open: unknown }) => d.open
    );
    if (!open.length) return m.settings_hub_no_open_hours_set();
    const first = open[0];
    const uniform = open.every((d) => d.open === first.open && d.close === first.close);
    return uniform
      ? m.settings_hub_days({
          count: open.length,
          open: String(first.open),
          close: String(first.close)
        })
      : m.settings_hub_days_hours_vary({ count: open.length });
  })();

  const formMakes = wordsOn(
    data.modules,
    [
      ['leads', m.settings_hub_a_lead()],
      ['tickets', m.settings_hub_a_ticket()]
    ],
    'or'
  );

  /** An approval rule set to MANAGER with no named approvers matches nobody. */
  const stuckApprovalRules = (data.approvalRules ?? []).filter(
    (r) => r.is_active && r.approver_role === 'MANAGER' && !r.approvers.length
  ).length;

  // Webhooks are admins' to see; a member's row says only what the page holds.
  const intakes = data.leadIntakes;
  const leadCaptureValue = intakes
    ? intakes.count
      ? m.settings_hub_of_webhooks_on({ active: intakes.active, count: intakes.count })
      : m.settings_webhooks_empty_title()
    : null;

  // Filed with the ticket rows, or with the lead rows while Tickets is off
  // and the addresses can only make leads.
  const leadAddresses = data.mailboxLeads === true && isOn(data.modules, 'leads');
  const inboundEmail = {
    href: '/settings/inbound-email',
    title: m.settings_inbound_email_title(),
    body: !ticketsOn
      ? m.settings_hub_the_addresses_that_turn_email_into_leads()
      : leadAddresses
        ? m.settings_hub_the_addresses_that_turn_email_into_tickets_or_leads()
        : m.settings_hub_the_addresses_that_turn_email_into_tickets(),
    value: data.mailboxTotals
      ? m.settings_hub_of_active({
          active: data.mailboxTotals.active,
          count: data.mailboxTotals.count
        })
      : null,
    // Off AND still receiving, not merely off. An address switched off and
    // left alone is a decision; one still getting mail and creating nothing
    // is a customer being ignored.
    warn: (data.mailboxTotals?.silently_dropping ?? 0) > 0
  };

  return [
    {
      label: m.settings_hub_people_and_access(),
      items: [
        {
          href: '/team',
          title: m.nav_team_and_access(),
          body: m.settings_hub_who_can_sign_in_and_what_their_role_lets_them_do(),
          // People counts are admin-only oversight; a member's fan-out gets no
          // totals (the endpoint 403s), so the row lists the destination with
          // no value rather than a misleading zero.
          value: data.peopleTotals
            ? m.settings_hub_people_admins({
                people: data.peopleTotals.count,
                admins: data.peopleTotals.admins
              })
            : null,
          warn: data.peopleTotals ? data.peopleTotals.tokens_on_deactivated > 0 : false
        },
        {
          href: '/settings/api-tokens',
          title: m.settings_hub_api_tokens(),
          body: m.settings_hub_api_tokens_summary(),
          value: data.tokenTotals ? m.settings_hub_live({ count: data.tokenTotals.live }) : null,
          warn: data.tokenTotals
            ? data.tokenTotals.orphaned > 0 || data.tokenTotals.unused_90d > 0
            : false
        },
        // Listed for admins only: every webhooks route answers a member 403,
        // reads included, so a member would open it only to be turned away.
        // `isOrgAdmin` is a display hint; the API is the gate.
        ...(isOrgAdmin(data)
          ? [
              {
                href: '/settings/webhooks',
                title: m.settings_webhooks_title(),
                body: m.settings_hub_webhooks_summary(),
                value: null,
                warn: false
              },
              // Connected apps exist where custom objects do (enterprise), so the
              // shell's objects answer is the probe; the page answers 404 on its own.
              ...(data.customObjects !== null
                ? [
                    {
                      href: CONNECTED_APPS_HREF,
                      title: m.settings_connected_apps_title(),
                      body: m.settings_connected_apps_intro(),
                      value: null,
                      warn: false
                    }
                  ]
                : []),
              // Admin-only on the server for the same reason as webhooks.
              {
                href: '/settings/audit-log',
                title: m.settings_audit_log_title(),
                body: m.settings_hub_audit_log_summary(),
                value: null,
                warn: false
              }
            ]
          : []),
        {
          // Filed with access rather than with the ticket channels. What a
          // published web form grants is the ability for a stranger with no
          // account to write into this org, which is an access question; what
          // it arrives as is the smaller half.
          href: '/settings/web-forms',
          title: m.settings_web_forms_title(),
          body: formMakes
            ? m.settings_hub_web_forms_targets({
                records: formMakes
              })
            : m.settings_hub_forms_you_embed_on_your_own_site(),
          value: m.settings_hub_published({ count: data.webFormTotals.published }),
          // Forms are live and nothing has arrived in a month. Usually the
          // snippet was taken off the site it was pasted onto, which nothing
          // else would ever tell you. The destination names the individual
          // forms; this only says that at least one is silent.
          warn: data.webFormTotals.published > 0 && data.webFormTotals.submissions_30d === 0
        },
        ...(isOn(data.modules, 'knowledge_base') && data.helpCenter
          ? [
              {
                // Filed beside web forms for the same reason: it is what a stranger
                // with no account can reach. Readable by every member, so the value
                // is always computable.
                href: '/settings/help-center',
                title: m.nav_help_center(),
                body: m.settings_hub_help_center_summary(),
                value:
                  data.helpCenter.help_center_enabled && data.helpCenter.help_center_slug
                    ? `/help-center/${data.helpCenter.help_center_slug}`
                    : m.user_profile_off(),
                warn: false
              }
            ]
          : []),
        {
          href: '/settings/organization',
          title: m.settings_organization_title(),
          body: isOn(data.modules, 'invoices')
            ? m.settings_hub_organization_billing()
            : m.settings_hub_organization_defaults(),
          value: org.company_name,
          warn: false
        },
        ...(isOrgAdmin(data)
          ? [
              {
                href: '/settings/apps',
                title: m.settings_apps_apps(),
                body: m.settings_hub_apps_summary(),
                value:
                  switchedOff === null
                    ? null
                    : switchedOff
                      ? m.settings_hub_modules_off({ count: switchedOff })
                      : m.settings_hub_all_modules_on(),
                warn: false
              }
            ]
          : []),
        // Only where the server offers billing; a member's answer is the plan name.
        ...(data.billing
          ? [
              {
                href: BILLING_HREF,
                title: m.projects_billing(),
                body: isOrgAdmin(data)
                  ? m.settings_hub_this_organizations_plan_and_how_it_is_paid_for()
                  : m.settings_hub_this_organizations_plan(),
                value: data.billing.plan.name,
                warn: Boolean(data.billing.notice)
              }
            ]
          : [])
      ]
    },
    ...(isOn(data.modules, 'leads')
      ? [
          {
            label: m.settings_hub_how_leads_arrive(),
            items: [
              {
                href: '/settings/lead-capture',
                title: m.settings_lead_capture_title(),
                body: m.settings_hub_lead_capture_summary(),
                value: leadCaptureValue,
                warn: false
              },
              ...(!ticketsOn && leadAddresses ? [inboundEmail] : [])
            ]
          }
        ]
      : []),
    ...(ticketsOn
      ? [
          {
            label: m.settings_hub_how_tickets_are_handled(),
            items: [
              {
                href: '/settings/routing',
                title: m.settings_routing_title(),
                body: m.settings_hub_routing_summary(),
                value: data.routingTotals
                  ? m.settings_hub_rules({ count: data.routingTotals.active })
                  : null,
                warn: (data.routingTotals?.unrouted_last_30d ?? 0) > 0
              },
              {
                href: '/settings/escalation',
                title: m.settings_escalation_title(),
                body: m.settings_hub_escalation_summary(),
                value: data.escalationTotals
                  ? m.settings_hub_of_priorities({
                      active: data.escalationTotals.active,
                      count: data.escalationTotals.count
                    })
                  : null,
                warn: (data.escalationTotals?.breaches_unhandled_30d ?? 0) > 0
              },
              {
                href: '/settings/business-hours',
                title: m.settings_business_hours_title(),
                body: m.settings_hub_the_clock_every_response_target_is_measured_against(),
                value: data.calendar ? `${data.calendar.name} · ${hoursSummary}` : null,
                warn: false
              },
              {
                href: '/settings/ticket-approvals',
                title: m.settings_ticket_approvals_title(),
                body: m.settings_hub_what_gates_a_ticket_close_and_who_can_clear_it(),
                value: data.approvalTotals
                  ? m.settings_hub_active({ count: data.approvalTotals.active })
                  : null,
                warn: stuckApprovalRules > 0
              },
              {
                href: '/settings/reopen',
                title: m.settings_reopen_title(),
                body: m.settings_hub_whether_a_customer_reply_brings_a_closed_ticket_back(),
                // Admin-only, like people and tokens above: a member's fan-out gets
                // null (the endpoint 403s), so the row lists the destination without
                // a value rather than guessing at the policy.
                value: !data.reopen
                  ? null
                  : data.reopen.is_enabled
                    ? m.settings_hub_within_days({ days: data.reopen.reopen_window_days })
                    : m.settings_hub_off_closed_stays_closed(),
                // Replies arriving outside the window are normal for any window, so
                // that number belongs on the page, not on a warning here. Off is the
                // state worth flagging: it makes every reply to a closed ticket
                // vanish, not just the late ones.
                warn: data.reopen ? !data.reopen.is_enabled : false
              },
              inboundEmail
            ]
          }
        ]
      : []),
    {
      label: m.settings_hub_shared_words_and_fields(),
      items: [
        ...(ticketsOn
          ? [
              {
                href: '/settings/macros',
                title: m.settings_macros_title(),
                body: m.settings_hub_canned_replies_and_the_placeholders_they_substitute(),
                value: data.macroTotals
                  ? m.settings_hub_shared({ count: data.macroTotals.org })
                  : null,
                warn: (data.macroTotals?.with_unknown_placeholders ?? 0) > 0
              }
            ]
          : []),
        {
          href: '/settings/tags',
          title: m.common_tags(),
          body: m.settings_hub_tags_summary({
            records: wordsOn(data.modules, [
              [null, m.settings_hub_accounts_noun()],
              ['leads', m.settings_hub_leads_noun()],
              ['deals', m.settings_hub_deals_noun()],
              ['tickets', m.settings_hub_tickets_noun()]
            ])
          }),
          value: m.settings_hub_in_use({ count: data.tagTotals.active }),
          // Unused tags are housekeeping, not a fault, the tags page lists
          // them without needing the hub to raise an alarm about tidiness.
          warn: false
        },
        ...(isOn(data.modules, 'leads')
          ? [
              {
                href: '/settings/lead-pipelines',
                title: m.crm_leads_lead_pipelines(),
                body: m.settings_hub_the_stages_leads_move_through_on_the_board(),
                value: null,
                warn: false
              }
            ]
          : []),
        // Not tied to Leads: deals pick from the same list. Hidden only where
        // the API has no list (false); a failed read still lists the
        // destination, without a number.
        ...(data.leadSources !== false
          ? [
              {
                href: '/settings/lead-sources',
                title: m.settings_lead_sources_title(),
                body: m.settings_hub_lead_sources_summary(),
                value: data.leadSources
                  ? m.settings_hub_in_use({ count: data.leadSources.active })
                  : null,
                warn: false
              }
            ]
          : []),
        ...(isOn(data.modules, 'deals')
          ? [
              {
                href: '/settings/deal-pipelines',
                title: m.settings_deal_pipelines_title(),
                body: m.settings_hub_deal_pipelines_summary(),
                value: null,
                warn: false
              }
            ]
          : []),
        {
          href: '/settings/custom-fields',
          title: m.settings_custom_fields_title(),
          body: m.settings_hub_fields_this_organisation_added_to_records(),
          value: m.settings_hub_across_record_types({
            count: data.fieldTotals.active,
            types: data.fieldTotals.models_extended
          }),
          warn: data.fieldTotals.required_with_gaps > 0
        },
        ...(showObjectsSetting(data.customObjects, isOrgAdmin(data))
          ? [
              {
                href: '/settings/objects',
                title: m.nav_objects(),
                body: m.settings_hub_record_types_this_organisation_defined(),
                value: m.settings_hub_active({ count: data.customObjects?.objects.length ?? 0 }),
                warn: false
              }
            ]
          : []),
        ...(showAutomationSetting(data.automation, isOrgAdmin(data))
          ? [
              {
                href: '/settings/automation',
                title: m.automation_title(),
                body: m.settings_hub_rules_that_act_when_records_are_created_or_change(),
                ...hubValue(data.automation)
              }
            ]
          : []),
        ...(isOn(data.modules, 'invoices')
          ? [
              {
                href: '/invoices/templates',
                title: m.settings_hub_invoice_templates(),
                body: m.settings_hub_how_an_invoice_looks_when_a_customer_receives_it(),
                value: m.settings_hub_under_invoices(),
                warn: false
              }
            ]
          : []),
        ...(productsOn(data.modules)
          ? [
              {
                href: '/invoices/products',
                title: m.billing_product_heading(),
                body: m.settings_hub_the_products_and_prices_invoices_and_estimates_use(),
                value: null,
                warn: false
              }
            ]
          : [])
      ]
    }
  ];
}
