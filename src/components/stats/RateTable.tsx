import type { RateCell, RateGroup } from '../../api/endpoints';

const one = (v: number) => v.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const ENOUGH_BIDS = 30; // as the backend's MIN_MATURED: this many bids is enough, they just haven't matured yet

/** A rate cell's text: the rate, "in play" (enough bids, none matured enough yet) or "too few". */
export function RateText({ c }: { c: RateCell }) {
  if (!c.tooFew && c.per100 != null) return <>{one(c.per100)}</>;
  return c.bids >= ENOUGH_BIDS ? <span className="text-muted">in play</span> : <>too few</>;
}

/** Above a card's tables when the whole period is too young to compare: offer last month instead. */
export function NoMaturedNote({ days, onShowLastMonth }: { days: number; onShowLastMonth?: () => void }) {
  return (
    <p className="mt-2 text-sm text-muted">
      {`None of these bids have had ${days} days to get an interview yet, so there's nothing to compare. `}
      {onShowLastMonth && <button type="button" className="link underline" onClick={onShowLastMonth}>Show last month</button>}
    </p>
  );
}

/** True when some bids exist but none has matured, you or team. */
export const noneMatured = (groups: RateGroup[]) =>
  groups.some((g) => g.you.bids + g.team.bids > 0) && groups.every((g) => g.you.matured + g.team.matured === 0);

const EXPECTED_MIN = 3; // as the backend grades: below 3 expected interviews, a gap is chance

/** Up (green) / down (red) when "You" is >= 1.5x / <= 0.5x the team rate, both sides have enough bids and the team
 * rate would give 3+ interviews on your matured bids. */
function verdict(you: RateCell, team: RateCell): 'up' | 'down' | null {
  if (you.tooFew || team.tooFew || you.per100 == null || !team.per100) return null;
  if ((you.matured * team.per100) / 100 < EXPECTED_MIN) return null;
  if (you.per100 >= 1.5 * team.per100) return 'up';
  if (you.per100 <= 0.5 * team.per100) return 'down';
  return null;
}
const TONE = { up: 'font-medium text-emerald-700 dark:text-emerald-400', down: 'font-medium text-red-700 dark:text-red-400' };

/** "You" with the verdict as a glyph and words, not colour alone. */
function YouCell({ you, team }: { you: RateCell; team: RateCell }) {
  const v = verdict(you, team);
  return (
    <td className={`whitespace-nowrap py-1 pr-3 text-right tabular-nums ${v ? TONE[v] : ''}`}>
      {v && (
        <>
          <span aria-hidden className="mr-1 text-micro">{v === 'up' ? '▲' : '▼'}</span>
          <span className="sr-only">{v === 'up' ? 'Clearly above the team: ' : 'Clearly below the team: '}</span>
        </>
      )}
      <RateText c={you} />
    </td>
  );
}

/** One small table of interviews per 100 matured bids by group, you vs the team. `team`: the scope is the team, so
 * "you" equals "team" and one Team column shows it. */
export default function RateTable({ title, caption, rows, team }: { title: string; caption?: string; rows: RateGroup[]; team?: boolean }) {
  return (
    <div>
      <h4 className="text-sm font-medium">{title}</h4>
      {caption && <p className="text-xs text-muted">{caption}</p>}
      <div className="mt-1 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="table-head">
            <tr>
              <th scope="col" className="py-1.5 pl-1 pr-3 font-medium">Group</th>
              <th scope="col" className="py-1.5 pr-3 text-right font-medium">{team ? 'Team bids' : 'Your bids'}</th>
              {!team && <th scope="col" className="py-1.5 pr-3 text-right font-medium">You</th>}
              <th scope="col" className="py-1.5 pr-1 text-right font-medium">Team</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((g) => (
              <tr key={g.label} className="border-t border-zinc-200 dark:border-zinc-800">
                <td className="py-1 pr-3">{g.label}</td>
                <td className="py-1 pr-3 text-right tabular-nums">{g.you.bids}</td>
                {!team && <YouCell you={g.you} team={g.team} />}
                <td className="whitespace-nowrap py-1 pr-1 text-right tabular-nums"><RateText c={g.team} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
