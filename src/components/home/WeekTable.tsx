import { Link } from 'react-router-dom';
import type { DashboardRoutineRow, DashboardWeek } from '../../api/endpoints';
import { formatInZone, parseServerTime } from '../../lib/interviewTimezone';
import { stageLabel } from '../../lib/stageBadge';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { dayDate, weekdayShort } from '../../lib/week';

type RoutineDay = DashboardRoutineRow['days'][number];
/** What a day's cell shows, what it is called for a screen reader, and its colour. */
export function dayCell(d: RoutineDay): [string, string, string] {
  switch (d.state) {
    case 'done': return ['✓', 'done', 'font-bold text-emerald-700 dark:text-emerald-400'];
    case 'missed': return ['✗', 'missed', 'font-bold text-red-700 dark:text-red-400'];
    case 'short':
      return d.target
        ? [`${d.value ?? 0} / ${d.target}`, `${d.value ?? 0} of ${d.target}, short of the target`, 'font-semibold text-amber-700 dark:text-amber-300']
        : [`${d.value ?? 0}`, `${d.value ?? 0}, short of the target`, 'font-semibold text-amber-700 dark:text-amber-300'];
    case 'today': return ['·', 'today, not done yet', 'text-muted'];
    case 'future': return ['', 'still to come', ''];
    default: return ['—', 'not planned', 'text-zinc-300 dark:text-zinc-600'];
  }
}


type BidDay = NonNullable<DashboardWeek['bids']['byDay']>[number];

/** A round's status in words and its badge colour (status colours only). `unmarked`: still `scheduled` on a day before today. */
const STATUS: Record<string, [string, string]> = {
  scheduled: ['scheduled', 'badge-info'],
  unmarked: ['not marked', 'badge-warning'],
  waiting: ['completed', 'badge-neutral'],
  followed_up: ['completed · followed up', 'badge-neutral'],
  passed: ['passed', 'badge-success'],
  rejected: ['rejected', 'badge-danger'],
  no_answer: ['no answer', 'badge-neutral'],
  canceled: ['canceled', 'badge-neutral'],
};
type Round = NonNullable<DashboardWeek['interviews']['rounds']>[number];
/** A round's status in words and colour on the day it is listed. */
const statusOf = (r: Round, today: string) => STATUS[r.status === 'scheduled' && r.date < today ? 'unmarked' : r.status] ?? [r.status, 'badge-neutral'];
const UNDER = 'font-semibold text-amber-700 dark:text-amber-300';
const REACHED = 'font-semibold text-emerald-700 dark:text-emerald-400';
const TH = 'px-2 py-1.5 text-right text-micro font-medium text-muted first:pl-0 first:text-left';
/** The row names stay in view when the week scrolls sideways on a phone (opaque, over the scrolled cells). */
const PIN = 'sticky left-0 z-10 bg-white dark:bg-zinc-950';
const TD = 'whitespace-nowrap px-2 py-1.5 text-right tabular-nums';
const ROW = 'border-t border-zinc-100 dark:border-zinc-800';
const num = (n: number | null | undefined) => (n == null ? '–' : n.toLocaleString('en-US'));

/**
 * Home's This week, read-only, Mon–Sat with Week and Planned: bids (total, self, bidder; a day still to come shows
 * its target, the catch-up pace), the interviews of each day as a small calendar coloured by status, and the daily
 * to-dos (older weeks only). Below md it is a list of days instead (a table that wide would scroll sideways). Nothing
 * without days (an older server); a row shows what the server sent.
 */
