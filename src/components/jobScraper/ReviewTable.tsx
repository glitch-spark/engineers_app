import { useState, type ReactNode } from 'react';
import { ExternalLink } from 'lucide-react';
import type { DayJob, ReviewStatus } from '../../api/endpoints';
import Button from '../Button';
import Spinner from '../Spinner';
import { ErrorState, TableStateRow } from '../states';
import { safeHref } from '../../lib/safeHref';
import { monthDay } from '../../lib/week';
import CompanyLine, { ManualTag } from '../jobs/CompanyLine';
import { JobTitle, OpenPostingsButton } from '../jobs/openPostings';
import { DECIDED, jobFit, jobWarning, postedAge } from './reviewFacts';

export const REVIEW_COLS = 5;

export type ReviewRowProps = {
  /** Without these the rows have no checkbox (company group rows). */
  selected?: ReadonlySet<string>; onSelect?: (ids: string[], on: boolean) => void;
  onOpen: (id: string) => void; selectedId: string | null;
  /** The running review (`approved:<id>`, `skipped:<id>`, `new:<id>`, or a bulk key): every Approve / Skip / Undo
   *  waits, and the pressed one spins with an "…ing" label. */
  busy: string | null;
  onReview: (status: ReviewStatus, ids: string[]) => void;
  /** Decided this session: those rows stay listed with this status even after a refresh drops them. */
  decided?: Readonly<Record<string, ReviewStatus>>;
  /** Say whose link each row is ("for Andrew"): the list isn't one person's. */
  showAssignee?: boolean;
  /** A job already on To tailor can be undone here (review leads only; the server refuses reviewers). */
  canUndoApproved?: boolean;
};

/** A link-styled button that can be disabled or busy (`.link` has no disabled look of its own). */
const LINK_BTN = 'link inline-flex items-center gap-1 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress aria-busy:opacity-100';

/** Fresh items in the order shown so far; an item the refresh dropped stays while `stays(it)`; new ones go last. */
export function keepShown<T>(shown: T[], next: T[], key: (t: T) => string, stays: (t: T) => boolean) {
  const fresh = new Map(next.map((t) => [key(t), t]));
  const out = shown.filter((t) => fresh.has(key(t)) || stays(t)).map((t) => fresh.get(key(t)) ?? t);
  const have = new Set(out.map(key));
  return [...out, ...next.filter((t) => !have.has(key(t)))];
}

/** The grey line under a job: applied, duplicate (or a company approved on an earlier day), closed, details state, who added or reviewed it. */
export const jobNotes = (j: DayJob, showAssignee = false) => [
  showAssignee && j.assigneeName && `for ${j.assigneeName}`,
  j.applied && 'Applied', j.possibleDuplicate && 'Possible duplicate',
  j.companyRepeat && `Company approved ${monthDay(j.companyRepeat)}`, j.details === 'closed' && 'Closed',
  j.details === 'failed' && 'Details failed', !j.title && (j.details === 'pending' || j.details === 'fetching') && 'Fetching details',
  j.manual && j.addedBy && `Added by ${j.addedBy}`,
  j.reviewBy && (j.reviewBy.startsWith('duplicate of ') ? j.reviewBy : `by ${j.reviewBy}`),
].filter(Boolean).join(' · ');

/**
 * The Jobs page's review rows: Job · Fit · Posted · Decision. `empty`: what shows when there are none. A row opens its
 * job in the panel through a real button stretched over the row; the title link, checkbox and decision buttons sit
 * above it.
 */
