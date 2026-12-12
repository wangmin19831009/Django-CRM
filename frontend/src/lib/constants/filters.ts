import { m } from '#lib/paraglide/messages.js';
/**
 * Filter option constants for list pages
 * @module lib/constants/filters
 */

type Option = { value: string; label: string };

function option(value: string, label: () => string): Option {
  return {
    value,
    get label() {
      return label();
    }
  };
}

export const LEAD_STATUSES: Option[] = [
  option('ALL', m.filters_all_statuses),
  option('ASSIGNED', m.enum_lead_status_assigned),
  option('IN_PROCESS', m.filters_in_process),
  option('CONVERTED', m.enum_lead_status_converted),
  option('RECYCLED', m.enum_lead_status_recycled),
  option('CLOSED', m.enum_lead_status_closed)
];

export const LEAD_RATINGS: Option[] = [
  option('ALL', m.filters_all_ratings),
  option('HOT', m.filters_hot),
  option('WARM', m.filters_warm),
  option('COLD', m.filters_cold)
];

export const CASE_STATUSES: Option[] = [
  option('ALL', m.filters_all_statuses),
  option('New', m.enum_case_status_new),
  option('Assigned', m.enum_case_status_assigned),
  option('Pending', m.enum_case_status_pending),
  option('Closed', m.enum_case_status_closed),
  option('Rejected', m.enum_case_status_rejected),
  option('Duplicate', m.enum_case_status_duplicate)
];

export const CASE_TYPES: Option[] = [
  option('', m.filters_select_type),
  option('Question', m.enum_case_type_question),
  option('Incident', m.enum_case_type_incident),
  option('Problem', m.enum_case_type_problem)
];

export const PRIORITIES: Option[] = [
  option('ALL', m.filters_all_priorities),
  option('High', m.enum_case_priority_high),
  option('Medium', m.enum_task_priority_medium),
  option('Low', m.enum_case_priority_low)
];

export const TASK_STATUSES: Option[] = [
  option('ALL', m.filters_all_statuses),
  option('New', m.enum_case_status_new),
  option('In Progress', m.enum_task_status_in_progress),
  option('Completed', m.enum_task_status_completed)
];

export const OPPORTUNITY_TYPES: Option[] = [
  option('', m.filters_select_type),
  option('NEW_BUSINESS', m.enum_opportunity_type_new_business),
  option('EXISTING_BUSINESS', m.enum_opportunity_type_existing_business),
  option('RENEWAL', m.enum_opportunity_type_renewal),
  option('UPSELL', m.enum_opportunity_type_upsell),
  option('CROSS_SELL', m.enum_opportunity_type_cross_sell)
];

const currencyNames: Record<string, () => string> = {
  USD: m.settings_organization_currency_dollar,
  EUR: m.settings_organization_currency_euro,
  GBP: m.settings_organization_currency_pound,
  INR: m.settings_organization_currency_rupee,
  CAD: m.settings_organization_currency_dollar,
  AUD: m.settings_organization_currency_dollar,
  JPY: m.settings_organization_currency_yen,
  CNY: m.settings_organization_currency_yuan,
  CHF: m.settings_organization_currency_franc,
  SGD: m.settings_organization_currency_dollar,
  AED: m.settings_organization_currency_dirham,
  BRL: m.settings_organization_currency_real,
  MXN: m.settings_organization_currency_peso,
  ZAR: m.settings_organization_currency_rand
};

export function currencyName(code: string): string {
  return currencyNames[code]?.() ?? code;
}

export const CURRENCY_CODES: Option[] = [
  option('', m.filters_select_currency),
  ...Object.keys(currencyNames).map((code) =>
    option(code, () => m.filters_currency_option({ code, name: currencyName(code) }))
  )
];

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  INR: '₹',
  CAD: 'CA$',
  AUD: 'A$',
  JPY: '¥',
  CNY: '¥',
  CHF: 'CHF',
  SGD: 'S$',
  AED: 'د.إ',
  BRL: 'R$',
  MXN: 'MX$',
  ZAR: 'R'
};
