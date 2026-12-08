import { useEffect, useState, type ReactNode } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import ConfirmDialog from '../ConfirmDialog';
import { JobsTable, type ExtraColumn } from './JobsTable';
import { REVIEW_COLS, keepShown } from './ReviewTable';

const GROUP_LIMIT = 100;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

type Rows = (jobs: api.DayJob[]) => ReactNode;

function GroupJobs({ day, filters, count, extraColumns, onOpen, selectedId, onIds, rows }: {
  day: string; count: number; filters: Record<string, string>; extraColumns: ExtraColumn<api.DayJob>[];
  onOpen?: (id: string) => void; selectedId?: string | null; onIds?: (ids: string[]) => void; rows?: Rows;
}) {
  const { data, error, isLoading } = useSWR(['job-scraper-day-jobs', day, 'group', JSON.stringify(filters)] as const,
    () => api.listDayJobs(day, { ...filters, limit: String(GROUP_LIMIT) }));
  const idKey = (data?.jobs ?? []).map((j) => j.id).join(',');
  // The parent steps J/K through these ids; collapsing the group takes them back.
  useEffect(() => {
    onIds?.(idKey ? idKey.split(',') : []);
    return () => onIds?.([]);
  }, [idKey]); // eslint-disable-line react-hooks/exhaustive-deps
  if (rows) {
    const line = (text: ReactNode) => <tr><td colSpan={REVIEW_COLS} className="px-4 py-2 text-xs text-muted">{text}</td></tr>;
    if (error) return line(<span role="alert" className="text-red-700 dark:text-red-400">Couldn't load jobs: {error instanceof Error ? error.message : String(error)}</span>);
    if (isLoading) return line('Loading...');
    return <>{rows(data?.jobs ?? [])}{count > GROUP_LIMIT && line(`Showing ${GROUP_LIMIT} of ${count}`)}</>;
  }
  return (
    <>
      <JobsTable jobs={data?.jobs ?? []} loading={isLoading} error={error instanceof Error ? error.message : undefined} extraColumns={extraColumns}
        onOpen={onOpen} selectedId={selectedId} />
      {count > GROUP_LIMIT && <p className="px-3 py-2 text-xs text-muted">Showing {GROUP_LIMIT} of {count}</p>}
    </>
  );
}

/**
 * Companies with many jobs on the day, above the list. `filters` = the list's filters without paging.
 * With `rows` (the Jobs page) each group is a `<tbody>` for the list's own table: a light header row, then `rows(jobs)`;
 * the first group opens on load, and the open group stays listed (with its decided rows) after Skip all empties it.
 */
export default function CompanyGroups({ day, filters, extraColumns = [], canSkipAll = true, onChanged, onOpen, selectedId, onIds, rows, onDecided }: {
  day: string; canSkipAll?: boolean; filters: Record<string, string>; extraColumns?: ExtraColumn<api.DayJob>[]; onChanged: () => void;
  /** Open a job in the review panel; `onIds` reports the expanded group's job ids (display order) for J/K. */
  onOpen?: (id: string) => void; selectedId?: string | null; onIds?: (ids: string[]) => void; rows?: Rows;
  /** Skip all on the open group reports that group's listed job ids (Jobs page: they stay, shown skipped). */
  onDecided?: (ids: string[], status: api.ReviewStatus) => void;
}) {
  const { data } = useSWR(['job-scraper-day-groups', day, JSON.stringify(filters)] as const, () => api.getDayGroups(day, filters));
  const [openKey, setOpenKey] = useState<string | null>(rows ? null : ''); // null: the first group is not opened yet
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [skipping, setSkipping] = useState<api.DayGroup | null>(null);
  const [busy, setBusy] = useState(false);
  const [shown, setShown] = useState<{ src?: api.DayGroup[]; groups: api.DayGroup[] }>({ groups: [] });
  let groups = data?.groups ?? [];
  if (rows && data) {
    if (openKey === null && groups.length) setOpenKey(groups[0].companyKey);
    groups = shown.src === data.groups ? shown.groups : keepShown(shown.groups, data.groups, (g) => g.companyKey, (g) => g.companyKey === openKey);
    if (shown.src !== data.groups) setShown({ src: data.groups, groups });
  }
  if (!groups.length) return null;

  async function skipAll(g: api.DayGroup) {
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

  const jobs = (g: api.DayGroup) => <GroupJobs day={day} count={g.count} filters={{ ...filters, companyKey: g.companyKey }} extraColumns={extraColumns}
    onOpen={onOpen} selectedId={selectedId} onIds={(ids) => { setOpenIds(ids); onIds?.(ids); }} rows={rows} />;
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

  if (rows) {
    return (
      <>
        {groups.map((g) => (
          <tbody key={g.companyKey} className="divide-y divide-zinc-100 border-b border-zinc-100 dark:divide-zinc-800 dark:border-zinc-800">
            <tr className="bg-zinc-50 dark:bg-zinc-900/60">
              <td colSpan={REVIEW_COLS - 1} className="px-4 py-2">
                <button type="button" className="text-[13px] font-semibold text-body" aria-expanded={openKey === g.companyKey} onClick={() => toggle(g)}>
                  <span aria-hidden>{openKey === g.companyKey ? '▾' : '▸'}</span> {`${g.company} · ${plural(g.count, 'job')}`}
                </button>
              </td>
              <td className="px-4 py-2 text-right">
                {canSkipAll && g.toReview > 0 && (
                  <button type="button" className="text-[13px] font-semibold text-muted underline hover:text-body" disabled={busy}
                    aria-label={`Skip all ${g.company}`} onClick={() => setSkipping(g)}>Skip all {g.toReview}</button>
                )}
              </td>
            </tr>
            {openKey === g.companyKey && jobs(g)}
          </tbody>
        ))}
        {confirm}
      </>
    );
  }

  return (
    <div className="space-y-2">
      {groups.map((g) => (
        <div key={g.companyKey} className="rounded border border-black/10 dark:border-white/10">
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <button type="button" className="flex-1 text-left" aria-expanded={openKey === g.companyKey} onClick={() => toggle(g)}>
              {`${g.company} · ${plural(g.count, 'job')} · ${plural(g.titles, 'title')}`}
            </button>
            {canSkipAll && <button type="button" className="btn" disabled={busy} aria-label={`Skip all ${g.company}`} onClick={() => setSkipping(g)}>Skip all</button>}
          </div>
          {openKey === g.companyKey && jobs(g)}
        </div>
      ))}
      {confirm}
    </div>
  );
}
