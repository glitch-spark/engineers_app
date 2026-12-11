import { useEffect, useMemo, useState } from 'react';
import { Check, ExternalLink, Image as ImageIcon, X } from 'lucide-react';
import * as api from '../../api/endpoints';
import Button from '../Button';
import Modal from '../Modal';
import Segmented from '../Segmented';
import SidePanel from '../SidePanel';
import Spinner from '../Spinner';
import { EmptyState, ErrorState } from '../states';
import SubmittedBadge from '../bids/SubmittedBadge';
import { isComplete, reasonLabel } from '../bids/util';
import { safeHref } from '../../lib/safeHref';

type Filter = 'pending' | 'approved' | 'rejected' | 'all';
type View = 'table' | 'shots';

const STATUS_BADGE: Record<api.BidStatus, string> = {
  pending: 'badge-neutral',
  approved: 'badge-success',
  rejected: 'badge-danger',
};

const VIEW_KEY = 'bidders.dayPanel.view';
const VIEWS: { value: View; label: string }[] = [
  { value: 'table', label: 'Table' },
  { value: 'shots', label: 'Screenshots' },
];
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

function Thumb({ bid, large = false }: { bid: api.BidReviewItem; large?: boolean }) {
  const box = large ? 'aspect-video w-full' : 'h-8 w-12';
  return bid.thumbUrl ? (
    <img
      src={bid.thumbUrl}
      alt=""
      loading="lazy"
      decoding="async"
      className={`${box} shrink-0 rounded border border-zinc-200 bg-zinc-100 object-cover object-top dark:border-zinc-700 dark:bg-zinc-800`}
    />
  ) : (
    <span
      className={`${box} flex shrink-0 items-center justify-center rounded border border-dashed border-zinc-300 text-muted dark:border-zinc-700`}
      title="No screenshot uploaded"
    >
      <ImageIcon size={large ? 20 : 12} aria-hidden />
    </span>
  );
}

/** The decision a row is saving (its button shows the spinner; the others wait). */
export type PendingDecision = { id: string; status: api.BidStatus } | null;

/**
 * One day of a bidder's bids in a side panel: status filter, a table with small thumbnails (or a screenshots-only
 * gallery), bulk approve / reject and Approve all complete. A row or card opens the review overlay at that bid, over
 * the bids shown (in the shown order).
 */
