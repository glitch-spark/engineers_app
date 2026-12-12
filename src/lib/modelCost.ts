/** "$0.04", "<$0.01", or "free". Costs here are LLM spend, so sub-cent amounts matter. */
export function formatUsd(amount: number | null | undefined): string {
  if (amount == null) return 'cost n/a';
  if (amount === 0) return 'free';
  if (amount < 0.001) return '<$0.001';
  if (amount < 0.01) return `$${amount.toFixed(3)}`;
  return `$${amount.toFixed(2)}`;
}

/**
 * The text of one model in a dropdown: name, short tag, estimated cost of a run ("Sonnet 5.5 · Best value · ~$0.06/run").
 * Plain text on purpose: a native <select> option shows nothing else, in every browser. `compact` leaves the tag out
 * for narrow screens, where a closed select clips its text and the price must not be what gets cut.
 */
export function modelOptionLabel(o: { label: string; tag?: string; estCostUsd: number | null }, compact = false): string {
  const cost = o.estCostUsd == null ? 'cost n/a' : `~${formatUsd(o.estCostUsd)}/run`;
  return [o.label, compact ? '' : o.tag, cost].filter(Boolean).join(' · ');
}

/** "$2" or "$0.10": a provider's list price per million tokens (no sub-cent rounding). */
export function formatPricePerM(amount: number): string {
  return `$${Number.isInteger(amount) ? amount : amount.toFixed(2)}`;
}

/** "6,000": a token count read by people. */
export function formatTokens(count: number): string {
  return count.toLocaleString('en-US');
}
