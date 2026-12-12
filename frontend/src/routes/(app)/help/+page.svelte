<script lang="ts">
  import { m } from '#lib/paraglide/messages.js';
  import { CATEGORY_LABEL, STATUS_LABEL } from './labels.js';
  /**
   * Help.
   *
   * ── TWO TIERS, ONE PAGE ──────────────────────────────────────────────────
   * "Start here" is always shown, because somebody who opens Help is stuck and
   * the fastest fix is usually a page they already have. Below it the page
   * splits on `data.available`, which the load sets from whether the enterprise
   * support queue answered:
   *
   *   available   their tickets with the BottleCRM team, and a way to open one
   *   otherwise   how to reach a person, and what to tell them
   *
   * The second tier is not a degraded state, it is the whole of what a
   * community deployment can offer, and it is the page this route served
   * before the queue existed. Rendering an error there would take away help
   * from the one person guaranteed to need it.
   *
   * ── WHAT THIS PAGE IS NOT ────────────────────────────────────────────────
   * v1's support page was 647 lines of mission statement and pricing rationale
   * shown to people who have ALREADY BOUGHT and are, by the fact of being here,
   * stuck. Sales copy belongs on the marketing site, a different repo.
   *
   * Nothing identifying is rendered: no org id, no token, no email, no user id.
   * A help page that prints an identifier is a help page that puts it in
   * screenshots.
   */
  import { resolve } from '$app/paths';
  import { asInternalPath } from '#lib/utils/paths.js';
  import PageHeader from '#lib/v2/components/PageHeader.svelte';
  import EmptyState from '#lib/v2/components/EmptyState.svelte';
  import Pill from '#lib/v2/components/Pill.svelte';
  import { relativeTime } from '#lib/v2/format.js';
  import { BookOpen, LifeBuoy, Plus, Bug, Mail, ArrowUpRight, ClipboardList } from '@lucide/svelte';
  import type { Tone } from '#lib/v2/enums.js';
  import type { PageProps } from './$types';

  let { data }: PageProps = $props();

  const STATUS_TONE: Record<string, Tone> = {
    open: 'rust',
    in_progress: 'clay',
    waiting_on_customer: 'slate',
    resolved: 'moss',
    closed: 'slate'
  };

  let self_serve = $derived([
    {
      href: '/solutions',
      icon: BookOpen,
      title: m.nav_knowledge_base(),
      body: m.support_help_the_answers_your_team_has_already_written()
    },
    {
      href: '/tickets',
      icon: LifeBuoy,
      title: m.support_help_your_tickets(),
      body: m.support_help_everything_open_and_who_it_is_waiting()
    },
    {
      href: '/settings',
      icon: ClipboardList,
      title: m.nav_settings(),
      body: m.support_help_routing_escalation_business_hours_and_inbound_email()
    }
  ]);

  /**
   * These hrefs leave the app, so they are rendered as-is.
   *
   * Not through `resolve()`: it throws on anything that is not an internal
   * pathname or route id, which is a 500 for the whole page. `asInternalPath`
   * does not save you, it is a typecheck shim that returns its argument as
   * `any`, so an external URL passed through it compiles clean and fails at
   * render. Every other external link in this codebase is written straight
   * onto the anchor for the same reason.
   */
  let contact = $derived([
    {
      href: 'https://github.com/django-crm/Django-CRM/issues',
      icon: Bug,
      title: m.support_help_report_a_bug(),
      body: m.support_help_public_issue_tracker_fastest_route_for_anything(),
      newTab: true
    },
    {
      href: 'mailto:support@bottlecrm.io',
      icon: Mail,
      title: m.support_help_email_support(),
      body: m.support_help_for_anything_involving_your_data_billing_or(),
      newTab: false
    }
  ]);

  /**
   * The four facts a first reply always asks for. Browser and window come from
   * the client; the other two are things only the person writing can supply,
   * and they are phrased as prompts rather than pre-filled.
   */
  let browser = $state('—');
  let windowSize = $state('—');
  $effect(() => {
    if (data.available) return;
    const ua = navigator.userAgent;
    const uaMatch = ua.match(/(Firefox|Edg|Chrome|Safari)\/([\d.]+)/);
    browser = uaMatch
      ? `${uaMatch[1] === 'Edg' ? 'Edge' : uaMatch[1]} ${uaMatch[2].split('.')[0]}`
      : m.support_help_unknown_browser();
    windowSize = `${window.innerWidth}×${window.innerHeight}`;
  });
</script>