export default function WeekTable({ week, today }: { week: DashboardWeek; today: string }) {
  const { tz } = useInterviewTimezone();
  const phone = useMediaQuery('(max-width: 767px)');
  const { bids, interviews } = week;
  const routines = week.routines.rows ?? [];
  const dates = (bids.byDay ?? routines[0]?.days ?? []).map((d) => d.date);
  if (!dates.length) return null;
  const clock = (at: string) => formatInZone(parseServerTime(at), tz, { hour: 'numeric', minute: '2-digit' });
  const who = (r: Round) => (r.who === 'self' ? 'self' : `caller${r.callerName ? ` ${r.callerName}` : ''}`);
  // the legend names only the colours this week uses
  const used = [...new Set((interviews.rounds ?? []).map((r) => statusOf(r, today)[0]))];
  const legend = used.length > 0 && (
    <ul aria-label="Interview colours" className="mt-2 flex flex-wrap gap-1.5">
      {Object.values(STATUS).filter(([word]) => used.includes(word)).map(([word, color]) => <li key={word} className={color}>{word}</li>)}
    </ul>
  );
  /** "2 of 3" daily to-dos done on a day (the ones planned for it), or '' with none. */
  const todosOn = (date: string) => {
    const planned = routines.map((r) => r.days.find((d) => d.date === date)).filter((d) => d && !['none', 'future'].includes(d.state));
    return planned.length ? `${planned.filter((d) => d?.state === 'done').length} of ${planned.length}` : '';
  };
  if (phone) {
    return (
      <>
        <ul aria-label="This week" className="mt-2 divide-y divide-zinc-100 dark:divide-zinc-800">
          {dates.map((date) => {
            const d = bids.byDay?.find((x) => x.date === date);
            const ahead = date > today;
            const tone = !d?.target ? 'font-semibold text-strong' : d.done < d.target ? UNDER : REACHED;
            return (
              <li key={date} aria-current={date === today ? 'date' : undefined} className={`py-2.5 text-sm ${date === today ? '-mx-4 bg-zinc-50 px-4 dark:bg-zinc-900' : ''}`}>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="font-semibold text-strong">{weekdayShort(date)} {dayDate(date).getDate()}{date === today && ' · today'}</span>
                  {d && (ahead
                    ? <span className="text-xs text-muted">{d.target ? `${num(d.target)} planned` : 'no target'}</span>
                    : <span className="tabular-nums"><b className={tone}>{num(d.done)}</b>{d.target ? <span className="text-xs text-muted"> / {num(d.target)} bids</span> : <span className="text-xs text-muted"> bids</span>}</span>)}
                </div>
                {d && !ahead && d.self !== undefined && <div className="text-xs text-muted">self {num(d.self)} · bidder {num(d.bidder)}</div>}
                {/* an older week's daily to-dos, as the table's rows: how many of the day's were done */}
                {!ahead && todosOn(date) && <div className="text-xs text-muted">to-dos {todosOn(date)}</div>}
                {interviews.rounds?.filter((r) => r.date === date).map((r) => {
                  const [word, color] = statusOf(r, today);
                  return (
                    <div key={`${r.interviewId}:${r.at}`} className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <Link to={`/interviews?panel=${r.interviewId}`} className={`font-semibold text-strong ${r.status === 'canceled' ? 'line-through' : 'hover:underline'}`}>{r.companyName || 'Untitled company'}</Link>
                      <span className="text-muted">{clock(r.at)} · {stageLabel(r.stage)} · {who(r)}</span>
                      <span className={`ml-auto ${color}`}>{word}</span>
                    </div>
                  );
                })}
              </li>
            );
          })}
        </ul>
        <p className="mt-2 text-xs text-muted">
          Week <b className="font-semibold text-body">{num(bids.week?.total ?? bids.total)}</b>{(bids.week ? bids.week.target : bids.target) ? ` of ${num(bids.week ? bids.week.target : bids.target)} bids` : ' bids'}
          {' · '}<b className="font-semibold text-body">{num(interviews.done)}</b>{interviews.target ? ` of ${num(interviews.target)}` : ''} interviews
        </p>
        {legend}
      </>
    );
  }

  const now = (date: string) => (date === today ? 'bg-zinc-50 dark:bg-zinc-900' : '');
  /** A number against its target, under it said in words too. */
  const cell = (key: string, n: number | undefined, target: number | null | undefined, reached: string, more = '') => {
    const tone = n == null || !target ? '' : n < target ? UNDER : reached;
    return (
      <td key={key} className={`${TD} ${tone} ${more}`}>
        {num(n)}{tone === UNDER && <span className="sr-only">, under target</span>}
      </td>
    );
  };
  const bidsRow = (label: string, of: (d: BidDay) => number | undefined, total: number, target: number | null | undefined, minor: boolean) => (
    <tr className={minor ? 'text-xs text-muted' : ROW}>
      <th scope="row" className={`py-1.5 text-left ${PIN} ${minor ? 'pl-4 font-normal' : 'font-semibold text-strong'}`}>{label}</th>
      {dates.map((date) => {
        const d = bids.byDay?.find((x) => x.date === date);
        // a day still to come: its target (the pace it would need), muted; nothing on the self and bidder rows
        if (date > today) {
          return <td key={date} className={`${TD} text-xs text-muted ${now(date)}`}>{!minor && d?.target ? <>{num(d.target)}<span className="sr-only"> planned</span></> : ''}</td>;
        }
        return cell(date, d && of(d), minor ? null : d?.target, REACHED, now(date));
      })}
      {cell('week', total, minor ? null : target, 'font-semibold')}
      <td className={TD}>{num(target)}</td>
    </tr>
  );

  return (
    <>
      {/* The week scrolls inside its own box on a phone (positioned, so its screen-reader-only words stay inside it),
          reachable with the keyboard (Modern Web Guidance responsive-table). */}
      <div className="relative overflow-x-auto" role="region" aria-label="This week, scrolls sideways" tabIndex={0}>
        <table aria-label="This week" className="mt-2 w-full min-w-[46rem] border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className={`${TH} ${PIN}`}><span className="sr-only">Row</span></th>
              {dates.map((date) => (
                <th key={date} scope="col" className={`${TH} ${now(date)}`}>
                  {weekdayShort(date)} {dayDate(date).getDate()}{date === today && ' · today'}
                </th>
              ))}
              <th scope="col" className={TH}>Week</th>
              <th scope="col" className={TH}>Planned</th>
            </tr>
          </thead>
          <tbody>
            {bidsRow('Bids', (d) => d.done, bids.week?.total ?? bids.total, bids.week ? bids.week.target : bids.target, false)}
            {bidsRow('self', (d) => d.self, bids.week?.self ?? bids.self, bids.week?.selfTarget, true)}
            {bidsRow('bidder', (d) => d.bidder, bids.week?.bidder ?? bids.bidder, bids.week?.bidderTarget, true)}
            <tr className={`${ROW} align-top`}>
              <th scope="row" className={`py-1.5 text-left font-semibold text-strong ${PIN}`}>
                Interviews
                <div className="text-xs font-normal text-muted">self {interviews.self} · caller {interviews.caller}</div>
              </th>
              {dates.map((date) => {
                const list = interviews.rounds?.filter((r) => r.date === date);
                return (
                  // Right-aligned like the day headers and the numbers above (a dash sits under them); the cards
                  // keep their text left-aligned.
                  <td key={date} className={`min-w-[7.5rem] px-2 py-1.5 text-right ${now(date)}`}>
                    {list && !list.length && <span className="text-muted">–</span>}
                    {list?.map((r) => {
                      const [word, color] = statusOf(r, today);
                      return (
                        // the badge colours, as a small card: a block of three lines, left-aligned
                        <div key={`${r.interviewId}:${r.at}`} className={`${color} mb-1 block px-1.5 py-1 text-left text-micro leading-tight`}>
                          <Link to={`/interviews?panel=${r.interviewId}`} className={`block text-xs font-bold ${r.status === 'canceled' ? 'line-through' : 'hover:underline'}`}>{r.companyName || 'Untitled company'}</Link>
                          {clock(r.at)} · {stageLabel(r.stage)}
                          {' · '}{who(r)}
                          <span className="block font-semibold">{word}</span>
                        </div>
                      );
                    })}
                  </td>
                );
              })}
              {cell('week', interviews.done, interviews.target, 'font-semibold')}
              <td className={TD}>{num(interviews.target || null)}</td>
            </tr>
          </tbody>
          {routines.length > 0 && (
            <tbody>
              <tr>
                <th scope="rowgroup" colSpan={dates.length + 3} className="bg-zinc-50 px-2 py-1 text-left text-micro font-semibold uppercase tracking-wider text-muted dark:bg-zinc-900">
                  Daily to-dos
                </th>
              </tr>
              {routines.map((row) => (
                <tr key={row.id} className={ROW}>
                  <th scope="row" className={`max-w-[12rem] break-words py-1.5 pr-2 text-left font-normal text-body ${PIN}`}>{row.text}</th>
                  {row.days.map((d) => {
                    const [text, name, color] = dayCell(d);
                    return <td key={d.date} aria-label={`${weekdayShort(d.date)}: ${name}`} className={`${TD} ${color} ${now(d.date)}`}>{text}</td>;
                  })}
                  <td className={TD}>{row.doneDays}</td>
                  <td className={TD}>{row.totalDays}</td>
                </tr>
              ))}
            </tbody>
          )}
        </table>
      </div>
      {legend}
    </>
  );
}
