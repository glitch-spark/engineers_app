import { useState } from 'react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { ALL_DAYS, WEEKDAYS } from '../../lib/jobScraperFilters';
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
  const [time, setTime] = useState(schedule.time);
  const [tz, setTz] = useState(schedule.timezone);
  const [site, setSite] = useState(schedule.sites[0] ?? 'all');
  const [enabled, setEnabled] = useState(schedule.enabled);
  const [days, setDays] = useState<number[]>(schedule.days ?? ALL_DAYS);
  const [saving, setSaving] = useState(false);
  const zoneList = zones();
  if (!zoneList.includes(tz)) zoneList.unshift(tz);
  const siteList = ['all', ...sites];
  if (!siteList.includes(site)) siteList.push(site);

  const toggle = (d: number) => setDays((cur) =>
    cur.includes(d) ? (cur.length > 1 ? cur.filter((x) => x !== d) : cur) : [...cur, d].sort((a, b) => a - b));

  async function save() {
    setSaving(true);
    try {
      await api.saveScraperSettings({ enabled, time, timezone: tz, sites: [site], days });
      notify.success('Schedule saved');
      onSaved();
    } catch (e) {
      notify.error(e);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open onClose={onClose} title="Edit schedule" size="sm">
      <div className="space-y-4">
        <Switch label="Enabled" checked={enabled} onChange={setEnabled} />
        <label className="block text-sm font-medium">
          Time
          <input type="time" className="input mt-1 w-full" value={time} onChange={(e) => setTime(e.target.value)} />
        </label>
        <div>
          <span className="block text-sm font-medium">Days</span>
          <div className="mt-1 flex flex-wrap gap-1">
            {WEEKDAYS.map((name, d) => (
              <button key={name} type="button" aria-pressed={days.includes(d)} onClick={() => toggle(d)}
                className={`btn ${days.includes(d) ? 'btn-primary' : ''}`}>{name}</button>
            ))}
          </div>
        </div>
        <Select label="Timezone" className="w-full" value={tz} onChange={setTz} options={zoneList.map((z) => ({ value: z, label: z }))} />
        <Select label="Sites" className="w-full" value={site} onChange={setSite}
          options={siteList.map((s) => ({ value: s, label: s === 'all' ? 'All sites' : s }))} />
        <div className="flex justify-end gap-2">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="button" className="btn btn-primary" disabled={saving || !time} onClick={save}>Save</button>
        </div>
      </div>
    </Modal>
  );
}
