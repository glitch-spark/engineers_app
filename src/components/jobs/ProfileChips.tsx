import type { JobProfileItem } from '../../api/endpoints';
import { TONE_CLASS, capChips, chipText, chipTone } from '../../lib/jobsChips';

/** Up to 3 profile chips plus "+N more". A pickable chip sits above a row's stretched "show details" button. */
export default function ProfileChips({ profiles, minMatch, onPick }: { profiles: JobProfileItem[]; minMatch: number; onPick?: (accountId: string) => void }) {
  const { shown, more } = capChips(profiles);
  return (
    <span className="flex flex-wrap gap-1">
      {shown.map((p) => {
        const cls = `rounded-md px-1.5 py-0.5 text-xs ${TONE_CLASS[chipTone(p)]}`;
        return onPick
          ? <button key={p.accountId} type="button" className={`${cls} relative z-10 hover:underline`} title="Open this job at this profile" onClick={() => onPick(p.accountId)}>{chipText(p, minMatch)}</button>
          : <span key={p.accountId} className={cls}>{chipText(p, minMatch)}</span>;
      })}
      {more > 0 && <span className="px-1.5 py-0.5 text-xs text-muted">+{more} more</span>}
    </span>
  );
}
