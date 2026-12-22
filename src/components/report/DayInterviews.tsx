import { Link } from 'react-router-dom';
import type { TodayInterview } from '../../api/endpoints';
import { stageLabel } from '../../lib/stageBadge';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import TodayRound, { asNeedsInput, roundKey, roundState } from '../home/TodayRound';
import { useNeedsInputActions } from '../interview/useNeedsInputActions';

/** The day's rounds that ended with no answer yet: they hold back the standup. */
export const unanswered = (rounds: TodayInterview[], now: number) => rounds.filter((iv) => roundState(iv, now) === 'unmarked');

/** Where the answers of a round waiting on its owner sit; the standup moves focus there when it can't be posted. */
export const roundGroupId = (iv: TodayInterview) => `round-${roundKey(iv)}`;

/**
 * The day's interviews on the standup card; the owner answers an ended round in place. `now` is the standup's own clock,
 * so both agree on which rounds wait. `describedBy`: why the rounds that wait must be answered (a refused post).
 */
export default function DayInterviews({ rounds, readOnly, onSaved, now, describedBy }: {
  rounds: TodayInterview[]; readOnly: boolean; onSaved: () => void; now: number; describedBy?: string;
}) {
  const { tz } = useInterviewTimezone();
  const { dialog, outcomeButtons } = useNeedsInputActions(onSaved);
  if (!rounds.length) return null;
  const waiting = unanswered(rounds, now).length;

  return (
    <div>
      <div className="flex items-center gap-2">
        <h3 id="day-interviews-title" className="text-sm font-semibold text-strong">Interviews</h3>
        {waiting > 0 && <span className="badge-warning">{waiting} to update</span>}
      </div>
      <ul aria-labelledby="day-interviews-title" className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {rounds.map((iv) => (
          <TodayRound key={roundKey(iv)} iv={iv} now={now} tz={tz}>
            {!readOnly && roundState(iv, now) === 'unmarked' && (
              <div
                id={roundGroupId(iv)} role="group" aria-describedby={describedBy} aria-label={`How did it go? ${iv.companyName || 'Untitled company'} ${stageLabel(iv.stage)}`}
                className="mt-1.5 flex flex-wrap gap-2"
              >
                {/* an old round with no id of its own can't be answered from here: the Interviews page handles it */}
                {iv.roundId
                  ? outcomeButtons(asNeedsInput(iv))
                  : <Link to={`/interviews?panel=${iv.interviewId}`} className="link text-xs">Answer on the Interviews page</Link>}
              </div>
            )}
          </TodayRound>
        ))}
      </ul>
      {dialog}
    </div>
  );
}
