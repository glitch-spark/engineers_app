import { useId, useMemo, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { useAuth } from '../../auth/useAuth';
import * as api from '../../api/endpoints';
import { useUrlFilters } from '../../lib/useUrlFilters';
import {
  JOB_SCRAPER_CLEAR_KEYS, JOB_SCRAPER_URL_DEFAULTS, ROLE_LABEL, SIZE_BAND_LABEL,
  jobScraperCanClear, jobScraperListParams, parseJobScraperValues, parseUtc, type JobScraperKey,
} from '../../lib/jobScraperFilters';
import { presetOptions, rangeFor } from '../../lib/dateRange';
import FilterBar, { FilterField } from '../filters/FilterBar';
import SearchFilter from '../filters/SearchFilter';
import DateRangeFilter from '../filters/DateRangeFilter';
import MultiSelect from '../MultiSelect';
import Select from '../Select';
import Pagination from '../Pagination';
import { notify } from '../../lib/notify';
import { JobsTable } from './JobsTable';
import ExportModal from './ExportModal';
import SheetSettingsModal from './SheetSettingsModal';

const labelOptions = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));
const BAND_OPTIONS = labelOptions(SIZE_BAND_LABEL);
const ROLE_OPTIONS = labelOptions(ROLE_LABEL);
const PRESETS = [{ value: 'all_time' as const, label: 'All time' }, ...presetOptions()];

