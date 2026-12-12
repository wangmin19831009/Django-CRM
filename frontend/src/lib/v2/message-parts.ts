// Use private-use characters so ordinary punctuation in a translation stays text.
export function messageParts<K extends string>(
  render: (markers: Record<K, string>) => string,
  ...slots: K[]
): (string | { slot: K })[] {
  const markers = Object.fromEntries(slots.map((slot) => [slot, `\uE000${slot}\uE001`])) as Record<
    K,
    string
  >;
  const byMarker = new Map(slots.map((slot) => [markers[slot], slot]));
  return render(markers)
    .split(/(\uE000\w+\uE001)/)
    .filter(Boolean)
    .map((text) => {
      const slot = byMarker.get(text);
      return slot === undefined ? text : { slot };
    });
}
