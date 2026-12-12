import { m } from '#lib/paraglide/messages.js';
import { localizedLabels } from '#lib/v2/labels.js';

export const numberDatePartLabel = localizedLabels({
  NONE: m.settings_organization_number_date_none,
  YEAR: m.settings_organization_number_date_year,
  MONTH: m.settings_organization_number_date_month,
  DAY: m.settings_organization_number_date_day
});

export function reminderLabel(minutes: number | null | undefined): string {
  return minutes
    ? m.settings_organization_reminder_minutes({ count: minutes })
    : m.settings_organization_off();
}

const currencyName = localizedLabels({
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
});

export function currencyLabel(code: string) {
  const name = currencyName[code];
  return name ? m.settings_organization_currency_display({ code, name }) : undefined;
}
