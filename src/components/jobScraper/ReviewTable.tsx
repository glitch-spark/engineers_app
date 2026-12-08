import type { ReactNode } from 'react';
import type { DayJob, ReviewStatus } from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import { APPROVE_SM, DECIDED, SKIP_SM, jobFit, jobWarning, postedAge } from './reviewFacts';

export const REVIEW_COLS = 5;

export type ReviewRowProps = {
  /** Without these the rows have no checkbox (company group rows). */
  selected?: ReadonlySet<string>; onSelect?: (ids: string[], on: boolean) => void;
  onOpen: (id: string) => void; selectedId: string | null; busy: boolean;
  onReview: (status: ReviewStatus, ids: string[]) => void;
};

const notes = (j: DayJob) => [
  j.applied && 'Applied', j.possibleDuplicate && 'Possible duplicate', j.details === 'closed' && 'Closed',
  j.details === 'failed' && 'Details failed', (j.details === 'pending' || j.details === 'fetching') && 'Fetching details',
  j.manual && j.addedBy && `Added by ${j.addedBy}`,
  j.reviewBy && (j.reviewBy.startsWith('duplicate of ') ? j.reviewBy : `by ${j.reviewBy}`),
].filter(Boolean).join(' · ');

/** The Jobs page's review rows: Job · Fit · Posted · Decision. */
export function ReviewRows({ jobs, selected, onSelect, onOpen, selectedId, busy, onReview }: ReviewRowProps & { jobs: DayJob[] }) {
  return <>{jobs.map((j) => {
    const name = j.title || (j.details === 'pending' ? '(details pending)' : '(no title)');
    const status = j.review ?? 'new';
    const warning = jobWarning(j);
    const note = notes(j);
    return (
      <tr key={j.id} className={`cursor-pointer align-top ${j.id === selectedId ? 'bg-sky-50 dark:bg-sky-950/40' : ''} ${status === 'skipped' ? 'opacity-60' : ''}`}
        onClick={(e) => { if (!(e.target as HTMLElement).closest('a,button,input,select,textarea,label')) onOpen(j.id); }}>
        <td className="w-8 py-3 pl-4 pr-2">
          {selected && onSelect && <input type="checkbox" className="mt-0.5 h-4 w-4" aria-label={`Select ${j.title || j.url}`} checked={selected.has(j.id)}
            onChange={(e) => onSelect([j.id], e.target.checked)} />}
        </td>
        <td className="px-2 py-3">
          <button type="button" className="text-left font-semibold text-strong hover:underline" onClick={() => onOpen(j.id)}>{name}</button>
          <div className="mt-0.5 text-[13px] text-body">{[j.company, j.location].filter(Boolean).join(' · ')}</div>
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
              <button type="button" className={SKIP_SM} disabled={busy} onClick={() => onReview('skipped', [j.id])}>Skip</button>
              <button type="button" className={APPROVE_SM} disabled={busy} onClick={() => onReview('approved', [j.id])}>Approve</button>
            </span>
          ) : (
            <>
              <span className={DECIDED[status].className}>{DECIDED[status].text}</span>
              <button type="button" className="link ml-2 font-semibold" disabled={busy} onClick={() => onReview('new', [j.id])}>Undo</button>
            </>
          )}
        </td>
      </tr>
    );
  })}</>;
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
          {jobs.length === 0
            ? <tr><td colSpan={REVIEW_COLS} className="p-6 text-sm text-muted">No jobs match these filters.</td></tr>
            : <ReviewRows jobs={jobs} {...rows} />}
        </tbody>
      </table>
    </div>
  );
}