<PageHeader title={m.nav_help()} center width="920px">
  {#snippet sub()}
    {m.support_help_fix_it_yourself_or_reach_someone_who()}
  {/snippet}
  {#snippet actions()}
    {#if data.available}
      <a class="v2-btn v2-btn-primary" href={resolve('help/new')}><Plus />{m.nav_new_ticket()}</a>
    {/if}
  {/snippet}
</PageHeader>

<div class="v2-scroll">
  <div
    class="v2-pad"
    style="padding-top:18px;padding-bottom:32px;max-width:920px;margin-inline:auto"
  >
    <div class="v2-label" style="margin-bottom:10px">{m.support_help_start_here()}</div>
    <div class="cards">
      {#each self_serve as card (card.href)}
        <a class="v2-card card" href={resolve(asInternalPath(card.href))}>
          <card.icon size={17} />
          <div>
            <b>{card.title}</b>
            <p>{card.body}</p>
          </div>
        </a>
      {/each}
    </div>

    {#if data.available}
      <div class="v2-label" style="margin:26px 0 10px">{m.support_help_your_support_tickets()}</div>
      {#if data.tickets.length === 0}
        <EmptyState
          title={m.support_help_no_support_tickets()}
          body={m.support_help_when_you_need_help_with_bottlecrm_open()}
        >
          {#snippet icon()}<LifeBuoy size={21} />{/snippet}
          {#snippet actions()}
            <a class="v2-btn v2-btn-primary" href={resolve('help/new')}
              >{m.support_help_open_a_ticket()}</a
            >
          {/snippet}
        </EmptyState>
      {:else}
        <div class="v2-table-wrap">
          <table class="v2-table">
            <thead>
              <tr>
                <th>{m.support_help_ticket()}</th>
                <th>{m.support_help_category()}</th>
                <th>{m.common_status()}</th>
                <th>{m.support_help_messages()}</th>
                <th class="v2-r">{m.support_help_updated()}</th>
              </tr>
            </thead>
            <tbody>
              {#each data.tickets as ticket (ticket.id)}
                <tr>
                  <td data-m="title">
                    <a class="v2-row-link" href={resolve(`help/${ticket.id}`)}>
                      <span class="v2-table-primary">{ticket.subject}</span>
                      <span class="v2-sub" style="display:block;font-size:11px;margin-top:2px"
                        >{ticket.reference}</span
                      >
                    </a>
                  </td>
                  <td class="v2-muted">{CATEGORY_LABEL[ticket.category] ?? ticket.categoryLabel}</td
                  >
                  <td data-m="tag"
                    ><Pill tone={STATUS_TONE[ticket.status]}
                      >{STATUS_LABEL[ticket.status] ?? ticket.statusLabel}</Pill
                    ></td
                  >
                  <td class="v2-num v2-muted" data-m="hide">{ticket.messageCount}</td>
                  <td class="v2-r v2-muted" data-m="meta">{relativeTime(ticket.lastActivityAt)}</td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      {/if}
    {:else}
      <div class="v2-label" style="margin:26px 0 10px">
        {m.support_help_if_that_did_not_do_it()}
      </div>
      <div class="cards">
        {#each contact as card (card.href)}
          <a
            class="v2-card card"
            href={card.href}
            rel={card.newTab ? 'noreferrer noopener' : undefined}
            target={card.newTab ? '_blank' : undefined}
          >
            <card.icon size={17} />
            <div>
              <b>
                {card.title}{#if card.newTab}<ArrowUpRight size={12} class="ext" />{/if}
              </b>
              <p>{card.body}</p>
            </div>
          </a>
        {/each}
      </div>

      <div class="v2-label" style="margin:26px 0 10px">
        {m.support_help_what_to_include_when_you_write()}
      </div>
      <div class="v2-card" style="padding:16px 18px">
        <p class="lead">
          {m.support_help_four_things_turn_a_two_day_exchange()}
        </p>
        <dl class="facts">
          <dt>{m.support_help_browser()}</dt>
          <dd class="v2-num">{browser}</dd>
          <dt>{m.support_help_window_size()}</dt>
          <dd class="v2-num">{windowSize}</dd>
          <dt>{m.support_help_what_you_expected()}</dt>
          <dd>{m.support_help_the_thing_you_were_trying_to_do()}</dd>
          <dt>{m.support_help_what_happened_instead()}</dt>
          <dd>
            {m.support_help_the_exact_wording_of_any_error_it()}
          </dd>
        </dl>
        <p class="fine">
          {m.support_help_please_do_not_paste_screenshots_containing_an()}
        </p>
      </div>
    {/if}
  </div>
</div>

<style>
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
    gap: 12px;
  }
  .card {
    display: flex;
    gap: 11px;
    align-items: flex-start;
    padding: 15px 16px;
    color: inherit;
    text-decoration: none;
    transition: border-color 0.12s;
  }
  .card:hover {
    border-color: var(--v2-slate);
  }
  .card :global(svg) {
    flex: none;
    margin-top: 1px;
    color: var(--v2-slate);
  }
  .card b {
    display: flex;
    align-items: center;
    gap: 3px;
    font-size: 13.5px;
    font-weight: 600;
  }
  .card :global(.ext) {
    opacity: 0.5;
  }
  .card p {
    margin: 4px 0 0;
    font-size: 12px;
    color: var(--v2-slate);
    line-height: 1.5;
  }

  .lead {
    margin: 0 0 12px;
    font-size: 12.5px;
    color: var(--v2-slate);
  }
  .facts {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 8px 18px;
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
  }
  .facts dt {
    color: var(--v2-slate);
    white-space: nowrap;
  }
  .facts dd {
    margin: 0;
  }
  .fine {
    margin: 14px 0 0;
    padding-top: 12px;
    border-top: 1px solid var(--v2-line);
    font-size: 11.5px;
    color: var(--v2-slate);
    line-height: 1.55;
  }
  @media (max-width: 768px) {
    .facts {
      grid-template-columns: 1fr;
      gap: 2px 0;
    }
    .facts dd {
      margin-bottom: 8px;
    }
  }
</style>
