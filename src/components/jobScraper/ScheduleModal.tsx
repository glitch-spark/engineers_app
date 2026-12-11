import { useId, useState } from 'react';
import * as api from '../../api/endpoints';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { ALL_DAYS, WEEKDAYS } from '../../lib/jobScraperFilters';
import Button from '../Button';
import Modal from '../Modal';
import Select from '../Select';
import Switch from '../Switch';

const FALLBACK_ZONES = ['UTC', 'America/New_York', 'America/Chicago', 'America/Denver', 'America/Los_Angeles', 'Europe/London', 'Europe/Berlin', 'Asia/Kolkata'];
const zones = (): string[] => {
  const f = (Intl as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  try { const z = f?.('timeZone'); if (z?.length) return z; } catch { /* fall through */ }
  return FALLBACK_ZONES;
};

export default function ScheduleModal({ schedule, sites, onClose, onSaved }: {
  schedule: api.ScrapeSchedule; sites: string[]; onClose: () => void; onSaved: () => void;
}) {
  const id = useId();
  const [time, setTime] = useState(schedule.time);
  const [tz, setTz] = useState(schedule.timezone);
  const [site, setSite] = useState(schedule.sites[0] ?? 'all');
  const [enabled, setEnabled] = useState(schedule.enabled);
  const [days, setDays] = useState<number[]>(schedule.days ?? ALL_DAYS);
  const zoneList = zones();
  if (!zoneList.includes(tz)) zoneList.unshift(tz);
  const siteList = ['all', ...sites];
  if (!siteList.includes(site)) siteList.push(site);

  const toggle = (d: number) => setDays((cur) =>
    cur.includes(d) ? (cur.length > 1 ? cur.filter((x) => x !== d) : cur) : [...cur, d].toSorted((a, b) => a - b));

  // One save at a time; the dialog stays open (Escape and the X too) until it lands.
  const { run: save, pending: saving } = useAsyncAction(
    () => api.saveScraperSettings({ enabled, time, timezone: tz, sites: [site], days }),
    { onSuccess: () => onSaved() },
  );

  return (
    <Modal open onClose={onClose} title="Edit schedule" size="sm" busy={saving}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (time) void save(); }}>
        <Switch label="Enabled" checked={enabled} onChange={setEnabled} />
        <div className="space-y-1.5">
          <label htmlFor={`${id}-time`} className="form-label block">Time</label>
          <input id={`${id}-time`} type="time" className="input w-full" value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        {/* On days are raised, off days flat (aria-pressed says the same to screen readers). */}
        <fieldset className="space-y-1.5">
          <legend className="form-label mb-1.5">Days</legend>
          <div className="segmented flex-wrap">
            {WEEKDAYS.map((name, d) => {
              const on = days.includes(d);
              return (
                <button key={name} type="button" aria-pressed={on} onClick={() => toggle(d)}
                  className={`segmented-btn px-2.5 text-sm ${on ? 'segmented-btn-active' : 'text-zinc-500 dark:text-zinc-400'}`}>{name}</button>
              );
            })}
          </div>
          <p className="hint">The last day that is on can't be switched off.</p>
        </fieldset>
        <Select label="Timezone" className="w-full" value={tz} onChange={setTz} options={zoneList.map((z) => ({ value: z, label: z }))} />
        <Select label="Sites" className="w-full" value={site} onChange={setSite}
          options={siteList.map((s) => ({ value: s, label: s === 'all' ? 'All sites' : s }))} />
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" busy={saving} busyLabel="Saving…" disabled={!time}>Save</Button>
        </div>
      </form>
    </Modal>
  );
}
