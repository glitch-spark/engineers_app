import { stepPayWeekDay, type ShownWeeks } from '../../lib/bidderFilters';
import WeekStepper from '../report/WeekStepper';

/**
 * Pay-week navigator (the app's one week-navigator look, `WeekStepper`): prev / next, "This week" and the label.
 * `shown` is the shown week's first and last report day (the server's days: 1 to 8); null while loading. It steps like
 * the Bidders list (`stepPayWeekDay`): back to the day before the first, forward to the day after the last.
 * `isCurrent` disables next and hides "This week". `loading`: the next week is on its way while the page keeps this one
 * on screen; the buttons keep their focus and ignore clicks until it is in.
 */
export default function WeekNav({
  shown,
  label,
  isCurrent,
  onChange,
  loading = false,
}: {
  shown: ShownWeeks | null;
  label: string | null;
  isCurrent: boolean;
  onChange: (week: string | null) => void;
  loading?: boolean;
}) {
  return (
    <WeekStepper
      label={label ? (
        <>
          {label}
          <span className="hidden font-normal text-muted sm:inline"> · pay week</span>
        </>
      ) : (
        <span className="skeleton inline-block h-4 w-40 animate-pulse align-middle" aria-hidden />
      )}
      canPrev={!!shown}
      canNext={!!shown && !isCurrent}
      onPrev={() => shown && onChange(stepPayWeekDay(shown, -1))}
      onNext={() => shown && onChange(stepPayWeekDay(shown, 1))}
      onThisWeek={shown && !isCurrent ? () => onChange(null) : undefined}
      loading={loading}
    />
  );
}
