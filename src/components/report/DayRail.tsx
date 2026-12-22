import Metric from './Metric';
import { dayLabel } from '../../lib/week';

export interface RailDay { date: string; done: number; pace: number; interviews: number; missed: boolean }

/** The week's days to pick from, each with self bids done against its catch-up pace. */
export default function DayRail({ days, today, selected, onSelect }: {
  days: RailDay[];
  /** `YYYY-MM-DD`: days before it are closed, days after it are still to come. */
  today: string;
  selected: string;
  /** Only called for another day than `selected`. */
  onSelect: (date: string) => void;
}) {
  return (
    <div role="group" aria-label="Day" className={`grid grid-cols-3 gap-2 ${days.length > 6 ? 'md:grid-cols-7' : 'md:grid-cols-6'}`}>
      {days.map(({ date, done, pace, interviews, missed }) => {
        const on = date === selected;
        const [name, ...rest] = dayLabel(date).split(', ');
        return (
          <button
            key={date} type="button" aria-pressed={on} onClick={() => { if (!on) onSelect(date); }}
            className={`panel-hover relative flex min-h-20 min-w-0 flex-col gap-1.5 px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:focus-visible:outline-sky-400 ${
              on ? 'border-sky-600 ring-1 ring-inset ring-sky-600 dark:border-sky-400 dark:ring-sky-400' : ''}`}
          >
            <span className="flex items-center gap-1.5">
              <span className={`text-strong ${on ? 'font-semibold underline underline-offset-4' : 'font-semibold'}`}>{name}</span>
              <span className="text-muted">{rest.join(', ')}</span>
              {date === today && (
                <span className="ml-auto rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-medium text-sky-800 dark:bg-sky-950 dark:text-sky-300">Today</span>
              )}
            </span>
            <Metric
              done={done} target={pace} closed={date < today} future={date > today}
              extra={interviews > 0 && <span className="text-muted">{interviews} {interviews === 1 ? 'interview' : 'interviews'}</span>}
            />
            {missed && (
              <span role="img" aria-label="Standup not posted" className="absolute right-2 top-2 h-2 w-2 rounded-full bg-amber-500 dark:bg-amber-400" />
            )}
          </button>
        );
      })}
    </div>
  );
}
