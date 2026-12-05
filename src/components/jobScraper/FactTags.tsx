import type { JobFacts } from '../../api/endpoints';
import { parseUtc } from '../../lib/jobScraperFilters';

const TAG = 'rounded border px-1.5 py-0.5 text-xs whitespace-nowrap';
const PLAIN = `${TAG} border-zinc-200 dark:border-zinc-700`;
const GOOD = `${TAG} border-emerald-300 text-emerald-700 dark:border-emerald-700 dark:text-emerald-400`;
const WARN = `${TAG} border-amber-300 text-amber-700 dark:border-amber-700 dark:text-amber-400`;

// ISO codes stay as they are ("US"); lowercase regions get a capital ("worldwide" -> "Worldwide").
const place = (l: string) => (l === l.toUpperCase() ? l : l[0].toUpperCase() + l.slice(1));

function postedAgo(postedAt: string, now: Date) {
  const hours = Math.max(0, Math.floor((now.getTime() - parseUtc(postedAt).getTime()) / 3_600_000));
  return hours < 24 ? `posted ${hours} h` : `posted ${Math.floor(hours / 24)} d`;
}

/** The day page's per-job tags: work mode and where, clearance, work authorization, seniority, years, posted age. */
export default function FactTags({ facts, postedAt, now = new Date() }: { facts: JobFacts | null; postedAt: string | null; now?: Date }) {
  const tags: [string, string][] = [];
  if (facts) {
    if (facts.workMode === 'remote') tags.push([GOOD, `Remote · ${facts.locations.map(place).join(', ') || 'not stated'}`]);
    else if (facts.workMode === 'hybrid') tags.push([PLAIN, 'Hybrid']);
    else if (facts.workMode === 'onsite') tags.push([PLAIN, 'On-site']);
    if (facts.clearance === 'required') tags.push([WARN, 'Clearance req.']);
    if (facts.workAuth === 'no_sponsorship') tags.push([WARN, 'No sponsorship']);
    if (facts.workAuth === 'citizens_only') tags.push([WARN, 'Citizens only']);
    if (facts.seniority) tags.push([PLAIN, place(facts.seniority)]);
    if (facts.minYears) tags.push([PLAIN, `${facts.minYears}+ yrs`]);
  }
  if (postedAt) tags.push([PLAIN, postedAgo(postedAt, now)]);
  return (
    <ul className="flex flex-wrap gap-1">
      {tags.map(([cls, text]) => <li key={text} className={cls}>{text}</li>)}
    </ul>
  );
}
