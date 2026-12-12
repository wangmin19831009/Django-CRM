import { m } from '#lib/paraglide/messages.js';
/**
 * Every menu the shell draws, as data. Icons are lucide export names; the
 * components map them to the imported components. A module's items vanish
 * when it is switched off, and the server refuses its routes regardless.
 */
import { MODULE_KEYS, isOn, type ModuleRow } from '#lib/v2/modules.js';
import { t } from '#lib/terminology.js';

type NavItem = { href: string; label: string; icon: string; count?: string; exact?: boolean };

/** Sidebar item for each module, with the group it sits in. */
function moduleItemsByKey(): Record<
  string,
  { group: string; item: NavItem & { termKey?: string } }
> {
  return {
    deals: {
      group: 'Sell',
      item: {
        href: '/pipeline',
        label: m.nav_pipeline(),
        icon: 'Columns3',
        count: 'pipeline',
        termKey: 'opportunity.plural'
      }
    },
    leads: {
      group: 'Sell',
      item: {
        href: '/leads',
        label: m.nav_leads(),
        icon: 'Target',
        count: 'leads',
        termKey: 'lead.plural'
      }
    },
    goals: { group: 'Sell', item: { href: '/goals', label: m.nav_goals(), icon: 'Trophy' } },
    tasks: {
      group: 'Serve',
      item: { href: '/tasks', label: m.nav_tasks(), icon: 'CircleCheck', count: 'tasks' }
    },
    projects: {
      group: 'Serve',
      item: { href: '/projects', label: m.nav_projects(), icon: 'Briefcase' }
    },
    tickets: {
      group: 'Serve',
      item: { href: '/tickets', label: m.nav_tickets(), icon: 'LifeBuoy', count: 'tickets' }
    },
    knowledge_base: {
      group: 'Serve',
      item: { href: '/solutions', label: m.nav_knowledge_base(), icon: 'BookOpen' }
    },
    documents: {
      group: 'Serve',
      item: { href: '/documents', label: m.nav_documents(), icon: 'FileText' }
    },
    invoices: {
      group: 'Bill',
      item: {
        href: '/invoices',
        label: m.nav_invoices(),
        icon: 'Receipt',
        count: 'invoices',
        termKey: 'invoice.plural'
      }
    },
    timesheet: {
      group: 'Bill',
      item: { href: '/timesheet', label: m.nav_timesheet(), icon: 'Clock' }
    }
  };
}

/**
 * Module keys in the org's order: the rows' order, then any key the list
 * does not carry. A null list is the default order.
 */
function orderedKeys(modules: ModuleRow[] | null | undefined): string[] {
  const fromRows = Array.isArray(modules) ? modules.map((m) => m.key) : [];
  const known = fromRows.filter((k) => MODULE_KEYS.includes(k));
  return [...known, ...MODULE_KEYS.filter((k) => !known.includes(k))];
}

/** The sidebar's groups, without the Objects group. */
export function sidebarGroups(
  modules: ModuleRow[] | null | undefined,
  {
    isAdmin = false,
    terminology = undefined
  }: { isAdmin?: boolean; terminology?: Record<string, string> | null } = {}
): { label: string; items: NavItem[] }[] {
  const keys = orderedKeys(modules).filter((k) => isOn(modules, k));
  const byKey = moduleItemsByKey();
  const moduleItems = (group: string) =>
    keys
      .map((k) => byKey[k])
      .filter((m) => m.group === group)
      .map((m) => m.item);

  const groups = [
    {
      label: m.nav_sell(),
      items: [
        { href: '/', label: m.nav_today(), icon: 'Sun', exact: true },
        ...moduleItems('Sell'),
        {
          href: '/accounts',
          label: m.nav_accounts(),
          icon: 'Building2',
          termKey: 'account.plural'
        },
        { href: '/contacts', label: m.nav_contacts(), icon: 'Users', termKey: 'contact.plural' }
      ]
    },
    { label: m.nav_serve(), items: moduleItems('Serve') },
    { label: m.nav_bill(), items: moduleItems('Bill') },
    {
      label: m.nav_run(),
      items: [
        { href: '/team', label: m.nav_team_and_access(), icon: 'UserCog', admin: true },
        { href: '/settings', label: m.nav_settings(), icon: 'SlidersHorizontal' }
      ]
    }
  ];

  return groups
    .map((group) => ({
      label: group.label,
      items: group.items
        .filter((item) => isAdmin || !('admin' in item && item.admin))
        .map((item) => {
          const row: NavItem & { termKey?: string; admin?: boolean } = item;
          const { termKey, admin: _admin, ...rest } = row;
          return termKey ? { ...rest, label: t(terminology, termKey, rest.label) } : rest;
        })
    }))
    .filter((group) => group.items.length > 0);
}

