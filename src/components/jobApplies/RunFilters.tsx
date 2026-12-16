import { SlidersHorizontal } from 'lucide-react';
import type { JobApplyAppliedFilter, JobApplyApplicationCounts } from '../../api/endpoints';
import Segmented from '../Segmented';
import Select from '../Select';
import Spinner from '../Spinner';
import { APPLIED_UI } from './appliedUi';

const APPLIED_FILTERS: { value: JobApplyAppliedFilter; label: string }[] = [
  { value: 'no', label: 'To apply' },
  { value: 'yes', label: 'Applied' },
  { value: 'any', label: 'Any' },
];
const SIZE_OPTIONS = [
  { value: '', label: 'Any' },
  { value: '50', label: '≤50' },
  { value: '200', label: '≤200' },
  { value: '1000', label: '≤1k' },
  { value: '5000', label: '≤5k' },
];

/**
 * A run table's filters, folded behind one "Filters" control (a native `<details>`) so the jobs come first. The summary
 * says how many are on. The minimum score is here too: it moves the run's counts, so it says when they're updating.
 */
export default function RunFilters({
  appliedFilter,
  onAppliedFilter,
  accountId,
  onAccountId,
  profiles,
  maxEmployees,
  onMaxEmployees,
  threshold,
  onThreshold,
  recounting,
  counts,
  active,
}: {
  appliedFilter: JobApplyAppliedFilter;
  onAppliedFilter: (v: JobApplyAppliedFilter) => void;
  accountId: string;
  onAccountId: (v: string) => void;
  profiles: { accountId: string; name: string }[];
  maxEmployees?: number;
  onMaxEmployees: (v: number | undefined) => void;
  threshold: number;
  onThreshold: (v: number) => void;
  recounting: boolean;
  counts?: JobApplyApplicationCounts;
  /** How many filters differ from the defaults (shown on the summary). */
  active: number;
}) {
  return (
    <details className="w-full">
      <summary className="btn-outline btn-sm w-fit cursor-pointer list-none [&::-webkit-details-marker]:hidden">
        <SlidersHorizontal className="h-4 w-4" aria-hidden />
        Filters{active > 0 ? ` · ${active} on` : ''}
      </summary>
      <div className="toolbar mt-2 flex flex-wrap items-end gap-x-6 gap-y-3">
        {APPLIED_UI && <Segmented label="Status" value={appliedFilter} onChange={onAppliedFilter} options={APPLIED_FILTERS} />}
        <div className="w-56">
          <Select
            value={accountId}
            onChange={onAccountId}
            options={[{ value: '', label: 'All profiles' }, ...profiles.map((p) => ({ value: p.accountId, label: p.name }))]}
            ariaLabel="Profile"
          />
        </div>
        <div className="w-40">
          <Select
            value={maxEmployees ? String(maxEmployees) : ''}
            onChange={(v) => onMaxEmployees(v ? Number(v) : undefined)}
            options={SIZE_OPTIONS}
            ariaLabel="Company size"
          />
          {maxEmployees ? <p className="hint mt-1">Counts on the tabs include all sizes</p> : null}
        </div>
        <div className="min-w-[14rem] flex-1 sm:max-w-xs">
          <label htmlFor="threshold" className="form-label">
            Minimum score <span className="font-semibold tabular-nums text-strong">{threshold}</span>
          </label>
          <input
            id="threshold"
            type="range"
            min={50}
            max={95}
            value={threshold}
            onChange={(e) => onThreshold(Number(e.target.value))}
            className="w-full accent-sky-600"
          />
          {recounting ? (
            <p className="hint flex items-center gap-1.5" aria-live="polite">
              <Spinner size="xs" /> Updating counts…
            </p>
          ) : (
            counts?.tailorNeeded != null && (
              <p className="hint tabular-nums" aria-live="polite">
                <span className="font-medium text-emerald-700 dark:text-emerald-400">{counts.noTailorNeeded ?? 0} no need to tailor</span>
                {' · '}
                <span className="font-medium text-amber-700 dark:text-amber-300">{counts.tailorNeeded} need tailoring</span>
              </p>
            )
          )}
        </div>
      </div>
    </details>
  );
}
