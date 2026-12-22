import { useStandupClock } from '../../lib/standup';
import { dayLabel } from '../../lib/week';

export interface RailDay { date: string; done: number; pace: number; interviews: number; missed: boolean }

/** The week's days to pick from, each with self bids done against its catch-up pace. */
export default function DayRail({ days, selected, onSelect }: {
  days: RailDay[];
  selected: string;
  /** Only called for another day than `selected`. */
  onSelect: (date: string) => void;
}) {
  const { today } = useStandupClock();
  return (
    <div role="group" aria-label="Day" className={`grid grid-cols-3 gap-2 ${days.length > 6 ? 'md:grid-cols-7' : 'md:grid-cols-6'}`}>
      {days.map(({ date, done, pace, interviews, missed }) => {
        const on = date === selected;
        const future = date > today;
        const ratio = pace > 0 ? Math.min(done / pace, 1) : 0;
        return (
          <button
            key={date} type="button" aria-pressed={on} onClick={() => { if (!on) onSelect(date); }}
            className={`panel-hover relative flex min-h-20 min-w-0 flex-col gap-1 px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:focus-visible:outline-sky-400 ${
              on ? 'border-sky-600 ring-1 ring-inset ring-sky-600 dark:border-sky-400 dark:ring-sky-400' : ''}`}
          >
            <span className={`text-strong ${on ? 'font-semibold underline underline-offset-4' : 'font-medium'}`}>
              {dayLabel(date)}{date === today && ', today'}
            </span>
            <span className="text-xs tabular-nums text-muted">
              {future ? (pace > 0 ? `target ${pace}` : '') : pace > 0 ? `${done} / ${pace}` : String(done)}
            </span>
            {!future && pace > 0 && (
              <span aria-hidden className="h-1 overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <span
                  className="block h-full w-full origin-left rounded-full bg-sky-600 transition-transform duration-300 motion-reduce:transition-none dark:bg-sky-400"
                  style={{ transform: `scaleX(${ratio})` }}
                />
              </span>
            )}
            {interviews > 0 && <span className="text-xs text-muted">{interviews} {interviews === 1 ? 'interview' : 'interviews'}</span>}
            {missed && (
              <span role="img" aria-label="Standup not posted" className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400" />
            )}
          </button>
        );
      })}
    </div>
  );
}
