import type { ScraperSummary } from '../../api/endpoints';
import LoadingSpinner from '../LoadingSpinner';
import Select from '../Select';

const DAY_OPTIONS = [7, 14, 30].map((d) => ({ value: String(d), label: `Last ${d} days` }));
const HEADERS = ['Site', 'Seen', 'New', '≤1k', 'Unknown'];

type Props = {
  days: number;
  onDays: (days: number) => void;
  summary?: ScraperSummary;
  error?: string;
  onSite: (site: string) => void;
};

export default function SitesTab({ days, onDays, summary, error, onSite }: Props) {
  return (
    <div className="space-y-4">
      <div className="w-48">
        <Select ariaLabel="Period" className="w-full text-sm" value={String(days)} onChange={(v) => onDays(Number(v))} options={DAY_OPTIONS} />
      </div>
      {error ? (
        <p role="alert" className="text-sm text-red-700 dark:text-red-400">Couldn't load the summary: {error}</p>
      ) : !summary ? (
        <LoadingSpinner className="p-6" text="Loading..." />
      ) : (
        <div className="table-wrap">
          <table className="min-w-full text-sm">
            <thead className="table-head">
              <tr>
                {HEADERS.map((h) => (
                  <th key={h} className={`px-3 py-2 font-medium ${h === 'Site' ? 'text-left' : 'text-right'}`}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="row-divider">
              {summary.sites.length === 0 ? (
                <tr><td colSpan={5} className="p-6 text-sm text-muted">No jobs seen in this period.</td></tr>
              ) : summary.sites.map((s) => (
                <tr key={s.site} onClick={() => onSite(s.site)} className="cursor-pointer hover:bg-black/5 dark:hover:bg-white/5">
                  <td className="px-3 py-2">{s.site}</td>
                  <td className="px-3 py-2 text-right">{s.seen}</td>
                  <td className="px-3 py-2 text-right">{s.new}</td>
                  <td className="px-3 py-2 text-right">{s.le1k}</td>
                  <td className="px-3 py-2 text-right">{s.unknown}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
