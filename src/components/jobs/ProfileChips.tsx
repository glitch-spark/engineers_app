import type { JobProfileItem } from '../../api/endpoints';
import { capChips, chipText, chipTone, type ChipTone } from '../../lib/jobsChips';

const TONE: Record<ChipTone, string> = {
  fixed: 'bg-sky-100 text-sky-800 dark:bg-sky-900/40 dark:text-sky-200',
  tailored: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200',
  tailoring: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200',
  todo: 'bg-orange-100 text-orange-800 dark:bg-orange-900/40 dark:text-orange-200',
  applied: 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200',
  muted: 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400',
};

/** Up to 3 profile chips plus "+N more". */
export default function ProfileChips({ profiles, minMatch }: { profiles: JobProfileItem[]; minMatch: number }) {
  const { shown, more } = capChips(profiles);
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((p) => <span key={p.accountId} className={`rounded-full px-2 py-0.5 text-xs ${TONE[chipTone(p)]}`}>{chipText(p, minMatch)}</span>)}
      {more > 0 && <span className="rounded-full px-2 py-0.5 text-xs text-muted">+{more} more</span>}
    </span>
  );
}
