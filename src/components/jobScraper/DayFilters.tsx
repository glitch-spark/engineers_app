import { useId } from 'react';
import {
  DAY_CLEAR_KEYS, LOCATION_LABEL, POSTED_LABEL, ROLE_LABEL, SENIORITY_LABEL, SIZE_BAND_LABEL, WORK_MODE_LABEL,
  dayCanClear, type DayKey, type DayUrlValues, type PostedPreset,
} from '../../lib/jobScraperFilters';
import FilterBar, { FilterField } from '../filters/FilterBar';
import SearchFilter from '../filters/SearchFilter';
import MultiSelect from '../MultiSelect';
import Segmented from '../Segmented';
import Select from '../Select';

const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const POSTED_OPTIONS = options(POSTED_LABEL) as { value: PostedPreset; label: string }[];
const split = (v: string) => (v ? v.split(',') : []);

/** Day page filter bar. Values are the raw URL strings; `patch` writes them back (and resets the page). */
export default function DayFilters({ values, patch, sites }: {
  values: DayUrlValues; patch: (p: Partial<DayUrlValues>) => void; sites: string[];
}) {
  const id = useId();
  const posted = Object.prototype.hasOwnProperty.call(POSTED_LABEL, values.posted) ? (values.posted as PostedPreset) : null;
  const multi = (key: DayKey, label: string, labels: Record<string, string>, placeholder: string) => (
    <FilterField label={label} htmlFor={`${id}-${key}`} width="w-48">
      <MultiSelect id={`${id}-${key}`} value={split(values[key])} options={options(labels)} placeholder={placeholder}
        onChange={(v) => patch({ [key]: v.join(',') })} />
    </FilterField>
  );
  const siteOptions = [{ value: '', label: 'All sites' }, ...(values.site && !sites.includes(values.site) ? [...sites, values.site] : sites).map((s) => ({ value: s, label: s }))];

  return (
    <FilterBar
      canClear={dayCanClear(values)}
      onClear={() => patch(Object.fromEntries(DAY_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<DayUrlValues>)}
    >
      <div className="flex w-full flex-wrap items-center gap-3">
        <Segmented label="Posted" value={posted} options={POSTED_OPTIONS}
          onChange={(v) => patch({ posted: v === posted ? '' : v, from: '', to: '' })} />
        {posted === 'custom' && (
          <>
            <input type="date" className="input text-sm" aria-label="Posted from" value={values.from} onChange={(e) => patch({ from: e.target.value })} />
            <input type="date" className="input text-sm" aria-label="Posted to" value={values.to} onChange={(e) => patch({ to: e.target.value })} />
          </>
        )}
      </div>
      {multi('role', 'Role', ROLE_LABEL, 'All SWE')}
      {multi('band', 'Size', SIZE_BAND_LABEL, 'Any size')}
      {multi('workMode', 'Work mode', WORK_MODE_LABEL, 'Any')}
      {multi('location', 'Location', LOCATION_LABEL, 'Anywhere')}
      {multi('seniority', 'Seniority', SENIORITY_LABEL, 'Any')}
      <FilterField label="Site" htmlFor={`${id}-site`}>
        <Select id={`${id}-site`} className="w-full text-sm" value={values.site} onChange={(site) => patch({ site })} options={siteOptions} />
      </FilterField>
      <FilterField label="Duplicates" htmlFor={`${id}-dup`}>
        <Select id={`${id}-dup`} className="w-full text-sm" value={values.dup} onChange={(dup) => patch({ dup })}
          options={[{ value: 'hide', label: 'Hide' }, { value: 'show', label: 'Show' }, { value: 'only', label: 'Only' }]} />
      </FilterField>
      <SearchFilter label="Search" value={values.q} onChange={(q) => patch({ q })} placeholder="Title or company…" maxLength={100} />
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input type="checkbox" checked={values.clearance !== 'show'} onChange={(e) => patch({ clearance: e.target.checked ? 'hide' : 'show' })} />
        Hide clearance required
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input type="checkbox" checked={values.citizens === 'hide'} onChange={(e) => patch({ citizens: e.target.checked ? 'hide' : 'show' })} />
        Hide citizens / GC only
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm" title="Non-engineering jobs are hidden unless the Role filter picks them">
        <input type="checkbox" checked={values.nonswe === 'show'} disabled={!!values.role} onChange={(e) => patch({ nonswe: e.target.checked ? 'show' : 'hide' })} />
        Show Not SWE
      </label>
    </FilterBar>
  );
}
