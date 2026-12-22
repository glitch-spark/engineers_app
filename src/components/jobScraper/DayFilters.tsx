import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Lock } from 'lucide-react';
import {
  DAY_CLEAR_KEYS, LOCATION_LABEL, POSTED_LABEL, ROLE_LABEL, SENIORITY_LABEL, SIZE_BAND_LABEL, WORK_MODE_LABEL,
  DAY_URL_DEFAULTS, TEAM_KEYS, dayCanClear, daySource, type DayKey, type DayUrlValues, type PostedPreset,
} from '../../lib/jobScraperFilters';
import type { SourceCounts } from '../../api/endpoints';
import { FilterField } from '../filters/FilterBar';
import SearchFilter from '../filters/SearchFilter';
import Select from '../Select';

const options = (labels: Record<string, string>) => Object.entries(labels).map(([value, label]) => ({ value, label }));
const POSTED_OPTIONS = options(POSTED_LABEL) as { value: PostedPreset; label: string }[];
export const DUP_OPTIONS = [{ value: 'hide', label: 'Hide' }, { value: 'show', label: 'Show' }, { value: 'only', label: 'Only' }];
const split = (v: string) => (v ? v.split(',') : []);
/** Behind "More". */
const MORE_KEYS: DayKey[] = ['seniority', 'dup', 'clearance', 'citizens', 'nonswe'];
const SOURCE_LABEL: Record<string, string> = { '': 'All sources', scraped: 'Scraped', manual: 'Manual sheet' };
const BUTTON = 'btn-outline gap-1 rounded-lg py-2 text-sm font-medium';
export const LINK = 'link text-sm font-medium';
/** A whole row is the click target (the <label> wraps the radio/checkbox), so it shows a pointer and does not select text. */
export const ROW = 'flex cursor-pointer select-none items-center gap-2 rounded px-2 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800';

/**
 * A filter button ("Location: US") opening a small popover. Closes on Escape (focus back on the button), outside click,
 * focus tabbing out, and (`single`) a radio pick other than "custom". Aligns to the button's end if it would overflow.
 */
export function Dropdown({ label, value, single = false, locked, children }: {
  label: string; value?: string; single?: boolean;
  /** Read only: the options show but can't be changed, under this note (To review's team filters for a reviewer). */
  locked?: string;
  children: ReactNode;
}) {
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
        {locked ? <Lock size={13} className="text-muted" aria-hidden /> : <ChevronDown size={14} aria-hidden />}
      </button>
      {open && (
        // tabIndex -1: a press on an option's text then keeps focus inside the popover. Without it focus fell to <main>,
        // onBlur closed the popover mid-click and only the radio circle itself could be clicked.
        <div role="dialog" aria-label={label} tabIndex={-1}
          ref={(el) => { if (el && !end && el.getBoundingClientRect().right > window.innerWidth) setEnd(true); }}
          onChange={(e) => { const t = e.target as HTMLInputElement; if (single && t.type === 'radio' && t.value !== 'custom') close(); }}
          className={`absolute ${end ? 'right-0' : 'left-0'} top-full z-30 mt-1 min-w-[12rem] space-y-0.5 outline-none rounded-xl border border-zinc-200 bg-white p-2 shadow-strong dark:border-zinc-700 dark:bg-zinc-900`}>
          {locked ? (
            // read only: the disabled fieldset turns every option off at once; its legend says why (Modern Web Guidance: forms)
            <fieldset disabled className="m-0 min-w-0 space-y-0.5 border-0 p-0">
              <legend className="px-2 pb-1 text-xs text-muted">{locked}</legend>
              <div className="space-y-0.5 opacity-70">{children}</div>
            </fieldset>
          ) : children}
        </div>
      )}
    </div>
  );
}

/** A filter button's value: the first picked label, "+N" for the rest, or `empty`. */
export function listSummary(raw: string, labels: Record<string, string>, empty: string) {
  const on = split(raw).filter((v) => v in labels);
  return on.length ? `${labels[on[0]]}${on.length > 1 ? ` +${on.length - 1}` : ''}` : empty;
}

