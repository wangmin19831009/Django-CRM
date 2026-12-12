import { m } from '#lib/paraglide/messages.js';
import { localizedLabels } from '#lib/v2/labels.js';

export const CATEGORY_LABEL = localizedLabels({
  technical: m.support_help_category_technical,
  billing: m.support_help_category_billing,
  account: m.support_help_category_account,
  feature_request: m.support_help_category_feature_request,
  other: m.support_help_category_other
});

export const STATUS_LABEL = localizedLabels({
  open: m.support_help_status_open,
  in_progress: m.support_help_status_in_progress,
  waiting_on_customer: m.support_help_status_waiting_on_customer,
  resolved: m.support_help_status_resolved,
  closed: m.support_help_status_closed
});

export const PRIORITY_LABEL = localizedLabels({
  normal: m.enum_case_priority_normal,
  high: m.enum_case_priority_high,
  urgent: m.enum_case_priority_urgent
});
