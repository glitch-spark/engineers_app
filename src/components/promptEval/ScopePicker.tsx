import { useId, useMemo } from 'react';
import type { EvalJobDescription, EvalRole } from '../../api/endpoints';
import { formatUsd } from '../../lib/modelCost';

export type ScopeKey = '5' | '25' | 'all' | 'custom';

/**
 * Round-robin across roles in library order: the first posting of every role, then the second of every role, and
 * so on, until `count`. A small scope therefore still spans several roles instead of five postings of one role.
 */
export function roundRobinIds(jds: EvalJobDescription[], roles: EvalRole[], count: number): string[] {
  const byRole = new Map<EvalRole, EvalJobDescription[]>();
  for (const jd of jds) byRole.set(jd.role, [...(byRole.get(jd.role) ?? []), jd]);
  const order = roles.filter((r) => byRole.has(r));
  const out: string[] = [];
  for (let depth = 0; out.length < count; depth++) {
    let added = false;
    for (const role of order) {
      const jd = byRole.get(role)?.[depth];
      if (!jd) continue;
      out.push(jd._id);
      added = true;
      if (out.length >= count) break;
    }
    if (!added) break;
  }
  return out;
}

/**
 * Scope presets with the price of each, given the per-JD cost of the chosen resume + judge models. `perJdCost` is null
 * when a model's price is unknown; the options then show the count only. `librarySize` is undefined until the library
 * has loaded (the presets depend on it). Native radios in the shared segmented track: one Tab stop, arrow keys move.
 */
export default function ScopePicker({
  value,
  onChange,
  librarySize,
  perJdCost,
}: {
  value: ScopeKey;
  onChange: (key: ScopeKey) => void;
  librarySize: number | undefined;
  perJdCost: number | null;
}) {
  const name = useId();
  const options = useMemo(() => {
    if (librarySize == null) return [];
    const sizes: { key: ScopeKey; count: number | null; label: string }[] = [];
    if (librarySize > 5) sizes.push({ key: '5', count: 5, label: '5 JDs' });
    if (librarySize > 25) sizes.push({ key: '25', count: 25, label: '25 JDs' });
    sizes.push({ key: 'all', count: librarySize, label: `All ${librarySize}` });
    sizes.push({ key: 'custom', count: null, label: 'Custom' });
    return sizes;
  }, [librarySize]);

  return (
    <fieldset className="min-w-0">
      <legend className="form-label mb-1">Scope</legend>
      {librarySize == null ? (
        <div aria-hidden="true" className="h-8 w-72 max-w-full animate-pulse rounded-lg skeleton" />
      ) : (
        <div className="segmented flex-wrap">
          {options.map((o) => {
            const on = value === o.key;
            const price = o.count == null || perJdCost == null ? null : perJdCost * o.count;
            return (
              <label
                key={o.key}
                className={`segmented-btn relative cursor-pointer [&:has(:focus-visible)]:ring-2 [&:has(:focus-visible)]:ring-sky-600 dark:[&:has(:focus-visible)]:ring-sky-400 ${
                  on ? 'segmented-btn-active' : ''
                }`}
              >
                <input type="radio" name={name} value={o.key} checked={on} onChange={() => onChange(o.key)} className="sr-only" />
                {o.label}
                {price != null && <span className="tabular-nums text-zinc-600 dark:text-zinc-400">· ~{formatUsd(price)}</span>}
              </label>
            );
          })}
        </div>
      )}
      <p className="hint mt-1">
        Presets take one posting per role, then a second per role, and so on. Prices are catalog estimates for the models picked above; real spend has run about two thirds of that, and cached rows cost nothing.
      </p>
    </fieldset>
  );
}