export function ReviewRows({ jobs, selected, onSelect, onOpen, selectedId, busy, onReview, decided = {}, empty, showAssignee = false, canUndoApproved = true }: ReviewRowProps & { jobs: DayJob[]; empty?: ReactNode }) {
  const [shown, setShown] = useState({ src: jobs, rows: jobs });
  let rows = shown.rows;
  if (shown.src !== jobs) {
    rows = keepShown(shown.rows, jobs, (j) => j.id, (j) => !!decided[j.id]);
    setShown({ src: jobs, rows });
  }
  if (!rows.length) return empty ? <tr><td colSpan={REVIEW_COLS} className="px-4 py-6">{empty}</td></tr> : null;
  const working = busy !== null;
  return <>{rows.map((j) => {
    const name = j.title || (j.details === 'pending' ? '(details pending)' : '(no title)');
    const label = j.title || j.url;
    const status = decided[j.id] ?? j.review ?? 'new';
    const warning = jobWarning(j);
    const note = jobNotes(j, showAssignee);
    const pressed = (s: ReviewStatus) => busy === `${s}:${j.id}`;
    const href = safeHref(j.url);
    return (
      // A skipped row is tinted, not faded: its text keeps full contrast and "Skipped" says what happened.
      <tr key={j.id} className={`relative align-top hover:bg-zinc-50 dark:hover:bg-zinc-800/40 ${
        j.id === selectedId ? 'bg-sky-50 dark:bg-sky-950/40' : status === 'skipped' ? 'bg-zinc-50/70 dark:bg-zinc-900/40' : ''}`}>
        <td className="w-8 py-3 pl-4 pr-2">
          {selected && onSelect && <input type="checkbox" className="relative z-10 mt-0.5 h-4 w-4" aria-label={`Select ${label}`} checked={selected.has(j.id)}
            onChange={(e) => onSelect([j.id], e.target.checked)} />}
        </td>
        <td className="px-2 py-3">
          <JobTitle url={j.url} label={name} />{j.manual && <ManualTag />}
          <button type="button" aria-current={j.id === selectedId || undefined} onClick={() => onOpen(j.id)}
            className="mt-0.5 block cursor-pointer break-words text-left text-sm text-body outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-sky-600 dark:focus-visible:after:ring-sky-400">
            <CompanyLine company={j.company} location={j.location} employerHidden={j.employerHidden} />
            <span className="sr-only">, show details</span>
          </button>
          {note && <div className="text-xs text-muted">{note}</div>}
        </td>
        <td className="px-2 py-3 text-sm text-body">
          {jobFit(j)}
          {warning && <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-300">{warning}</div>}
        </td>
        <td className="px-2 py-3 text-sm text-muted">{postedAge(j.postedAt) || '—'}</td>
        <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right text-sm">
          {status === 'new' ? (
            <span className="inline-flex items-center gap-1.5">
              {href && (
                <a className="btn-icon relative z-10" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Open link: ${label}`} title="Open the posting in a new tab">
                  <ExternalLink className="h-4 w-4" aria-hidden />
                </a>
              )}
              <Button variant="outline" size="sm" className="relative z-10" busy={pressed('skipped')} busyLabel="Skipping…" disabled={working}
                aria-label={`Skip ${label}`} onClick={() => onReview('skipped', [j.id])}>Skip</Button>
              <Button variant="success" size="sm" className="relative z-10" busy={pressed('approved')} busyLabel="Approving…" disabled={working}
                aria-label={`Approve ${label}`} onClick={() => onReview('approved', [j.id])}>Approve</Button>
            </span>
          ) : (
            <>
              <span className={DECIDED[status].className}>{DECIDED[status].text}</span>
              {(status !== 'approved' || canUndoApproved) && <button type="button" className={`${LINK_BTN} relative z-10 ml-2 font-semibold`} disabled={working} aria-busy={pressed('new') || undefined}
                aria-label={`Undo ${label}`} onClick={() => onReview('new', [j.id])}>
                {pressed('new') ? <><Spinner size="xs" />Undoing…</> : 'Undo'}
              </button>}
            </>
          )}
        </td>
      </tr>
    );
  })}</>;
}

/** The blue "N selected · …actions… · Clear" bar over a Jobs table. */
export function BulkBar({ count, onClear, urls, children }: {
  count: number; onClear: () => void; children: ReactNode;
  /** The selected jobs' posting URLs (null: none known): adds the bar's primary "Open N postings". */
  urls?: (string | null | undefined)[];
}) {
  return (
    <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-sky-200 bg-sky-50 px-3.5 py-2.5 text-sm dark:border-sky-800 dark:bg-sky-950/40">
      <strong>{count} selected</strong>
      {urls && <OpenPostingsButton urls={urls} />}
      {children}
      <button type="button" className="link ml-auto text-sm" onClick={onClear}>Clear</button>
    </div>
  );
}

/**
 * One table for the company groups (`groups`: `<tbody>`s from CompanyGroups) and the day's list. First load: skeleton
 * rows under the header. A failed load: the error with Retry instead of the rows (never "No jobs match"). `refreshing`:
 * the rows on screen are the previous filter's while the next ones load (dimmed, `aria-busy`).
 */
export default function ReviewTable({ jobs, loading, refreshing = false, error, onRetry, retrying = false, empty, groups, ...rows }: ReviewRowProps & {
  jobs: DayJob[]; loading: boolean; refreshing?: boolean; error?: unknown; onRetry?: () => void; retrying?: boolean;
  /** What the list says when it is empty (it knows whether filters are on). */
  empty?: ReactNode;
  groups?: ReactNode;
}) {
  const { selected, onSelect } = rows;
  const allOn = !!selected && jobs.length > 0 && jobs.every((j) => selected.has(j.id));
  const someOn = !!selected && !allOn && jobs.some((j) => selected.has(j.id));
  if (error) {
    return <div className="panel"><ErrorState compact title="Couldn't load jobs" error={error} onRetry={onRetry} retrying={retrying} /></div>;
  }
  return (
    <div className="table-wrap refresh-region" aria-busy={refreshing || undefined}>
      <table className="w-full min-w-[600px] text-sm">
        <thead className="table-head">
          <tr>
            <th className="w-8 py-2.5 pl-4 pr-2">
              {selected && onSelect && <input type="checkbox" className="h-4 w-4" aria-label="Select all on this page" checked={allOn} disabled={!jobs.length}
                ref={(el) => { if (el) el.indeterminate = someOn; }}
                onChange={(e) => onSelect(jobs.map((j) => j.id), e.target.checked)} />}
            </th>
            <th className="px-2 py-2.5 font-medium">Job</th>
            <th className="px-2 py-2.5 font-medium">Fit</th>
            <th className="w-[70px] px-2 py-2.5 font-medium">Posted</th>
            <th className="py-2.5 pl-2 pr-4 text-right font-medium">Decision</th>
          </tr>
        </thead>
        {groups}
        <tbody className="row-divider">
          {loading && jobs.length === 0
            ? <TableStateRow colSpan={REVIEW_COLS} loading skeletonRows={5} />
            : <ReviewRows jobs={jobs} empty={empty} {...rows} />}
        </tbody>
      </table>
    </div>
  );
}
