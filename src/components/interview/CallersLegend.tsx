import { useCallers } from '../../lib/useCallers';
import { CALLER_DOT, UNASSIGNED_CHIP } from '../../lib/callerColors';

/** Caller interviews (List and Calendar): each caller's colour. Its line is held while the callers load, so the list
 *  or calendar below doesn't jump down when the legend arrives. */
export default function CallersLegend() {
  const { callers, isLoading } = useCallers();
  return (
    <div className="flex min-h-5 flex-wrap items-center justify-between gap-2">
      {isLoading ? (
        // Clipped, not wrapped: on a phone the placeholder bars are wider than the row and must not widen the page.
        <div className="flex min-w-0 items-center gap-4 overflow-hidden" aria-hidden="true">
          {[20, 16, 24, 14].map((w) => <span key={w} className="skeleton h-3 animate-pulse" style={{ width: `${w * 4}px` }} />)}
        </div>
      ) : (
        <ul className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs" aria-label="Caller colours">
          {callers.map((c) => (
            <li key={c._id} className="flex min-w-0 items-center gap-1.5">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${CALLER_DOT[c.color] ?? 'bg-zinc-400'}`} aria-hidden />
              <span className="break-words">{c.name}</span>
            </li>
          ))}
          <li className="flex items-center gap-1.5">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full border ${UNASSIGNED_CHIP}`} aria-hidden />
            No caller yet
          </li>
        </ul>
      )}
    </div>
  );
}