export default function JobsTab({ sites }: { sites: string[] }) {
  const id = useId();
  const isAdmin = useAuth().user?.role === 'admin';
  const [urlValues, patchUrl] = useUrlFilters(JOB_SCRAPER_URL_DEFAULTS);
  const filters = useMemo(() => parseJobScraperValues(urlValues), [urlValues]);
  const params = useMemo(() => jobScraperListParams(filters), [filters]);

  const { data, error, isLoading } = useSWR(['job-scraper-jobs', params] as const, () => api.listScrapedJobs(params), {
    keepPreviousData: true,
    refreshInterval: (d) => (d && d.detailsPending > 0 ? 10_000 : 0),
  });

  const { data: runInfo } = useSWR(filters.run ? ['job-scraper-run', filters.run] as const : null, () => api.getScrapeRun(filters.run));
  const { mutate } = useSWRConfig();
  const { data: settings, mutate: refreshSettings } = useSWR('job-scraper-settings', api.getScraperSettings);
  const [modal, setModal] = useState<'export' | 'sheet' | null>(null);
  const [retrying, setRetrying] = useState<ReadonlySet<string>>(new Set());
  const retryingRef = useRef(new Set<string>());
  const [importing, setImporting] = useState(false);
  const noSheet = !settings?.sheet.sheetUrl;
  const noSheetTitle = noSheet ? 'Save the sheet link first' : undefined;
  // Admins can enter the link inside the export dialog.
  const exportBlocked = noSheet && !isAdmin;

  async function retry(jobId: string) {
    if (retryingRef.current.has(jobId)) return;
    retryingRef.current.add(jobId);
    setRetrying(new Set(retryingRef.current));
    try {
      await api.retryJobDetails(jobId);
    } catch (e) {
      notify.error(e);
    } finally {
      retryingRef.current.delete(jobId);
      setRetrying(new Set(retryingRef.current));
      mutate((k) => Array.isArray(k) && k[0] === 'job-scraper-jobs');
    }
  }

  async function importManual() {
    setImporting(true);
    try {
      const r = await api.importManualJobs();
      notify.success(`Imported ${r.imported}, ${r.duplicate} already stored, ${r.invalid} invalid; fetching details for ${r.detailsQueued}`);
      mutate((k) => Array.isArray(k) && k[0] === 'job-scraper-jobs');
    } catch (e) {
      notify.error(e);
    } finally {
      setImporting(false);
    }
  }

  const runStarted = runInfo ? runInfo.startedAt ?? runInfo.createdAt : null;

  const siteOptions = [{ value: '', label: 'All sites' }, ...(filters.site && !sites.includes(filters.site) ? [...sites, filters.site] : sites).map((s) => ({ value: s, label: s }))];
  const range = filters.from || filters.to
    ? { preset: 'custom' as const, from: filters.from, to: filters.to }
    : { preset: 'all_time' as const };

  return (
    <div className="space-y-4">
      <FilterBar
        canClear={jobScraperCanClear(urlValues)}
        onClear={() => patchUrl(Object.fromEntries(JOB_SCRAPER_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<JobScraperKey, string>>)}
      >
        <SearchFilter label="Search" value={filters.q} onChange={(q) => patchUrl({ q })} placeholder="Title or company…" maxLength={100} />
        <FilterField label="Site" htmlFor={`${id}-site`}>
          <Select id={`${id}-site`} className="w-full text-sm" value={filters.site} onChange={(site) => patchUrl({ site })} options={siteOptions} />
        </FilterField>
        <FilterField label="Company size" htmlFor={`${id}-band`} width="w-52">
          <MultiSelect id={`${id}-band`} value={filters.band} options={BAND_OPTIONS} placeholder="Any size"
            onChange={(v) => patchUrl({ band: v.join(',') })} />
        </FilterField>
        <FilterField label="Role" htmlFor={`${id}-role`} width="w-52">
          <MultiSelect id={`${id}-role`} value={filters.role} options={ROLE_OPTIONS} placeholder="Any role"
            onChange={(v) => patchUrl({ role: v.join(',') })} />
        </FilterField>
        <DateRangeFilter
          label="Posted"
          value={range}
          presets={PRESETS}
          allowFuture={false}
          onChange={(v) => {
            if (v.preset === 'custom') patchUrl({ from: v.from ?? '', to: v.to ?? '' });
            else {
              const r = v.preset === 'all_time' ? null : rangeFor(v.preset, new Date().toLocaleDateString('en-CA'), { allowFuture: false });
              patchUrl({ from: r?.from ?? '', to: r?.to ?? '' });
            }
          }}
        />
        <FilterField label="Exported" htmlFor={`${id}-exported`}>
          <Select id={`${id}-exported`} className="w-full text-sm" value={filters.exported} onChange={(exported) => patchUrl({ exported })}
            options={[{ value: '', label: 'All' }, { value: 'no', label: 'Not exported' }, { value: 'yes', label: 'Exported' }]} />
        </FilterField>
        <FilterField label="Source" htmlFor={`${id}-source`}>
          <Select id={`${id}-source`} className="w-full text-sm" value={filters.source} onChange={(source) => patchUrl({ source })}
            options={[{ value: '', label: 'All' }, { value: 'scraped', label: 'Scraped' }, { value: 'manual', label: 'Manual' }]} />
        </FilterField>
        <FilterField label="Duplicates" htmlFor={`${id}-dup`}>
          <Select id={`${id}-dup`} className="w-full text-sm" value={filters.dup} onChange={(dup) => patchUrl({ dup })}
            options={[{ value: 'hide', label: 'Hide' }, { value: 'show', label: 'Show' }, { value: 'only', label: 'Only' }]} />
        </FilterField>
        <FilterField label="Sort" htmlFor={`${id}-sort`}>
          <Select id={`${id}-sort`} className="w-full text-sm" value={filters.sort} onChange={(sort) => patchUrl({ sort })}
            options={[{ value: 'posted', label: 'Newest posted' }, { value: 'seen', label: 'Newest seen' }]} />
        </FilterField>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={filters.closed === 'show'} onChange={(e) => patchUrl({ closed: e.target.checked ? 'show' : 'hide' })} />
          Show closed
        </label>
        <label className="flex items-center gap-2 self-end pb-2 text-sm" title="Non-engineering jobs are hidden unless the Role filter picks them">
          <input type="checkbox" checked={filters.nonswe === 'show'} disabled={filters.role.length > 0} onChange={(e) => patchUrl({ nonswe: e.target.checked ? 'show' : 'hide' })} />
          Show Not SWE
        </label>
      </FilterBar>

      <div className="flex flex-wrap gap-2">
        <button type="button" className="btn" disabled={exportBlocked} title={exportBlocked ? 'Ask an admin to set the sheet link' : undefined} onClick={() => setModal('export')}>Export to master sheet</button>
        {isAdmin && <button type="button" className="btn" disabled={noSheet || importing} title={noSheetTitle} onClick={importManual}>Import from Manual(Raw)</button>}
        {isAdmin && <button type="button" className="btn" disabled={!settings} onClick={() => setModal('sheet')}>Sheet settings</button>}
      </div>

      {modal === 'export' && settings && (
        <ExportModal filters={filters} sheet={settings.sheet} isAdmin={isAdmin} onSheetSaved={() => refreshSettings()}
          onClose={() => { setModal(null); refreshSettings(); }}
          onExported={() => { refreshSettings(); mutate((k) => Array.isArray(k) && k[0] === 'job-scraper-jobs'); }} />
      )}
      {modal === 'sheet' && settings && (
        <SheetSettingsModal sheet={settings.sheet} serviceAccount={settings.serviceAccount} onClose={() => setModal(null)}
          onSaved={() => { setModal(null); refreshSettings(); }} />
      )}

      {filters.run && (
        <div>
          <span className="inline-flex items-center gap-1 rounded border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-xs">
            Run {runStarted ? parseUtc(runStarted).toLocaleString() : filters.run}
            <button type="button" className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-black/10 dark:hover:bg-white/10" aria-label="Clear run filter" onClick={() => patchUrl({ run: '' })}>×</button>
          </span>
        </div>
      )}

      {!!data?.detailsPending && <p className="text-sm text-muted">{data.detailsPending} details pending</p>}

      <JobsTable onRetry={retry} retrying={retrying} jobs={data?.jobs ?? []} loading={isLoading} error={error ? (error instanceof Error ? error.message : 'Unknown error') : undefined} />

      <Pagination
        info={data?.pagination}
        onPage={(page) => patchUrl({ page: String(page) })}
        pageSize={filters.limit}
        onPageSize={(limit) => patchUrl({ limit: String(limit) })}
        label="Jobs pagination"
      />
    </div>
  );
}
