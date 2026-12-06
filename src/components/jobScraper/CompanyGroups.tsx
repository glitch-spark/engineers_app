import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import ConfirmDialog from '../ConfirmDialog';
import { JobsTable, type ExtraColumn } from './JobsTable';

const GROUP_LIMIT = 100;
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

function GroupJobs({ day, filters, count, extraColumns }: { day: string; count: number; filters: Record<string, string>; extraColumns: ExtraColumn<api.DayJob>[] }) {
  const { data, error, isLoading } = useSWR(['job-scraper-day-jobs', day, 'group', JSON.stringify(filters)] as const,
    () => api.listDayJobs(day, { ...filters, limit: String(GROUP_LIMIT) }));
  return (
    <>
      <JobsTable jobs={data?.jobs ?? []} loading={isLoading} error={error instanceof Error ? error.message : undefined} extraColumns={extraColumns} />
      {count > GROUP_LIMIT && <p className="px-3 py-2 text-xs text-muted">Showing {GROUP_LIMIT} of {count}</p>}
    </>
  );
}

/** Companies with many jobs on the day, above the list. `filters` = the list's filters without paging. */
export default function CompanyGroups({ day, filters, extraColumns = [], canSkipAll = true, onChanged }: {
  day: string; canSkipAll?: boolean; filters: Record<string, string>; extraColumns?: ExtraColumn<api.DayJob>[]; onChanged: () => void;
}) {
  const { data } = useSWR(['job-scraper-day-groups', day, JSON.stringify(filters)] as const, () => api.getDayGroups(day, filters));
  const [openKey, setOpenKey] = useState('');
  const [skipping, setSkipping] = useState<api.DayGroup | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data?.groups.length) return null;

  async function skipAll(g: api.DayGroup) {
    setBusy(true);
    try {
      const r = await api.reviewDayJobs(day, { status: 'skipped', filters: { ...filters, companyKey: g.companyKey } });
      notify.success(`${plural(r.updated, 'job')} skipped`);
      onChanged();
    } catch (e) {
      notify.error(e);
    } finally {
      setBusy(false);
      setSkipping(null);
    }
  }

  return (
    <div className="space-y-2">
      {data.groups.map((g) => (
        <div key={g.companyKey} className="rounded border border-black/10 dark:border-white/10">
          <div className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <button type="button" className="flex-1 text-left" aria-expanded={openKey === g.companyKey}
              onClick={() => setOpenKey(openKey === g.companyKey ? '' : g.companyKey)}>
              {`${g.company} · ${plural(g.count, 'job')} · ${plural(g.titles, 'title')}`}
            </button>
            {canSkipAll && <button type="button" className="btn" disabled={busy} aria-label={`Skip all ${g.company}`} onClick={() => setSkipping(g)}>Skip all</button>}
          </div>
          {openKey === g.companyKey && <GroupJobs day={day} count={g.count} filters={{ ...filters, companyKey: g.companyKey }} extraColumns={extraColumns} />}
        </div>
      ))}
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
    </div>
  );
}
