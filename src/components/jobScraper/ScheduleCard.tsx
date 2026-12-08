import { useState } from 'react';
import type { ScraperStatus } from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { daysLabel, parseUtc } from '../../lib/jobScraperFilters';
import ScheduleModal from './ScheduleModal';

/** `inline`: one short line ("Next run Mon 22:00 (Chicago) · Mon–Fri") for the Jobs page side panel. */
export default function ScheduleCard({ status, sites, onSaved, inline }: { status: ScraperStatus; sites: string[]; onSaved: () => void; inline?: boolean }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const s = status.schedule;
  const editor = open && <ScheduleModal schedule={s} sites={sites} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} />;
  const edit = user?.role === 'admin' && <button type="button" className={inline ? 'link' : 'btn'} onClick={() => setOpen(true)}>Edit schedule</button>;
  if (inline) {
    const next = s.enabled && status.nextScheduledAt
      ? `Next run ${parseUtc(status.nextScheduledAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: s.timezone })} (${s.timezone.split('/').pop()!.replace(/_/g, ' ')})`
      : 'Schedule off';
    return <>
      <span>{next} · {daysLabel(s.days)}{s.sites[0] === 'all' ? '' : ` · ${s.sites.join(', ')}`}</span>
      {edit}{editor}
    </>;
  }
  return (
    <section className="card p-4 space-y-3" aria-label="Schedule">
      <p className="text-sm">
        {daysLabel(s.days)} at {s.time} ({s.timezone}) · {s.enabled ? 'On' : 'Off'} · Sites: {s.sites[0] === 'all' ? 'All' : s.sites.join(', ')}
        {s.enabled && status.nextScheduledAt && <> · next run {parseUtc(status.nextScheduledAt).toLocaleString()} ({s.timezone})</>}
      </p>
      {edit}{editor}
    </section>
  );
}
