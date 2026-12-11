import { useId } from 'react';
import { ZONE_OPTIONS, zoneAbbrev, type ZoneChoice } from '../../lib/interviewTimezone';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';

/** Time zone picker for the interview pages (Local, Eastern, Central, Mountain, Pacific). On phones the "Time zone"
 *  label is only read out (the select shows the zone), so the row fits. */
export default function ZoneSelect() {
  const id = useId();
  const { choice, tz, setChoice } = useInterviewTimezone();
  const abbrev = zoneAbbrev(new Date(), tz);
  return (
    <div className="flex min-w-0 items-center gap-1.5 text-sm">
      <label htmlFor={id} className="sr-only whitespace-nowrap text-xs text-muted sm:not-sr-only">Time zone</label>
      <span className="select-wrapper w-auto min-w-0">
        <select
          id={id}
          className="select focus-ring w-auto max-w-full pr-8"
          value={choice}
          onChange={(e) => setChoice(e.target.value as ZoneChoice)}
        >
          {ZONE_OPTIONS.map((o) => (
            <option key={o.value} value={o.value}>
              {o.value === 'local' && abbrev ? `${o.label} (${abbrev})` : o.label}
            </option>
          ))}
        </select>
      </span>
    </div>
  );
}
