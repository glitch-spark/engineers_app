import { useEffect, useRef, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { formatDateTime } from '../../lib/dates';
import { notify } from '../../lib/notify';
import Button from '../Button';
import Pagination from '../Pagination';
import Select from '../Select';
import SearchFilter from '../filters/SearchFilter';
import { EmptyState, TableStateRow } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import CompanyLine from './CompanyLine';
import { JobTitle } from './openPostings';
import { BulkBar } from '../jobScraper/ReviewTable';
import JobPanel, { stepJob } from '../jobScraper/JobPanel';

type Action = 'approve' | 'back' | 'skip';
const DONE: Record<Action, string> = { approve: 'moved to To tailor', back: 'sent back to To review', skip: 'skipped' };
const COLS = 5;
const n = (x: number) => x.toLocaleString('en-US');
const jobs_ = (x: number) => `${n(x)} ${x === 1 ? 'job' : 'jobs'}`;

/**
 * The Approved step: the day's reviewer approvals waiting for a review lead's check. Everyone sees the list (who
 * approved what, when); leads move jobs to To tailor, send them back to To review, or skip them, per job, for the
 * ticked ones, or all at once. Its own filters only (search, Approved by): a job approved under other filters stays.
 * A job opens in the job panel beside the list: leads edit and decide it there, anyone else reads it.
 */
export default function ApprovedList({ day, onChanged, onCount }: {
  day: string;
  /** Jobs moved on: the page syncs To tailor and refreshes its counts. */
  onChanged: () => void;
  /** The list's total, for the step pill. */
  onCount?: (count: number) => void;
}) {
  const lead = !!useAuth().user?.canLeadReview;
  const [q, setQ] = useState('');
  const [by, setBy] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const params: Record<string, string> = {
    review: 'proposed', closed: 'show', page: String(page), limit: String(limit), ...(q.trim() && { q: q.trim() }), ...(by && { proposedBy: by }),
  };
  const key = JSON.stringify(params);
  const { data, error, isLoading, isValidating, mutate } = useSWR(['approved-list', day, key] as const,
    () => api.listDayJobs(day, params).then((r) => ({ ...r, key })), { keepPreviousData: true, refreshInterval: 30_000, revalidateOnFocus: true });
  const { data: people } = useSWR('job-scraper-reviewers', api.listReviewers);
  const loaded = data?.key === key;
  const failed = !!error && !loaded;
  const jobs = failed ? [] : data?.jobs ?? [];
  const total = loaded ? data.pagination.total : 0;
  useEffect(() => { if (loaded && onCount) onCount(data.pagination.total); }, [loaded, data, onCount]);

  // one action at a time: `busy` names it (`approve:<id>`, `bulk-back`, …) so only the pressed button spins
  const [busy, setBusy] = useState<string | null>(null);
  const busyRef = useRef<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [ask, askDialog] = useConfirmDialog();
  // The job open in the panel, for this list as shown (another search or page closes it).
  const [open, setOpen] = useState<{ key: string; id: string | null }>({ key, id: null });
  const openId = open.key === key ? open.id : null;
  const setOpenId = (id: string | null) => setOpen({ key, id });
  const panelDirty = useRef(false);
  const ids = jobs.map((j) => j.id);
  const openRow = (id: string) => {
    if (id === openId) return;
    if (!panelDirty.current) return setOpenId(id);
    void ask({ title: 'Discard changes?', body: <p>You have unsaved edits to this job.</p>, confirmLabel: 'Discard', tone: 'danger', action: async () => setOpenId(id) });
  };
  const panelChanged = () => { void mutate(); onChanged(); };

  async function act(action: Action, ids: string[] | undefined, busyKey: string, rethrow = false) {
    if (busyRef.current) return;
    busyRef.current = busyKey;
    setBusy(busyKey);
    try {
      const r = await api.finalReview(day, { action, ...(ids && { ids }) });
      notify.success(`${jobs_(r.updated)} ${DONE[action]}`);
      setSel(new Set());
      await mutate();
      onChanged();
    } catch (e) {
      if (rethrow) throw e; // the confirm dialog shows it
      notify.error(e, "Couldn't update the jobs");
    } finally {
      busyRef.current = null;
      setBusy(null);
    }
  }
  const moveAll = () => void ask({
    title: `Move all ${n(total)} to To tailor?`,
    body: <p>Every job waiting here on {day} goes to everyone&apos;s To tailor.</p>,
    confirmLabel: `Move ${jobs_(total)}`, busyLabel: 'Moving…', tone: 'default',
    action: () => act('approve', undefined, 'all-approve', true),
  });

  const working = busy !== null;
  const filtered = !!q.trim() || !!by;
  const picked = [...sel].filter((id) => jobs.some((j) => j.id === id));
  const toggle = (id: string, on: boolean) => setSel((s) => { const next = new Set(s); if (on) next.add(id); else next.delete(id); return next; });
  const reviewerOptions = [{ value: '', label: 'Everyone' }, ...(people?.reviewers ?? []).map((r) => ({ value: r.name, label: r.name }))];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <SearchFilter label="Search" hideLabel value={q} onChange={(v) => { setQ(v); setPage(1); }} placeholder="Title or company…" maxLength={100} />
        <div className="w-48">
          <Select label="Approved by" value={by} onChange={(v) => { setBy(v); setPage(1); }} options={reviewerOptions} />
        </div>
        <span className="ml-auto flex items-center gap-2">
          {/* "Move all" moves every job waiting on the day, so it's only offered when the list shows all of them */}
          {lead ? (filtered ? total > 0 && <span className="text-sm text-muted">Tick jobs to move them; clear the search to move all</span> : total > 0 && (
            <Button variant="success" size="sm" busy={busy === 'all-approve'} busyLabel="Moving…" disabled={working} onClick={moveAll}>
              Move all {n(total)} to To tailor
            </Button>
          )) : <span className="text-sm text-muted">Waiting for a review lead&apos;s check</span>}
        </span>
      </div>
      {lead && picked.length > 0 && (
        <BulkBar count={picked.length} onClear={() => setSel(new Set())} urls={picked.map((id) => jobs.find((j) => j.id === id)?.url ?? null)}>
          <Button variant="success" size="sm" busy={busy === 'bulk-approve'} busyLabel="Moving…" disabled={working} onClick={() => void act('approve', picked, 'bulk-approve')}>
            Move {picked.length} to To tailor
          </Button>
          <Button variant="outline" size="sm" busy={busy === 'bulk-back'} busyLabel="Sending back…" disabled={working} onClick={() => void act('back', picked, 'bulk-back')}>
            Send back {picked.length}
          </Button>
          <Button variant="outline" size="sm" busy={busy === 'bulk-skip'} busyLabel="Skipping…" disabled={working} onClick={() => void act('skip', picked, 'bulk-skip')}>
            Skip {picked.length}
          </Button>
        </BulkBar>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_420px]">
      <div className="table-wrap refresh-region min-w-0" aria-busy={(!!data && !loaded && !error) || undefined}>
        <table className="w-full text-left">
          <thead className="table-head">
            <tr>
              <th scope="col" className="w-8 py-2.5 pl-4 pr-2"><span className="sr-only">Select</span></th>
              <th scope="col" className="px-2 py-2.5">Job</th>
              <th scope="col" className="px-2 py-2.5">Approved by</th>
              <th scope="col" className="px-2 py-2.5">When</th>
              <th scope="col" className="py-2.5 pl-2 pr-4 text-right"><span className="sr-only">Actions</span></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {jobs.length === 0 ? (
              <TableStateRow colSpan={COLS} loading={isLoading} error={failed ? error : undefined} errorTitle="Couldn't load the approved jobs"
                onRetry={() => void mutate()} retrying={isValidating}
                empty={<EmptyState compact title={q || by ? 'No approved jobs match' : 'Nothing waiting for a check'}
                  description={q || by ? 'Try another search or reviewer.' : 'Jobs reviewers approve on To review show up here.'} />} />
            ) : jobs.map((j) => {
              const label = j.title || j.url;
              const pressed = (a: Action) => busy === `${a}:${j.id}`;
              return (
                <tr key={j.id} className={`relative align-top ${j.id === openId ? 'bg-sky-50 dark:bg-sky-950/30' : ''}`}>
                  <td className="w-8 py-3 pl-4 pr-2">
                    {lead && <input type="checkbox" className="relative z-10 mt-0.5 h-4 w-4" aria-label={`Select ${label}`} checked={sel.has(j.id)}
                      onChange={(e) => toggle(j.id, e.target.checked)} />}
                  </td>
                  <td className="px-2 py-3">
                    <span className="relative z-10"><JobTitle url={j.url} label={j.title || '(no title)'} /></span>
                    <button type="button" aria-current={j.id === openId || undefined} onClick={() => openRow(j.id)}
                      className="mt-0.5 block cursor-pointer break-words text-left text-sm text-body outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-sky-600 dark:focus-visible:after:ring-sky-400">
                      <CompanyLine company={j.company} location={j.location} employerHidden={j.employerHidden} />
                      <span className="sr-only">, show details</span>
                    </button>
                  </td>
                  <td className="px-2 py-3 text-sm text-body">{j.proposedBy ?? '—'}</td>
                  <td className="whitespace-nowrap px-2 py-3 text-sm text-muted">{j.proposedAt ? formatDateTime(j.proposedAt) : '—'}</td>
                  <td className="whitespace-nowrap py-2.5 pl-2 pr-4 text-right">
                    {lead && (
                      <span className="relative z-10 inline-flex gap-1.5">
                        <Button variant="outline" size="sm" busy={pressed('back')} busyLabel="Sending back…" disabled={working}
                          aria-label={`Send ${label} back to To review`} onClick={() => void act('back', [j.id], `back:${j.id}`)}>Send back</Button>
                        <Button variant="outline" size="sm" busy={pressed('skip')} busyLabel="Skipping…" disabled={working}
                          aria-label={`Skip ${label}`} onClick={() => void act('skip', [j.id], `skip:${j.id}`)}>Skip</Button>
                        <Button variant="success" size="sm" busy={pressed('approve')} busyLabel="Moving…" disabled={working}
                          aria-label={`Move ${label} to To tailor`} onClick={() => void act('approve', [j.id], `approve:${j.id}`)}>Move to To tailor</Button>
                      </span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
        <div className="lg:sticky lg:top-20">
          {openId ? (
            <JobPanel key={openId} id={openId} step="approved" canDecide={lead} when={`on ${day}`} onClose={() => setOpenId(null)}
              onMove={(d) => setOpenId(stepJob(ids, openId, d))} onAdvance={() => setOpenId(stepJob(ids, openId, 1, true))}
              onChanged={panelChanged} onDirty={(d) => { panelDirty.current = d; }} />
          ) : <aside aria-label="Job details" className="panel p-5 text-sm text-body">Click a job to read it here.</aside>}
        </div>
      </div>
      {!failed && total > 0 && (
        <Pagination info={data?.pagination} loading={!loaded} onPage={setPage} pageSize={limit} onPageSize={(l) => { setLimit(l); setPage(1); }}
          label="Approved jobs pagination" />
      )}
      {askDialog}
    </div>
  );
}
