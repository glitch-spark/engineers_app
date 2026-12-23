import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { noteLines } from '../../lib/bullets';
import { mondayOf } from '../../lib/week';
import { BulletList } from '../BulletField';
import { InlineError } from '../states';

/** How many bullets show before "Show n more". */
const FIRST = 5;

function NoteRow({ name, text }: { name: string; text: string }) {
  const [all, setAll] = useState(false);
  const lines = noteLines(text);
  if (!lines.length) return null;
  const rest = lines.length - FIRST;
  return (
    <div className="flex flex-wrap items-start gap-2 px-1 py-2 text-sm text-body">
      <span className="w-4 shrink-0" />
      <span className="w-32 shrink-0 font-semibold text-strong">{name}</span>
      <div className="min-w-0 max-w-prose flex-1 basis-52">
        <BulletList label={name} text={(all ? lines : lines.slice(0, FIRST)).join('\n')} />
        {rest > 0 && (
          <button type="button" className="link-inline min-h-[24px] text-xs" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? 'Show less' : `Show ${rest} more`}<span className="sr-only"> {name.toLowerCase()}</span>
          </button>
        )}
      </div>
    </div>
  );
}

/**
 * The person's goals for the week, the last row of Home's Today, under its list (read-only: Plans no longer edits
 * them). Text only: no box, and not in the day's count. Left out when nothing is written, so no empty row or list. The cache is Plans' (`PLAN_KEYS`), so a
 * save there shows here.
 */
export default function HomeNotes({ userId, day, today }: { userId?: string; day: string; today: string }) {
  const monday = mondayOf(day);
  const week = useSWR(['week-plan', monday, userId ?? 'me'], () => api.getWeekPlan(monday, userId, today));

  return (
    <>
      {week.data && <NoteRow key={`week-${monday}`} name="Goals this week" text={week.data.recapNotes ?? ''} />}
      {week.error && !week.data && (
        <div className="px-1 py-2">
          <InlineError title={`Couldn't load ${userId ? 'their' : 'your'} goals`} error={week.error} onRetry={() => void week.mutate()} retrying={week.isValidating} />
        </div>
      )}
    </>
  );
}
