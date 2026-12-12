// Preserve enumerable string maps but resolve labels in the current request,
// never while the server initializes a shared module.
export function localizedLabels(messages: Record<string, () => string>): Record<string, string> {
  const labels = Object.create(null) as Record<string, string>;
  for (const [key, get] of Object.entries(messages)) {
    Object.defineProperty(labels, key, { enumerable: true, get });
  }
  return labels;
}
