import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  DAY_CLEAR_KEYS, LOCATION_LABEL, POSTED_LABEL, ROLE_LABEL, SENIORITY_LABEL, SIZE_BAND_LABEL, WORK_MODE_LABEL,
  DAY_URL_DEFAULTS, dayCanClear, type DayKey, type DayUrlValues, type PostedPreset,
} from '../../lib/jobScraperFilters';
import FilterBar, { FilterField } from '../filters/FilterBar';
import SearchFilter from '../filters/SearchFilter';
import MultiSelect from '../MultiSelect';
import Segmented from '../Segmented';
import Select from '../Select';

const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const POSTED_OPTIONS = options(POSTED_LABEL) as { value: PostedPreset; label: string }[];
const split = (v: string) => (v ? v.split(',') : []);
/** Behind "More" in the compact layout. */
const MORE_KEYS: DayKey[] = ['seniority', 'site', 'dup', 'clearance', 'citizens', 'nonswe'];
const BUTTON = 'btn-outline !rounded-lg !py-2 !text-[13px] !font-medium inline-flex items-center gap-1';
const LINK = 'text-[13px] font-medium text-sky-700 hover:underline dark:text-sky-400';
const ROW = 'flex items-center gap-2 rounded px-2 py-1 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800';

/**
 * A filter button ("Location: US") opening a small popover. Closes on Escape (focus back on the button), outside click,
 * focus tabbing out, and (`single`) a radio pick other than "custom". Aligns to the button's end if it would overflow.
 */
function Dropdown({ label, value, single = false, children }: { label: string; value?: string; single?: boolean; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [end, setEnd] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return setEnd(false);
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);
  const close = () => { setOpen(false); ref.current?.querySelector('button')?.focus(); };
  return (
    <div ref={ref} className="relative"
      onKeyDown={(e) => { if (e.key === 'Escape' && open) { e.stopPropagation(); close(); } }}
      onBlur={(e) => { if (e.relatedTarget && !ref.current?.contains(e.relatedTarget as Node)) setOpen(false); }}>
      <button type="button" className={BUTTON} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {value === undefined ? label : <><span className="text-muted">{label}:</span> {value}</>}
        <ChevronDown size={14} aria-hidden />
      </button>
      {open && (
        <div role="dialog" aria-label={label}
          ref={(el) => { if (el && !end && el.getBoundingClientRect().right > window.innerWidth) setEnd(true); }}
          onChange={(e) => { const t = e.target as HTMLInputElement; if (single && t.type === 'radio' && t.value !== 'custom') close(); }}
          className={`absolute ${end ? 'right-0' : 'left-0'} top-full z-30 mt-1 min-w-[12rem] space-y-1 rounded-xl border border-zinc-200 bg-white p-2 shadow-strong dark:border-zinc-700 dark:bg-zinc-900`}>
          {children}
        </div>
      )}
    </div>
  );
}

/**
 * Day page filter bar. Values are the raw URL strings; `patch` writes them back (and resets the page).
 * `compact` (the Jobs page): one row of search, then Role / Location / Work mode / Posted / Size dropdown buttons showing
 * their values, a "More" dropdown (seniority, site, duplicates, the checkboxes), "Clear all" when any is on, then `trailing`.
 */