/** Tab bar candidates after Today, in priority order. */
function tabCandidates() {
  return [
    {
      key: 'deals',
      href: '/pipeline',
      label: m.nav_pipeline(),
      icon: 'Columns3',
      termKey: 'opportunity.plural'
    },
    { key: 'tickets', href: '/tickets', label: m.nav_tickets(), icon: 'LifeBuoy' },
    {
      key: 'invoices',
      href: '/invoices',
      label: m.nav_invoices(),
      icon: 'Receipt',
      termKey: 'invoice.plural'
    },
    { key: 'leads', href: '/leads', label: m.nav_leads(), icon: 'Target', termKey: 'lead.plural' },
    { key: 'tasks', href: '/tasks', label: m.nav_tasks(), icon: 'CircleCheck' }
  ];
}

/** Today, then the first three candidates that are on. */
export function tabBar(
  modules: ModuleRow[] | null | undefined,
  terminology?: Record<string, string> | null | undefined
): NavItem[] {
  const rest = tabCandidates()
    .filter((c) => isOn(modules, c.key))
    .slice(0, 3)
    .map(({ href, label, icon, termKey }) => ({
      href,
      label: termKey ? t(terminology, termKey, label) : label,
      icon
    }));
  return [{ href: '/', label: m.nav_today(), icon: 'Sun', exact: true }, ...rest];
}

function fabCandidates() {
  return [
    { key: 'deals', href: '/pipeline/new', label: m.nav_new_deal(), icon: 'Plus' },
    { key: 'tickets', href: '/tickets/new', label: m.nav_new_ticket(), icon: 'Plus' },
    { key: 'leads', href: '/leads/new', label: m.nav_new_lead(), icon: 'Plus' },
    { key: 'tasks', href: '/tasks/new', label: m.nav_new_task(), icon: 'Plus' }
  ];
}

/** The floating button: the first candidate whose module is on, or null. */
export function fabAction(
  modules: ModuleRow[] | null | undefined
): { href: string; label: string; icon: string } | null {
  const hit = fabCandidates().find((c) => isOn(modules, c.key));
  return hit ? { href: hit.href, label: hit.label, icon: hit.icon } : null;
}

/** The palette's actions before anything is typed. */
export function paletteActions(modules: ModuleRow[] | null | undefined) {
  const all = [
    {
      module: 'deals',
      id: 'act-deal',
      title: m.nav_new_deal(),
      meta: m.nav_pipeline(),
      href: '/pipeline/new',
      icon: 'Plus'
    },
    {
      module: null,
      id: 'act-today',
      title: m.nav_go_to_today(),
      meta: '',
      href: '/',
      icon: 'Columns3'
    },
    {
      module: 'tasks',
      id: 'act-tasks',
      title: m.nav_go_to_tasks(),
      meta: '',
      href: '/tasks',
      icon: 'Columns3'
    },
    {
      module: 'invoices',
      id: 'act-invoices',
      title: m.nav_go_to_invoices(),
      meta: '',
      href: '/invoices',
      icon: 'Receipt'
    }
  ];
  return all
    .filter((a) => !a.module || isOn(modules, a.module))
    .map(({ module: _m, ...a }) => ({ kind: 'Actions', ...a }));
}

export function searchPlaceholder(modules: ModuleRow[] | null | undefined): string {
  const words = [
    isOn(modules, 'deals') && m.nav_search_deals(),
    m.nav_search_accounts(),
    m.nav_search_people(),
    isOn(modules, 'tickets') && m.nav_search_tickets(),
    isOn(modules, 'invoices') && m.nav_search_invoices()
  ].filter(Boolean);
  return m.nav_search_placeholder({ items: words.join(m.nav_separator()) });
}

export function noHitsText(query: string, modules: ModuleRow[] | null | undefined): string {
  const deals = isOn(modules, 'deals');
  const invoices = isOn(modules, 'invoices');
  if (deals && invoices) return m.nav_no_hits_all({ query });
  if (deals) return m.nav_no_hits_deals({ query });
  if (invoices) return m.nav_no_hits_invoices({ query });
  return m.nav_no_hits({ query });
}