/** One checkbox per label; `set` gets the comma-joined pick. Values this list doesn't offer (old links) are kept. */
export function CheckList({ raw, labels, set }: { raw: string; labels: Record<string, string>; set: (v: string) => void }) {
  const on = split(raw);
  const toggle = (v: string, yes: boolean) => set([...on.filter((k) => !(k in labels)), ...Object.keys(labels).filter((k) => (k === v ? yes : on.includes(k)))].join(','));
  return <>{Object.entries(labels).map(([v, l]) => (
    <label key={v} className={ROW}><input type="checkbox" checked={on.includes(v)} onChange={(e) => toggle(v, e.target.checked)} />{l}</label>
  ))}</>;
}

/** "Show Not SWE" (off while a Role is picked: the role filter decides; it says so in words, not only in a tooltip). */
export function NonSweToggle({ values, patch }: { values: { role: string; nonswe: string }; patch: (p: { nonswe: string }) => void }) {
  return (
    <div className="self-end pb-2">
      <label className="flex items-center gap-2 text-sm" title="Non-engineering jobs are hidden unless the Role filter picks them">
        <input type="checkbox" checked={values.nonswe === 'show'} disabled={!!values.role} onChange={(e) => patch({ nonswe: e.target.checked ? 'show' : 'hide' })} />
        Show Not SWE
      </label>
      {values.role && <p className="hint pl-6">Off while a Role is picked</p>}
    </div>
  );
}

/**
 * The Jobs day review's filter row. Values are the raw URL strings; `patch` writes them back (and resets the page).
 * Search, Show, Source (all / scraped / manual sheet / one scraped site, with the day's `sources` counts), then
 * Role / Location / Work mode / Posted / Size dropdown buttons showing their values, a "More" dropdown
 * (seniority, duplicates, the checkboxes), "Clear all" when any is on, then `trailing`.
 */