export default function DayFilters({ values, patch, sites, compact = false, trailing, show }: {
  values: DayUrlValues; patch: (p: Partial<DayUrlValues>) => void; sites: string[]; compact?: boolean; trailing?: ReactNode;
  /** Compact only: the single-select "Show" dropdown (review status) after search. Not a filter for "Clear all". */
  show?: { value: string; options: { value: string; label: string; count: number }[]; onChange: (v: string) => void };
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

  const postedRow = (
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
  );
  const role = multi('role', 'Role', ROLE_LABEL, 'All SWE');
  const workMode = multi('workMode', 'Work mode', WORK_MODE_LABEL, 'Any');
  const search = <SearchFilter label="Search" hideLabel={compact} value={values.q} onChange={(q) => patch({ q })} placeholder="Title or company…" maxLength={100} />;
  const site = (
    <FilterField label="Site" htmlFor={`${id}-site`}>
      <Select id={`${id}-site`} className="w-full text-sm" value={values.site} onChange={(site) => patch({ site })} options={siteOptions} />
    </FilterField>
  );
  const dup = (
    <FilterField label="Duplicates" htmlFor={`${id}-dup`}>
      <Select id={`${id}-dup`} className="w-full text-sm" value={values.dup} onChange={(dup) => patch({ dup })}
        options={[{ value: 'hide', label: 'Hide' }, { value: 'show', label: 'Show' }, { value: 'only', label: 'Only' }]} />
    </FilterField>
  );
  const toggles = (
    <>
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input type="checkbox" checked={values.clearance !== 'show'} onChange={(e) => patch({ clearance: e.target.checked ? 'hide' : 'show' })} />
        Hide clearance required
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm">
        <input type="checkbox" checked={values.citizens === 'hide'} onChange={(e) => patch({ citizens: e.target.checked ? 'hide' : 'show' })} />
        Hide US-citizens-only
      </label>
      <label className="flex items-center gap-2 self-end pb-2 text-sm" title="Non-engineering jobs are hidden unless the Role filter picks them">
        <input type="checkbox" checked={values.nonswe === 'show'} disabled={!!values.role} onChange={(e) => patch({ nonswe: e.target.checked ? 'show' : 'hide' })} />
        Show Not SWE
      </label>
    </>
  );
  const clear = () => patch(Object.fromEntries(DAY_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<DayUrlValues>);
  const rest = (
    <>
      {multi('band', 'Size', SIZE_BAND_LABEL, 'Any size')}
      {workMode}
      {multi('location', 'Location', LOCATION_LABEL, 'Anywhere')}
      {multi('seniority', 'Seniority', SENIORITY_LABEL, 'Any')}
      {site}
      {dup}
      {search}
      {toggles}
    </>
  );

  if (compact) {
    const summary = (key: DayKey, labels: Record<string, string>, empty: string) => {
      const on = split(values[key]).filter((v) => v in labels);
      return on.length ? `${labels[on[0]]}${on.length > 1 ? ` +${on.length - 1}` : ''}` : empty;
    };
    const checks = (key: DayKey, labels: Record<string, string>) => {
      const on = split(values[key]);
      // values this list doesn't offer (old links) are kept
      const toggle = (v: string, yes: boolean) => patch({ [key]: [...on.filter((k) => !(k in labels)), ...Object.keys(labels).filter((k) => (k === v ? yes : on.includes(k)))].join(',') });
      return Object.entries(labels).map(([v, l]) => (
        <label key={v} className={ROW}><input type="checkbox" checked={on.includes(v)} onChange={(e) => toggle(v, e.target.checked)} />{l}</label>
      ));
    };
    const clearOne = (p: Partial<DayUrlValues>) => <button type="button" className={`${LINK} px-2`} onClick={() => patch(p)}>Clear</button>;
    const list = (key: DayKey, label: string, labels: Record<string, string>, empty = 'Any') => (
      <Dropdown label={label} value={summary(key, labels, empty)}>{checks(key, labels)}{clearOne({ [key]: '' })}</Dropdown>
    );
    const on = MORE_KEYS.filter((k) => values[k].trim() !== DAY_URL_DEFAULTS[k]).length;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {search}
        {show && (
          <Dropdown single label="Show" value={show.options.find((o) => o.value === show.value)?.label}>
            {show.options.map((o) => (
              <label key={o.value} className={ROW}>
                <input type="radio" name={`${id}-show`} value={o.value} checked={show.value === o.value} onChange={() => show.onChange(o.value)} />
                {o.label} <span className="ml-auto text-muted">{o.count.toLocaleString('en-US')}</span>
              </label>
            ))}
          </Dropdown>
        )}
        {list('role', 'Role', ROLE_LABEL, 'All SWE')}
        {list('location', 'Location', LOCATION_LABEL)}
        {list('workMode', 'Work mode', WORK_MODE_LABEL)}
        <Dropdown single label="Posted" value={posted ? POSTED_LABEL[posted] : 'Any'}>
          {[{ value: '' as const, label: 'Any' }, ...POSTED_OPTIONS].map((o) => (
            <label key={o.value} className={ROW}>
              <input type="radio" name={`${id}-posted`} value={o.value} checked={(posted ?? '') === o.value} onChange={() => patch({ posted: o.value, from: '', to: '' })} />{o.label}
            </label>
          ))}
          {posted === 'custom' && (
            <div className="flex flex-col gap-1 px-2">
              <input type="date" className="input text-sm" aria-label="Posted from" value={values.from} onChange={(e) => patch({ from: e.target.value })} />
              <input type="date" className="input text-sm" aria-label="Posted to" value={values.to} onChange={(e) => patch({ to: e.target.value })} />
            </div>
          )}
          {clearOne({ posted: '', from: '', to: '' })}
        </Dropdown>
        {list('band', 'Size', SIZE_BAND_LABEL)}
        <Dropdown label={on ? `More (${on} on)` : 'More'}>
          <div className="w-60 space-y-2">
            <div role="group" aria-label="Seniority">
              <p className="px-2 text-xs font-medium text-muted">Seniority</p>
              {checks('seniority', SENIORITY_LABEL)}
            </div>
            {site}
            {dup}
            {toggles}
          </div>
        </Dropdown>
        {dayCanClear(values) && <button type="button" className={LINK} onClick={clear}>Clear all</button>}
        <span className="ml-auto flex items-center gap-2">{trailing}</span>
      </div>
    );
  }

  return (
    <FilterBar canClear={dayCanClear(values)} onClear={clear}>
      {postedRow}
      {role}
      {rest}
    </FilterBar>
  );
}
