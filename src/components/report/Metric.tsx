import type { ReactNode } from 'react';

const fmt = (n: number) => n.toLocaleString('en-US');

export type Tone = 'open' | 'short' | 'done' | 'future';

/** The one status rule for every number on Mine: goal tiles, day rail and the standup line. */
export function metricStatus(done: number, target: number, { closed = false, future = false } = {}): { tone: Tone; text: string } {
  if (!target) return { tone: 'open', text: '' };
  if (future) return { tone: 'future', text: `Target ${fmt(target)}` };
  if (done >= target) return { tone: 'done', text: 'Done ✓' };
  return closed ? { tone: 'short', text: `${fmt(target - done)} short` } : { tone: 'open', text: `${fmt(target - done)} to go` };
}

export const TONE: Record<Tone, { bar: string; text: string; pill: string }> = {
  open: { bar: 'bg-sky-600 dark:bg-sky-500', text: 'text-sky-700 dark:text-sky-400', pill: 'bg-sky-50 text-sky-800 dark:bg-sky-950 dark:text-sky-300' },
  short: { bar: 'bg-amber-500 dark:bg-amber-400', text: 'text-amber-700 dark:text-amber-400', pill: 'bg-amber-50 text-amber-800 dark:bg-amber-950 dark:text-amber-300' },
  done: { bar: 'bg-emerald-600 dark:bg-emerald-500', text: 'text-emerald-700 dark:text-emerald-400', pill: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300' },
  future: { bar: 'bg-zinc-300 dark:bg-zinc-700', text: 'text-zinc-500 dark:text-zinc-400', pill: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400' },
};

/** A number against its target: value, bar and status text. `label` makes the bar a named progressbar; without it the bar is decoration. */
export default function Metric({ label, done, target, closed, future, extra, big }: {
  label?: string; done: number; target: number; closed?: boolean; future?: boolean; extra?: ReactNode; big?: boolean;
}) {
  const s = metricStatus(done, target, { closed, future });
  const ratio = future || !target ? 0 : Math.min(done / target, 1);
  return (
    <div className="min-w-0 space-y-1.5">
      {label && <div className="text-xs text-muted">{label}</div>}
      <div className={`${big ? 'text-2xl' : 'text-lg'} font-semibold tabular-nums text-strong`}>
        {future && target > 0 ? <span className="text-zinc-400 dark:text-zinc-600">—</span> : fmt(done)}
        {target > 0 && <span className="text-sm font-normal text-muted"> / {fmt(target)}</span>}
      </div>
      {target > 0 && (
        <div
          className="h-1.5 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
          {...(label
            ? { role: 'progressbar', 'aria-label': label, 'aria-valuemin': 0, 'aria-valuemax': target, 'aria-valuenow': Math.min(done, target), 'aria-valuetext': `${fmt(done)} of ${fmt(target)}` }
            : { 'aria-hidden': true })}
        >
          <div
            className={`h-full w-full origin-left rounded-full transition-transform duration-300 motion-reduce:transition-none ${TONE[s.tone].bar}`}
            style={{ transform: `scaleX(${ratio})` }}
          />
        </div>
      )}
      <div className="flex min-h-4 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className={TONE[s.tone].text}>{s.text}</span>{extra}
      </div>
    </div>
  );
}

/** The status as a small pill; nothing when there is no text. */
export function StatusPill({ done, target, closed }: { done: number; target: number; closed?: boolean }) {
  const { tone, text } = metricStatus(done, target, { closed });
  return text ? <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${TONE[tone].pill}`}>{text}</span> : null;
}
