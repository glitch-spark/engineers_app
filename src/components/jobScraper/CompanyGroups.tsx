import { useEffect, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import { ChevronDown, ChevronRight } from 'lucide-react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import ConfirmDialog from '../ConfirmDialog';
import { TableStateRow } from '../states';
import { REVIEW_COLS, keepShown } from './ReviewTable';

const GROUP_LIMIT = 100;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

type Rows = (jobs: api.DayJob[]) => ReactNode;

function GroupJobs({ day, filters, count, onIds, onJobs, rows }: {
  day: string; count: number; filters: Record<string, string>; onIds?: (ids: string[]) => void; onJobs?: (jobs: api.DayJob[]) => void; rows: Rows;
}) {
  const { data, error, isLoading, mutate } = useSWR(['job-scraper-day-jobs', day, 'group', JSON.stringify(filters)] as const,
    () => api.listDayJobs(day, { ...filters, limit: String(GROUP_LIMIT) }));
  const idKey = (data?.jobs ?? []).map((j) => j.id).join(',');
  // The parent steps J/K through these ids; collapsing the group takes them back.
  useEffect(() => {
    onIds?.(idKey ? idKey.split(',') : []);
    return () => onIds?.([]);
  }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const loaded = data?.jobs;
  useEffect(() => {
    onJobs?.(loaded ?? []);
    return () => onJobs?.([]);
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  const line = (text: ReactNode) => <tr><td colSpan={REVIEW_COLS} className="px-4 py-2 text-xs text-muted">{text}</td></tr>;
  if (error && !data) return <TableStateRow colSpan={REVIEW_COLS} error={error} errorTitle="Couldn't load this company's jobs" onRetry={() => void mutate()} />;
  if (isLoading) return <TableStateRow colSpan={REVIEW_COLS} loading skeletonRows={2} />;
  return <>{rows(data?.jobs ?? [])}{count > GROUP_LIMIT && line(`Showing ${GROUP_LIMIT} of ${count}`)}</>;
}

/**
 * Companies with many jobs on the day, above the list. `filters` = the list's filters without paging.
 * Each group is a `<tbody>` for the list's own table: a light header row, then `rows(jobs)`;
 * the first group opens on load, and the open group stays listed (with its decided rows) after Skip all empties it.
 */
export default function CompanyGroups({ day, filters, canSkipAll = true, onChanged, onIds, onJobs, rows, onDecided }: {
  day: string; canSkipAll?: boolean; filters: Record<string, string>; onChanged: () => void;
  /** `onIds` reports the expanded group's job ids (display order) for J/K. */
  onIds?: (ids: string[]) => void; rows: Rows;
  /** The expanded group's jobs (for the selection bar's "Open N postings"). */
  onJobs?: (jobs: api.DayJob[]) => void;
  /** Skip all on the open group reports that group's listed job ids (Jobs page: they stay, shown skipped). */
  onDecided?: (ids: string[], status: api.ReviewStatus) => void;
}) {
  const { data } = useSWR(['job-scraper-day-groups', day, JSON.stringify(filters)] as const, () => api.getDayGroups(day, filters));
  const [openKey, setOpenKey] = useState<string | null>(null); // null: the first group is not opened yet
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [skipping, setSkipping] = useState<api.DayGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ src?: api.DayGroup[]; groups: api.DayGroup[] }>({ groups: [] });
  let groups = data?.groups ?? [];
  if (data) {
    if (openKey === null && groups.length) setOpenKey(groups[0].companyKey);
    groups = shown.src === data.groups ? shown.groups : keepShown(shown.groups, data.groups, (g) => g.companyKey, (g) => g.companyKey === openKey);
    if (shown.src !== data.groups) setShown({ src: data.groups, groups });
  }
  if (!groups.length) return null;

  async function skipAll(g: api.DayGroup) {
    if (busy) return;
    setBusy(true);
    try {
      const r = await api.reviewDayJobs(day, { status: 'skipped', filters: { ...filters, companyKey: g.companyKey } });
      notify.success(`${plural(r.updated, 'job')} skipped`);
      if (g.companyKey === openKey) onDecided?.(openIds, 'skipped');
      onChanged();
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(false);
      setSkipping(null);
    }
  }

  const jobs = (g: api.DayGroup) => <GroupJobs day={day} count={g.count} filters={{ ...filters, companyKey: g.companyKey }} onIds={(ids) => { setOpenIds(ids); onIds?.(ids); }} onJobs={onJobs} rows={rows} />;
  const toggle = (g: api.DayGroup) => setOpenKey(openKey === g.companyKey ? '' : g.companyKey);
  const confirm = (
    <ConfirmDialog
      open={skipping !== null}
      title={`Skip every ${skipping?.company ?? ''} job?`}
      body={<p>This skips all {skipping?.count} {skipping?.company} jobs matching the current filters on {day}. You can undo per job.</p>}
      confirmLabel={`Skip ${skipping?.count ?? 0} jobs`}
      tone="default"
      busy={busy}
      onConfirm={() => skipping && skipAll(skipping)}
      onCancel={() => setSkipping(null)}
    />
  );

  return (
    <>
      {groups.map((g) => {
        const isOpen = openKey === g.companyKey;
        return (
          <tbody key={g.companyKey} className="divide-y divide-zinc-100 border-b border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
            <tr className="bg-zinc-50 dark:bg-zinc-900/60">
              <td colSpan={REVIEW_COLS - 1} className="px-4 py-2">
                <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-body" aria-expanded={isOpen} onClick={() => toggle(g)}>
                  {isOpen ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
                  {`${g.company} · ${plural(g.count, 'job')}`}
                </button>
              </td>
              <td className="px-4 py-2 text-right">
                {canSkipAll && g.toReview > 0 && (
                  <button type="button" className="text-sm font-semibold text-muted underline hover:text-body disabled:cursor-not-allowed disabled:opacity-50" disabled={busy}
                    aria-label={`Skip all ${g.company}`} onClick={() => setSkipping(g)}>Skip all {g.toReview}</button>
                )}
              </td>
            </tr>
            {isOpen && jobs(g)}
          </tbody>
        );
      })}
      {confirm}
    </>
  );
}
