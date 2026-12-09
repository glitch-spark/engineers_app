import { useState, type ReactNode } from 'react';
import type { DayJob, ReviewStatus } from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import { safeHref } from '../../lib/safeHref';
import CompanyLine, { ManualTag } from '../jobs/CompanyLine';
import { JobTitle, OpenPostingsButton } from '../jobs/openPostings';
import { APPROVE_SM, DECIDED, SKIP_SM, jobFit, jobWarning, postedAge } from './reviewFacts';

export const REVIEW_COLS = 5;

export type ReviewRowProps = {
  /** Without these the rows have no checkbox (company group rows). */
  selected?: ReadonlySet<string>; onSelect?: (ids: string[], on: boolean) => void;
  onOpen: (id: string) => void; selectedId: string | null; busy: boolean;
  onReview: (status: ReviewStatus, ids: string[]) => void;
  /** Decided this session: those rows stay listed with this status even after a refresh drops them. */
  decided?: Readonly<Record<string, ReviewStatus>>;
};

/** Fresh items in the order shown so far; an item the refresh dropped stays while `stays(it)`; new ones go last. */
export function keepShown<T>(shown: T[], next: T[], key: (t: T) => string, stays: (t: T) => boolean) {
  const fresh = new Map(next.map((t) => [key(t), t]));
  const out = shown.filter((t) => fresh.has(key(t)) || stays(t)).map((t) => fresh.get(key(t)) ?? t);
  const have = new Set(out.map(key));
  return [...out, ...next.filter((t) => !have.has(key(t)))];
}

/** The grey line under a job: applied, duplicate, closed, details state, who added or reviewed it. */
export const jobNotes = (j: DayJob) => [
  j.applied && 'Applied', j.possibleDuplicate && 'Possible duplicate', j.details === 'closed' && 'Closed',
  j.details === 'failed' && 'Details failed', !j.title && (j.details === 'pending' || j.details === 'fetching') && 'Fetching details',
  j.manual && j.addedBy && `Added by ${j.addedBy}`,
  j.reviewBy && (j.reviewBy.startsWith('duplicate of ') ? j.reviewBy : `by ${j.reviewBy}`),
].filter(Boolean).join(' · ');

/** The Jobs page's review rows: Job · Fit · Posted · Decision. `empty`: the row shown when there are none. */
export function ReviewRows({ jobs, selected, onSelect, onOpen, selectedId, busy, onReview, decided = {}, empty }: ReviewRowProps & { jobs: DayJob[]; empty?: string }) {
  const [shown, setShown] = useState({ src: jobs, rows: jobs });
  let rows = shown.rows;
  if (shown.src !== jobs) {
    rows = keepShown(shown.rows, jobs, (j) => j.id, (j) => !!decided[j.id]);
    setShown({ src: jobs, rows });
  }
  if (!rows.length) return empty ? <tr><td colSpan={REVIEW_COLS} className="p-6 text-sm text-muted">{empty}</td></tr> : null;
  return <>{rows.map((j) => {
    const name = j.title || (j.details === 'pending' ? '(details pending)' : '(no title)');
    const label = j.title || j.url;
    const status = decided[j.id] ?? j.review ?? 'new';
    const warning = jobWarning(j);
    const note = jobNotes(j);
    return (
      <tr key={j.id} tabIndex={0} className={`group cursor-pointer align-top ${j.id === selectedId ? 'bg-sky-50 dark:bg-sky-950/40' : ''} ${status === 'skipped' ? 'opacity-60' : ''}`}
        onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button,input,select,textarea,label')) onOpen(j.id); }}
        onKeyDown={(e) => { if (e.key === 'Enter' && e.target === e.currentTarget) onOpen(j.id); }}>
        <td className="w-8 py-3 pl-4 pr-2">
          {selected && onSelect && <input type="checkbox" className="mt-0.5 h-4 w-4" aria-label={`Select ${label}`} checked={selected.has(j.id)}
            onChange={(e) => onSelect([j.id], e.target.checked)} />}
        </td>
        <td className="px-2 py-3">
          <JobTitle url={j.url} label={name} />{j.manual && <ManualTag />}
          <div className="mt-0.5 text-[13px] text-body"><CompanyLine company={j.company} location={j.location} employerHidden={j.employerHidden} /></div>
          {note && <div className="text-xs text-muted">{note}</div>}
        </td>
        <td className="px-2 py-3 text-[13px] text-body">
          {jobFit(j)}
          {warning && <div className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">{warning}</div>}
        </td>
        <td className="px-2 py-3 text-[13px] text-muted">{postedAge(j.postedAt) || '—'}</td>
        <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right text-[13px]">
          {status === 'new' ? (
            <span className="inline-flex gap-1.5">
              <a className={SKIP_SM} href={safeHref(j.url)} target="_blank" rel="noopener noreferrer" aria-label={`Open link: ${label}`}>Open link ↗</a>
              <button type="button" className={SKIP_SM} disabled={busy} aria-label={`Skip ${label}`} onClick={() => onReview('skipped', [j.id])}>Skip</button>
              <button type="button" className={APPROVE_SM} disabled={busy} aria-label={`Approve ${label}`} onClick={() => onReview('approved', [j.id])}>Approve</button>
            </span>
          ) : (
            <>
              <span className={DECIDED[status].className}>{DECIDED[status].text}</span>
              <button type="button" className="link ml-2 font-semibold" disabled={busy} aria-label={`Undo ${label}`} onClick={() => onReview('new', [j.id])}>Undo</button>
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
      <button type="button" className="ml-auto text-[13px] text-body hover:underline" onClick={onClear}>Clear</button>
    </div>
  );
}

/** One table for the company groups (`groups`: `<tbody>`s from CompanyGroups) and the day's list. */
export default function ReviewTable({ jobs, loading, error, groups, ...rows }: ReviewRowProps & {
  jobs: DayJob[]; loading: boolean; error?: string; groups?: ReactNode;
}) {
  const { selected, onSelect } = rows;
  const allOn = !!selected && jobs.length > 0 && jobs.every((j) => selected.has(j.id));
  if (loading && jobs.length === 0) return <LoadingSpinner className="p-6" text="Loading..." />;
  return (
    <div className="panel overflow-x-auto">
      {error && <p role="alert" className="p-6 text-sm text-red-700 dark:text-red-400">Couldn't load jobs: {error}</p>}
      <table className="w-full min-w-[680px] text-sm">
        <thead>
          <tr className="border-b border-zinc-200 text-left text-xs font-semibold text-muted dark:border-zinc-700">
            <th className="w-8 py-2.5 pl-4 pr-2">
              {selected && onSelect && <input type="checkbox" className="h-4 w-4" aria-label="Select all on this page" checked={allOn} disabled={!jobs.length}
                onChange={(e) => onSelect(jobs.map((j) => j.id), e.target.checked)} />}
            </th>
            <th className="px-2 py-2.5">Job</th>
            <th className="px-2 py-2.5">Fit</th>
            <th className="w-[70px] px-2 py-2.5">Posted</th>
            <th className="w-[190px] py-2.5 pl-2 pr-4 text-right">Decision</th>
          </tr>
        </thead>
        {groups}
        <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
          <ReviewRows jobs={jobs} empty="No jobs match these filters." {...rows} />
        </tbody>
      </table>
    </div>
  );
}
