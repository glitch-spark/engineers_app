import { useStandupClock } from '../../lib/standup';
import { dayLabel } from '../../lib/week';

/** The days to pick from, each with a short note under its date ("Posted", "3 of 4 posted"; "" for none). */
export default function DayStrip({ days, selected, onSelect }: {
  days: { date: string; note: string }[];
  selected: string;
  /** Only called for another day than `selected`. */
  onSelect: (date: string) => void;
}) {
  const { today } = useStandupClock();
  return (
    <div role="group" aria-label="Day" className={`grid grid-cols-3 gap-2 ${days.length > 6 ? 'md:grid-cols-7' : 'md:grid-cols-6'}`}>
      {days.map(({ date, note }) => {
        const on = date === selected;
        return (
          <button
            key={date} type="button" aria-pressed={on} onClick={() => { if (!on) onSelect(date); }}
            className={`panel-hover flex min-h-16 min-w-0 flex-col gap-0.5 px-3 py-2 text-left text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 dark:focus-visible:outline-sky-400 ${
              on ? 'border-sky-600 ring-1 ring-inset ring-sky-600 dark:border-sky-400 dark:ring-sky-400' : ''}`}
          >
            <span className={`text-strong ${on ? 'font-semibold underline underline-offset-4' : 'font-medium'}`}>
              {dayLabel(date)}{date === today && ', today'}
            </span>
            {note && <span className="text-xs text-muted">{note}</span>}
          </button>
        );
      })}
    </div>
  );
}
