import { useState } from 'react';
import type { ScraperStatus } from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { daysLabel, parseUtc } from '../../lib/jobScraperFilters';
import ScheduleModal from './ScheduleModal';

export default function ScheduleCard({ status, sites, onSaved }: { status: ScraperStatus; sites: string[]; onSaved: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const s = status.schedule;
  return (
    <section className="card p-4 space-y-3" aria-label="Schedule">
      <p className="text-sm">
        {daysLabel(s.days)} at {s.time} ({s.timezone}) · {s.enabled ? 'On' : 'Off'} · Sites: {s.sites[0] === 'all' ? 'All' : s.sites.join(', ')}
        {s.enabled && status.nextScheduledAt && <> · next run {parseUtc(status.nextScheduledAt).toLocaleString()} ({s.timezone})</>}
      </p>
      {user?.role === 'admin' && <button type="button" className="btn" onClick={() => setOpen(true)}>Edit schedule</button>}
      {open && <ScheduleModal schedule={s} sites={sites} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} />}
    </section>
  );
}