export default function DayPanel({
  open,
  title,
  subtitle,
  bids,
  error,
  onRetry,
  retrying = false,
  busy,
  pending = null,
  onClose,
  onReview,
  onDecide,
  onBulk,
  onApproveAllComplete,
  readOnly = false,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  /** Oldest first; undefined while loading. */
  bids?: api.BidReviewItem[];
  error?: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  /** A decision or a bulk run is saving: nothing else can be decided until it is done. */
  busy: boolean;
  /** Which row's decision is saving, so only that row shows it. */
  pending?: PendingDecision;
  onClose: () => void;
  onReview: (bidId: string, ids: string[]) => void;
  onDecide: (bid: api.BidReviewItem, status: api.BidStatus) => void;
  onBulk: (ids: string[], status: api.BidStatus, reason?: api.RejectReason) => Promise<void>;
  onApproveAllComplete: (bids: api.BidReviewItem[]) => void;
  /** My bids (the owner's own bids): nothing to review — no status chips, Status or Checks columns, ticks or
   *  decisions; a click opens the screenshots. */
  readOnly?: boolean;
}) {
  const all = useMemo(() => bids ?? [], [bids]);
  const counts = useMemo(() => {
    const c = { pending: 0, approved: 0, rejected: 0, all: all.length };
    for (const b of all) c[b.status] += 1;
    return c;
  }, [all]);

  const [filter, setFilter] = useState<Filter | null>(null);
  // Pending first when there is something to review; the choice sticks while the panel is open.
  const shownFilter: Filter = readOnly ? 'all' : (filter ?? (counts.pending ? 'pending' : 'all'));
  const [view, setView] = useState<View>(() => {
    try {
      return localStorage.getItem(VIEW_KEY) === 'shots' ? 'shots' : 'table';
    } catch {
      return 'table';
    }
  });
  const chooseView = (v: View) => {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* per-viewer convenience only */
    }
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkReject, setBulkReject] = useState(false);
  // The bulk action that is running ('approved', or the reject reason), for its busy button.
  const [bulkRunning, setBulkRunning] = useState<api.BidStatus | api.RejectReason | null>(null);

  useEffect(() => {
    if (!open) return;
    setSelected(new Set());
  }, [open, title]);
  useEffect(() => setFilter(null), [title]);

  const shown = useMemo(() => (shownFilter === 'all' ? all : all.filter((b) => b.status === shownFilter)), [all, shownFilter]);
  const shownIds = shown.map((b) => b.id);
  const picked = shown.filter((b) => selected.has(b.id));
  const allPicked = shown.length > 0 && picked.length === shown.length;
  const complete = all.filter(isComplete);

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const bulk = async (status: api.BidStatus, reason?: api.RejectReason) => {
    if (busy || bulkRunning) return;
    setBulkRunning(reason ?? status);
    try {
      await onBulk(picked.map((b) => b.id), status, reason);
    } finally {
      setBulkRunning(null);
    }
    setSelected(new Set());
    setBulkReject(false);
  };

  const FILTERS: { value: Filter; label: string; count: number }[] = [
    { value: 'pending', label: 'Pending', count: counts.pending },
    { value: 'approved', label: 'Approved', count: counts.approved },
    { value: 'rejected', label: 'Rejected', count: counts.rejected },
    { value: 'all', label: 'All', count: counts.all },
  ];

  return (
    <SidePanel open={open} wide title={title} subtitle={subtitle} onClose={onClose}>
      <div className="space-y-3">
        <div className={`flex flex-wrap items-center gap-2 ${readOnly ? 'justify-end' : 'justify-between'}`}>
          {!readOnly && (
            <Segmented
              label="Status"
              size="sm"
              value={shownFilter}
              options={FILTERS}
              onChange={(f) => {
                setFilter(f);
                setSelected(new Set());
              }}
            />
          )}
          <Segmented label="View" size="sm" value={view} options={VIEWS} onChange={chooseView} />
        </div>

        {readOnly ? (
          <p className="text-xs text-muted">{all.length} {all.length === 1 ? 'bid' : 'bids'} · click one to see its screenshots</p>
        ) : (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {picked.length > 0 ? (
            <>
              <span className="font-medium text-strong">{picked.length} selected</span>
              <Button
                variant="success"
                size="sm"
                icon={<Check size={14} aria-hidden />}
                disabled={busy}
                busy={bulkRunning === 'approved'}
                busyLabel="Approving…"
                onClick={() => void bulk('approved')}
              >
                Approve
              </Button>
              <Button variant="outline" size="sm" icon={<X size={14} aria-hidden />} disabled={busy} onClick={() => setBulkReject(true)}>
                Reject…
              </Button>
              <button type="button" className="link text-xs" onClick={() => setSelected(new Set())}>Clear</button>
            </>
          ) : (
            <span className="text-muted">Click a bid to review it full screen · tick rows to approve or reject several</span>
          )}
          {counts.pending > 0 && (
            <Button
              size="sm"
              className="ml-auto"
              disabled={busy || complete.length === 0}
              title="Pending bids with a Submit screenshot and every upload confirmed"
              onClick={() => onApproveAllComplete(complete)}
            >
              Approve all complete ({complete.length})
            </Button>
          )}
        </div>
        )}

        {error ? (
          <ErrorState compact title="Couldn't load bids" error={error} onRetry={onRetry} retrying={retrying} />
        ) : !bids ? (
          <div className="space-y-2" aria-busy="true">
            <span role="status" className="sr-only">Loading bids…</span>
            {Array.from({ length: 6 }, (_, i) => <div key={i} aria-hidden="true" className="skeleton h-10 w-full animate-pulse" />)}
          </div>
        ) : shown.length === 0 ? (
          <EmptyState
            compact
            title={readOnly ? 'No bids in this period' : all.length === 0 ? 'No bid records this day.' : `No ${shownFilter} bids this day.`}
          />
        ) : view === 'table' ? (
          <div className="table-wrap">
            <table className="min-w-[720px] w-full text-sm">
              <thead className="table-head">
                <tr>
                  <th scope="col" className={`w-8 px-3 py-2 ${readOnly ? 'hidden' : ''}`}>
                    <input
                      type="checkbox"
                      aria-label="Select all shown bids"
                      checked={allPicked}
                      onChange={() => setSelected(allPicked ? new Set() : new Set(shownIds))}
                    />
                  </th>
                  <th scope="col" className="px-2 py-2">Time</th>
                  <th scope="col" className="px-2 py-2"><span className="sr-only">Screenshot</span></th>
                  <th scope="col" className="px-2 py-2">Job</th>
                  {!readOnly && <th scope="col" className="px-2 py-2">Checks</th>}
                  {!readOnly && <th scope="col" className="px-2 py-2">Status</th>}
                  {!readOnly && <th scope="col" className="px-2 py-2 text-right"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                {shown.map((b) => {
                  const saving = pending?.id === b.id ? pending.status : null;
                  return (
                    <tr
                      key={b.id}
                      className={`table-row cursor-pointer ${selected.has(b.id) ? 'bg-sky-50/60 dark:bg-sky-950/30' : ''}`}
                      onClick={() => onReview(b.id, shownIds)}
                    >
                      <td className={`px-3 py-1.5 ${readOnly ? 'hidden' : ''}`} onClick={(e) => e.stopPropagation()}>
                        <input
                          type="checkbox"
                          aria-label={`Select ${b.jobTitle || 'bid'}`}
                          checked={selected.has(b.id)}
                          onChange={() => toggle(b.id)}
                        />
                      </td>
                      <td className="whitespace-nowrap px-2 py-1.5 text-xs tabular-nums text-muted">{time(b.firstAt)}</td>
                      <td className="px-2 py-1.5"><Thumb bid={b} /></td>
                      <td className="max-w-[16rem] px-2 py-1.5">
                        <button
                          type="button"
                          className="block max-w-full truncate text-left font-medium text-strong underline-offset-2 hover:underline focus-ring"
                          onClick={(e) => { e.stopPropagation(); onReview(b.id, shownIds); }}
                        >
                          {b.jobTitle || 'Untitled job'}
                        </button>
                        {readOnly && b.profileName && <span className="block text-xs text-muted">{b.profileName}</span>}
                        {safeHref(b.jobUrl) ? (
                          <a
                            href={safeHref(b.jobUrl)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="inline-flex max-w-full items-start gap-1 text-xs text-muted hover:underline"
                          >
                            <span className="break-all">{b.jobUrl}</span>
                            <ExternalLink size={10} aria-hidden className="mt-0.5 shrink-0" />
                          </a>
                        ) : (
                          <span className="break-all text-xs text-muted">{b.jobUrl}</span>
                        )}
                      </td>
                      {!readOnly && <td className="px-2 py-1.5">
                        <div className="flex flex-wrap gap-1 whitespace-nowrap">
                          <SubmittedBadge bid={b} />
                          {b.missingUploads > 0 && <span className="badge-warning">Missing upload</span>}
                        </div>
                      </td>}
                      {!readOnly && <td className="px-2 py-1.5">
                        <div className="flex flex-wrap gap-1">
                          <span className={STATUS_BADGE[b.status]}>{b.status}</span>
                          {b.status === 'rejected' && b.rejectReason && (
                            <span className="badge-danger" title={b.note ?? undefined}>{reasonLabel(b.rejectReason)}</span>
                          )}
                        </div>
                      </td>}
                      {!readOnly && <td className="whitespace-nowrap px-2 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          className="btn-icon text-emerald-700 dark:text-emerald-400"
                          disabled={busy || b.status === 'approved'}
                          aria-busy={saving === 'approved' || undefined}
                          aria-label={`Approve ${b.jobTitle || 'bid'}`}
                          title="Approve"
                          onClick={() => onDecide(b, 'approved')}
                        >
                          {saving === 'approved' ? <Spinner size="xs" /> : <Check size={16} aria-hidden />}
                        </button>
                        <button
                          type="button"
                          className="btn-icon text-red-700 dark:text-red-400"
                          disabled={busy}
                          aria-busy={saving === 'rejected' || undefined}
                          aria-label={`Reject ${b.jobTitle || 'bid'}`}
                          title="Reject"
                          onClick={() => onDecide(b, 'rejected')}
                        >
                          {saving === 'rejected' ? <Spinner size="xs" /> : <X size={16} aria-hidden />}
                        </button>
                      </td>}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {shown.map((b) => (
              <li key={b.id}>
                <button
                  type="button"
                  className="panel block w-full overflow-hidden p-0 text-left transition hover:ring-2 hover:ring-sky-500 focus-ring"
                  onClick={() => onReview(b.id, shownIds)}
                >
                  <Thumb bid={b} large />
                  <span className="block space-y-1 p-2">
                    <span className="block truncate text-sm font-medium text-strong">{b.jobTitle || 'Untitled job'}</span>
                    <span className="flex flex-wrap items-center gap-1 text-xs">
                      <span className="text-muted">{time(b.firstAt)}</span>
                      {!readOnly && <span className={STATUS_BADGE[b.status]}>{b.status}</span>}
                      {!readOnly && !b.submittedAt && <span className="badge-warning">Not submitted</span>}
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Modal open={bulkReject} onClose={() => setBulkReject(false)} title={`Reject ${picked.length} bids`} size="sm" busy={!!bulkRunning}>
        <p className="mb-3 text-sm text-body">Choose the reason for all of them. (Other needs a note, so reject those one at a time.)</p>
        <div className="grid grid-cols-2 gap-2">
          {api.REJECT_REASONS.filter((r) => r.value !== 'other').map((r) => (
            <Button
              key={r.value}
              variant="outline"
              size="sm"
              disabled={busy || !!bulkRunning}
              busy={bulkRunning === r.value}
              busyLabel="Rejecting…"
              onClick={() => void bulk('rejected', r.value)}
            >
              {r.label}
            </Button>
          ))}
        </div>
      </Modal>
    </SidePanel>
  );
}
