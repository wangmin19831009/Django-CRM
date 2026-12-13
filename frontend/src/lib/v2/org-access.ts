export function isOrgAccessCode(code: unknown): code is 'subscription_inactive' | 'org_inactive' {
  return code === 'subscription_inactive' || code === 'org_inactive';
}
