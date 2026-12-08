import { useState } from 'react';
import type { ScraperStatus } from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { daysLabel, parseUtc } from '../../lib/jobScraperFilters';
import ScheduleModal from './ScheduleModal';

/** One short line ("Next run Mon 22:00 (Chicago) · Mon–Fri") and Edit schedule (admins) for the Scraper side panel. */
export default function ScheduleCard({ status, sites, onSaved }: { status: ScraperStatus; sites: string[]; onSaved: () => void }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const s = status.schedule;
  const editor = open && <ScheduleModal schedule={s} sites={sites} onClose={() => setOpen(false)} onSaved={() => { setOpen(false); onSaved(); }} />;
  const edit = user?.role === 'admin' && <button type="button" className="link" onClick={() => setOpen(true)}>Edit schedule</button>;
  const next = s.enabled && status.nextScheduledAt
    ? `Next run ${parseUtc(status.nextScheduledAt).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: s.timezone })} (${s.timezone.split('/').pop()!.replace(/_/g, ' ')})`
    : 'Schedule off';
  return <>
    <span>{next} · {daysLabel(s.days)}{s.sites[0] === 'all' ? '' : ` · ${s.sites.join(', ')}`}</span>
    {edit}{editor}
  </>;
}
