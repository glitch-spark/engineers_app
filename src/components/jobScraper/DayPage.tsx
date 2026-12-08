import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import { parseUtc } from '../../lib/jobScraperFilters';
import PageHeader from '../PageHeader';
import SitesReport from './SitesReport';
import { PILL_OK, PILL_PLAIN, PILL_WARN, aiLine } from './DaysList';
import DayReview from './DayReview';
import RunDetail from './RunDetail';
import { isActive } from './runStatus';

const n = (x: number) => x.toLocaleString('en-US');
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function duration(from: string | null, to: string | null) {
  if (!from) return null;
  const mins = Math.max(0, Math.round(((to ? parseUtc(to) : new Date()).getTime() - parseUtc(from).getTime()) / 60_000));
  const h = Math.floor(mins / 60);
  return h ? `${h} h ${mins % 60} m` : `${mins} m`;
}

function DayHeader({ info, onExport, onChanged }: { info: api.ScrapeDay; onExport: () => void; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [panel, setPanel] = useState(false);
  const [picked, setPicked] = useState('');
  const s = info.scrape;
  const running = !!s && isActive(s);
  const parts = s ? [running ? `${s.sitesDone}/${s.sitesTotal} sites` : `${s.sitesTotal} sites`, duration(s.startedAt, s.finishedAt)] : [];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        {s ? <span className={s.status === 'done' ? PILL_OK : running ? PILL_PLAIN : PILL_WARN}>scrape {s.status}</span> : <span className="text-muted">no scrape</span>}
        <span className="text-muted">{[...parts, `${n(info.newJobs)} new`, aiLine(info.ai)].filter(Boolean).join(' · ')}</span>
        {!!s?.limits.length && (
          <button type="button" className={PILL_WARN} aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {s.limits.length} {s.limits.length === 1 ? 'limit' : 'limits'} ▾
          </button>
        )}
        {!!s?.runIds.length && (
          <>
            {s.runIds.length > 1 && (
              <select aria-label="Run" className="input" value={s.runIds.includes(picked) ? picked : s.runIds[0]} onChange={(e) => setPicked(e.target.value)}>
                {s.runIds.map((id, i) => <option key={id} value={id}>{i === 0 ? 'Latest run' : `Run ${s.runIds.length - i}`}</option>)}
              </select>
            )}
            <button type="button" className="btn" onClick={() => setPanel(true)}>Run details ▾</button>
          </>
        )}
        <span className="flex-1" />
        <button type="button" className="btn" onClick={onExport}>Export filtered…</button>
        {info.approved > 0 ? (
          <Link className="btn btn-primary" to={`/job-applies?day=${encodeURIComponent(info.day)}`}>Start Job Applies ({n(info.approved)} approved)</Link>
        ) : (
          <button type="button" className="btn btn-primary" disabled title="Approve some jobs first, then start Job Applies from this day">Start Job Applies (0 approved)</button>
        )}
        <span className="text-muted">Sheet tab: auto-updated</span>
      </div>
      {panel && s && <RunDetail runId={s.runIds.includes(picked) ? picked : s.runIds[0]} onClose={() => setPanel(false)} onChanged={onChanged} />}
      {open && s && <ul className="list-disc pl-5 text-xs text-muted">{s.limits.map((l) => <li key={l}>{l}</li>)}</ul>}
    </div>
  );
}

/** `/job-scraper/days/:day`: one person reviews the day's new jobs for the team. */
export default function DayPage() {
  const { day = '' } = useParams();
  const { mutate } = useSWRConfig();
  const { data: info, error: infoError } = useSWR(['job-scraper-day', day] as const, () => api.getScrapeDay(day), {
    refreshInterval: (d) => (d?.scrape && isActive(d.scrape) ? 5000 : 0),
  });
  const [exportDay, setExportDay] = useState(''); // the day the modal was opened for; another day closes it

  return (
    <div className="space-y-4">
      <PageHeader title={day} backTo="/job-scraper" />
      {info && <DayHeader key={day} info={info} onExport={() => setExportDay(day)} onChanged={() => void mutate(['job-scraper-day', day])} />}
      {infoError && <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load this day: {errText(infoError)}</p>}
      <SitesReport day={day} />
      <DayReview day={day} exporting={exportDay === day} onExportClose={() => setExportDay('')} />
    </div>
  );
}
