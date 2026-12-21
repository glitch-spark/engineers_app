import { useState } from 'react';
import { Link } from 'react-router-dom';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { WeekPlan } from '../../api/endpoints';
import { noteLines } from '../../lib/bullets';
import { isSunday } from '../../lib/standup';
import { addDays, dayLabel, mondayOf } from '../../lib/week';
import { BulletList } from '../BulletField';
import { InlineError } from '../states';

/** How many bullets show before "Show n more". */
const FIRST = 5;

function NoteRow({ name, text, from, edit }: { name: string; text: string; from?: string; edit?: boolean }) {
  const [all, setAll] = useState(false);
  const lines = noteLines(text);
  if (!lines.length) return null;
  const rest = lines.length - FIRST;
  return (
    <li className="flex flex-wrap items-start gap-2 px-1 py-2 text-sm text-body">
      <span className="w-4 shrink-0" />
      <span className="w-24 shrink-0 font-semibold text-strong">{name}</span>
      <div className="min-w-0 max-w-prose flex-1 basis-52">
        <BulletList label={name} text={(all ? lines : lines.slice(0, FIRST)).join('\n')} />
        {rest > 0 && (
          <button type="button" className="link-inline min-h-[24px] text-xs" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show less' : `Show ${rest} more`}<span className="sr-only"> {name.toLowerCase()}</span>
          </button>
        )}
        {from && <p className="mt-0.5 text-xs text-muted">{from}</p>}
      </div>
      {edit && <Link to="/plans" className="link-inline ml-auto min-h-[24px] min-w-[24px] text-xs">Edit<span className="sr-only"> {name.toLowerCase()}</span></Link>}
    </li>
  );
}

const lastPosted = (week: WeekPlan, before: string) => week.days.filter((d) => d.submitted && d.date < before).at(-1)?.date;

/**
 * What the person wrote on Plans, as the last rows of Home's day list (user, 2026-12-21): the "Next working day" of
 * their last standup before `day` (this week's or last week's), and the notes on the week. Text only: no box, and not
 * in the day's count. A row with nothing written is left out. The caches are Plans' (`PLAN_KEYS`), so a save there
 * shows here.
 */
export default function HomeNotes({ userId, day, today }: { userId?: string; day: string; today: string }) {
  const monday = mondayOf(day);
  const who = userId ?? 'me';
  const week = useSWR(['week-plan', monday, who], () => api.getWeekPlan(monday, userId, today));
  // A Sunday isn't a working day: the last standup's "next" is Monday's.
  const posted = week.data && lastPosted(week.data, day);
  const standup = useSWR(week.data && !isSunday(day) ? ['home-day', 'last-standup', day, who, posted ?? ''] : null, async () => {
    const date = posted ?? lastPosted(await api.getWeekPlan(addDays(monday, -7), userId, today), day);
    return date ? api.getDayPlan(date, userId) : null;
  }, { revalidateOnFocus: false });

  const failed = week.error && !week.data ? week : standup.error && !standup.data ? standup : null;
  return (
    <>
      {standup.data && (
        <NoteRow
          key={`plan-${day}`} name={day === today ? 'Plan for today' : 'Plan for the day'} text={standup.data.next ?? ''}
          from={`From ${userId ? 'their' : 'your'} standup on ${dayLabel(standup.data.date)}`}
        />
      )}
      {week.data && <NoteRow key={`week-${monday}`} name="Week notes" text={week.data.recapNotes ?? ''} edit={!userId} />}
      {failed && (
        <li className="px-1 py-2">
          <InlineError title={`Couldn't load ${userId ? 'their' : 'your'} notes`} error={failed.error} onRetry={() => void failed.mutate()} retrying={failed.isValidating} />
        </li>
      )}
    </>
  );
}