export default function DayFilters({ values, patch, sources, leading, trailing, show, badSites, assigned, locked, teamOnly = false }: {
  values: DayUrlValues; patch: (p: Partial<DayUrlValues>) => void; sources?: SourceCounts; leading?: ReactNode; trailing?: ReactNode;
  /** The "Assigned to" dropdown, after Show (To review). */
  assigned?: ReactNode;
  /** The team filters (TEAM_KEYS) are read only for this person, with this note; "Clear all" clears only their own. */
  locked?: string;
  /** The team's "Bad sites" and "Bad companies" dropdowns (BadListFilter), after Source. Saved team lists, not URL filters: not in "Clear all". */
  badSites?: ReactNode;
  /** Only the team's filters (Bad sites, Bad companies, Role, Location, Work mode, Posted, Size, More), read only under `locked`:
   * the other steps show what To review's counts are filtered by. No search, Show, Source or Clear all. */
  teamOnly?: boolean;
  /** The single-select "Show" dropdown (review status) after search. Not a filter for "Clear all". */
  show?: { value: string; options: { value: string; label: string; count?: number }[]; onChange: (v: string) => void };
}) {
  const id = useId();
  const posted = Object.prototype.hasOwnProperty.call(POSTED_LABEL, values.posted) ? (values.posted as PostedPreset) : null;
  const source = daySource(values);
  const sites = Object.keys(sources?.sites ?? {});
  const picked = source.startsWith('site:') ? source.slice(5) : '';
  const sourceRadio = (value: string, label: string, count?: number) => (
    <label key={value} className={ROW}>
      <input type="radio" name={`${id}-source`} value={value} checked={source === value} onChange={() => patch({ source: value, site: '' })} />
      {label} {count !== undefined && <span className="ml-auto text-muted">{count.toLocaleString('en-US')}</span>}
    </label>
  );
  const clearKeys = locked ? DAY_CLEAR_KEYS.filter((k) => !TEAM_KEYS.includes(k)) : DAY_CLEAR_KEYS;
  const clear = () => patch(Object.fromEntries(clearKeys.map((k) => [k, undefined])) as Partial<DayUrlValues>);
  const canClear = locked ? clearKeys.some((k) => values[k].trim() !== DAY_URL_DEFAULTS[k]) : dayCanClear(values);
  const checks = (key: DayKey, labels: Record<string, string>) => <CheckList raw={values[key]} labels={labels} set={(v) => patch({ [key]: v })} />;
  const clearOne = (p: Partial<DayUrlValues>) => <button type="button" className={`${LINK} px-2`} onClick={() => patch(p)}>Clear</button>;
  const list = (key: DayKey, label: string, labels: Record<string, string>, empty = 'Any') => (
    <Dropdown label={label} value={listSummary(values[key], labels, empty)} locked={locked}>{checks(key, labels)}{clearOne({ [key]: '' })}</Dropdown>
  );
  const on = MORE_KEYS.filter((k) => values[k].trim() !== DAY_URL_DEFAULTS[k]).length;
  const postedFilter = (
      <Dropdown single label="Posted" value={posted ? POSTED_LABEL[posted] : 'Any'} locked={locked}>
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
  );
  const moreFilter = (
      <Dropdown label={on ? `More (${on} on)` : 'More'} locked={locked}>
        <div className="w-60 space-y-2">
          <div role="group" aria-label="Seniority">
            <p className="px-2 text-xs font-medium text-muted">Seniority</p>
            {checks('seniority', SENIORITY_LABEL)}
          </div>
          <FilterField label="Duplicates" htmlFor={`${id}-dup`}>
            <Select id={`${id}-dup`} className="w-full text-sm" value={values.dup} onChange={(dup) => patch({ dup })} options={DUP_OPTIONS} />
          </FilterField>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={values.clearance !== 'show'} onChange={(e) => patch({ clearance: e.target.checked ? 'hide' : 'show' })} />
            Hide clearance required
          </label>
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={values.citizens === 'hide'} onChange={(e) => patch({ citizens: e.target.checked ? 'hide' : 'show' })} />
            Hide US-citizens-only
          </label>
          <NonSweToggle values={values} patch={patch} />
        </div>
      </Dropdown>
  );
  if (teamOnly) {
    return (
      <div className="flex flex-wrap items-center gap-2">
        {badSites}
        {list('role', 'Role', ROLE_LABEL, 'All SWE')}
        {list('location', 'Location', LOCATION_LABEL)}
        {list('workMode', 'Work mode', WORK_MODE_LABEL)}
        {postedFilter}
        {list('band', 'Size', SIZE_BAND_LABEL)}
        {moreFilter}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      {leading}
      <SearchFilter label="Search" hideLabel value={values.q} onChange={(q) => patch({ q })} placeholder="Title or company…" maxLength={100} />
      {show && (
        <Dropdown single label="Show" value={show.options.find((o) => o.value === show.value)?.label}>
          {show.options.map((o) => (
            <label key={o.value} className={ROW}>
              <input type="radio" name={`${id}-show`} value={o.value} checked={show.value === o.value} onChange={() => show.onChange(o.value)} />
              {o.label} <span className="ml-auto text-muted">{o.count === undefined ? '…' : o.count.toLocaleString('en-US')}</span>
            </label>
          ))}
        </Dropdown>
      )}
      {assigned}
      <Dropdown single label="Source" value={picked || (source ? SOURCE_LABEL[source] : 'All')}>
        <div className="max-h-80 space-y-1 overflow-y-auto overscroll-contain">
          {sourceRadio('', SOURCE_LABEL[''], sources?.all)}
          {sourceRadio('scraped', SOURCE_LABEL.scraped, sources?.scraped)}
          {sourceRadio('manual', SOURCE_LABEL.manual, sources?.manual)}
          {(sites.length > 0 || picked) && <p className="px-2 pt-1 text-xs font-medium text-muted">Scraped from one site</p>}
          {sites.map((s) => sourceRadio(`site:${s}`, s, sources?.sites[s]))}
          {picked && !sites.includes(picked) && sourceRadio(source, picked, sources ? 0 : undefined)}
        </div>
      </Dropdown>
      {badSites}
      {list('role', 'Role', ROLE_LABEL, 'All SWE')}
      {list('location', 'Location', LOCATION_LABEL)}
      {list('workMode', 'Work mode', WORK_MODE_LABEL)}
      {postedFilter}
      {list('band', 'Size', SIZE_BAND_LABEL)}
      {moreFilter}
      {canClear && <button type="button" className={LINK} onClick={clear}>Clear all</button>}
      {/* Not pushed right: when the row wraps, these start at the left edge like the filters above them */}
      <span className="flex flex-wrap items-center gap-2">{trailing}</span>
    </div>
  );
}
