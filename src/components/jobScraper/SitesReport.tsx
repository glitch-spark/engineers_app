import { useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';

const rate = (s: api.DaySite) => (s.approved + s.skipped ? `${Math.round((100 * s.approved) / (s.approved + s.skipped))}%` : '–');

/** Per-site counts for the day, folded until opened. */
export default function SitesReport({ day }: { day: string }) {
  const [open, setOpen] = useState(false);
  const { data } = useSWR(['job-scraper-day-sites', day] as const, () => api.getDaySites(day));
  if (!data) return null;
  return (
    <div className="space-y-2">
      <button type="button" className="btn" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Sites ({data.sites.length})</button>
      {open && (
        <div className="table-wrap">
          <table className="min-w-full text-sm">
            <thead className="table-head">
              <tr>{['Site', 'New', 'Shown', 'Approved', 'Skipped', 'Approve rate'].map((h) => <th key={h} className="px-3 py-2 text-left">{h}</th>)}</tr>
            </thead>
            <tbody>
              {data.sites.map((s) => (
                <tr key={s.site}>
                  <td className="px-3 py-2">{s.site}</td><td className="px-3 py-2">{s.new}</td><td className="px-3 py-2">{s.shown}</td>
                  <td className="px-3 py-2">{s.approved}</td><td className="px-3 py-2">{s.skipped}</td><td className="px-3 py-2">{rate(s)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
