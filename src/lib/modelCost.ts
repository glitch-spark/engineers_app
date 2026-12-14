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
 * Plain text on purpose: a native <select> option shows nothing else, in every browser.
 */
export function modelOptionLabel(o: { label: string; tag?: string; estCostUsd: number | null }): string {
  const cost = o.estCostUsd == null ? 'cost n/a' : `~${formatUsd(o.estCostUsd)}/run`;
  return [o.label, o.tag, cost].filter(Boolean).join(' · ');
}
