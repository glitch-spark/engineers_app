import { useState } from 'react';
import { FileDown } from 'lucide-react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { CallerPayout } from '../../api/endpoints';
import Modal from '../../components/Modal';
import { downloadCallerPayout } from '../../lib/callerPayoutPdf';
import { filterDays, type InterviewFilters } from '../../lib/interviewFilters';
import { notify } from '../../lib/notify';
import { useCallers } from '../../lib/useCallers';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';

function PayoutForm({ row, start, end }: { row: CallerPayout; start: string; end: string }) {
  const [exporting, setExporting] = useState(false);

  const exportPdf = async () => {
    setExporting(true);
    try {
      await downloadCallerPayout(row, { start, end });
    } catch (err) {
      notify.error(err, `Failed to export the PDF for ${row.name}`);
    } finally {
      setExporting(false);
    }
  };

  const results: [string, string][] = [
    ['Done', String(row.done)], ['Passed', String(row.passed)], ['Rejected', String(row.rejected)],
    ['Awaiting', String(row.awaiting)], ['Pass rate', row.passRate == null ? '—' : `${Math.round(row.passRate * 100)}%`],
  ];
  return (
    <div className="space-y-4">
      <ul aria-label="Results" className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {results.map(([label, value]) => (
          <li key={label} className="rounded-lg border border-zinc-200 px-2 py-1.5 text-center dark:border-zinc-800">
            <span className="block text-xs text-muted">{label}</span>
            <span className="block text-base font-semibold tabular-nums text-strong">{value}</span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-muted">
        The PDF is for {row.name} only: the results, then the feedback on each of the {row.done} interviews.
      </p>
      <div className="flex justify-end">
        <button type="button" className="btn" disabled={exporting} aria-label={`Export PDF for ${row.name}`} onClick={() => void exportPdf()}>
          {exporting ? 'Exporting…' : 'Export PDF'}
        </button>
      </div>
    </div>
  );
}

/** Caller interviews → "Export PDF": one caller's results for the page's date range and their PDF (statement + the feedback on each interview). Admins and interview managers only. */
export default function CallerPayoutDialog({ open, period, callerId, onClose }: {
  open: boolean;
  /** The page's date range, YYYY-MM-DD inclusive. */
  period: { from: string; to: string };
  /** The page's Caller filter ('' = none): the caller the dialog opens on when they have results. */
  callerId: string;
  onClose: () => void;
}) {
  const key = open ? ['caller-payouts', period.from, period.to] : null;
  const { data, error } = useSWR(key, () => api.getCallerPayouts(period.from, period.to));
  const [picked, setPicked] = useState<string>('');
  const callers = data?.callers ?? [];
  const current = callers.find((c) => c.callerId === (picked || callerId)) ?? callers[0];

  return (
    <Modal open={open} onClose={onClose} title="Export PDF">
      <div className="space-y-4">
        <p className="text-sm text-muted">{`Period: ${period.from} – ${period.to} (the page's date range)`}</p>
        {error ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">Could not load the caller results.</p>
        ) : !data ? (
          <p role="status" className="text-sm text-muted">Loading…</p>
        ) : !current ? (
          <p className="text-sm text-muted">No caller interviews with a result in this period.</p>
        ) : (
          <>
            <div>
              <label htmlFor="payout-caller" className="mb-1 block text-sm font-medium text-strong">Caller</label>
              <select id="payout-caller" className="input w-full text-sm" value={current.callerId} onChange={(e) => setPicked(e.target.value)}>
                {callers.map((c) => <option key={c.callerId} value={c.callerId}>{c.name}</option>)}
              </select>
            </div>
            <PayoutForm key={`${current.callerId}|${data.start}|${data.end}`} row={current} start={data.start} end={data.end} />
          </>
        )}
      </div>
    </Modal>
  );
}

/** The button next to the date range on Caller interviews (admins and interview managers only); disabled while the date
 * range is invalid. */
export function CallerPayoutButton({ filters }: { filters: Pick<InterviewFilters, 'range' | 'from' | 'to' | 'caller'> }) {
  const { canManage } = useCallers();
  const { tz } = useInterviewTimezone();
  const [open, setOpen] = useState(false);
  if (!canManage) return null;
  const days = filterDays(filters, new Date(), tz);
  return (
    <>
      <button type="button" className="inline-flex h-[38px] items-center justify-center gap-1.5 rounded-xl bg-zinc-700 px-3.5 text-sm font-semibold text-white transition hover:bg-zinc-800 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 dark:bg-zinc-600 dark:hover:bg-zinc-500 dark:focus-visible:ring-sky-400 dark:focus-visible:ring-offset-zinc-950" disabled={!days}
        title={days ? "Export a caller's interviews and feedback for this date range" : 'Pick a valid date range first'}
        onClick={() => setOpen(true)}>
        <FileDown size={16} aria-hidden />Export PDF
      </button>
      {days && open && <CallerPayoutDialog open period={days} callerId={filters.caller ?? ''} onClose={() => setOpen(false)} />}
    </>
  );
}
