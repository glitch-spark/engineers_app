import type { JobProfileItem } from '../../api/endpoints';
import { capChips, chipText, chipTone, type ChipTone } from '../../lib/jobsChips';

// Quiet chips: light tint, no border; applied keeps the green "✓ … applied" cue.
const TONE: Record<ChipTone, string> = {
  fixed: 'bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300',
  tailored: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  tailoring: 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300',
  todo: 'bg-orange-50 text-orange-700 dark:bg-orange-950/40 dark:text-orange-300',
  applied: 'bg-emerald-50 font-semibold text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300',
  muted: 'bg-zinc-50 text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400',
};

/** Up to 3 profile chips plus "+N more". */
export default function ProfileChips({ profiles, minMatch }: { profiles: JobProfileItem[]; minMatch: number }) {
  const { shown, more } = capChips(profiles);
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((p) => <span key={p.accountId} className={`rounded-md px-1.5 py-0.5 text-xs ${TONE[chipTone(p)]}`}>{chipText(p, minMatch)}</span>)}
      {more > 0 && <span className="px-1.5 py-0.5 text-xs text-muted">+{more} more</span>}
    </span>
  );
}
