import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import type { TeamWeekRowIn, TeamWeekUser } from '../../api/endpoints';
import { friendlyMessage, notify } from '../../lib/notify';
import { PLAN_KEYS } from '../../lib/planView';
import { addDays, dateParam, parseDateParam } from '../../lib/reportWeek';
import { GOAL_COLS as COLS, goalTotals, type GoalField as Field } from '../../lib/weekSplit';
import ActionMenu from '../ActionMenu';
import Button from '../Button';
import { SkeletonTable } from '../LoadingSpinner';
import Modal from '../Modal';
import { EmptyState, ErrorState } from '../states';
import { useUnsavedGuard } from '../LeaveGuard';

/** A number input without spinners, its digits right-aligned. */
const NUMBER_FIELD = 'w-24 text-right tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

/** What the admin types per person, as text so a half-typed number stays on screen. */
type Row = Record<Field, string>;
type Rows = Record<string, Row>;

const fmt = (n: number) => n.toLocaleString('en-US');
const num = (s: string) => Math.max(0, Math.floor(Number(s)) || 0);
/** The first run of digits, at most seven: "1.5" is 1, never 15. */
const digits = (v: string) => (v.match(/\d+/)?.[0] ?? '').slice(0, 7);
const nameOf = (u: TeamWeekUser) => u.name || u.userId;

const rowOf = (u: Pick<TeamWeekUser, 'goal' | 'satGoal'>): Row => {
  const t = goalTotals(u.goal, u.satGoal);
  return { weekday: String(t.weekday), sat: String(t.saturday), bidder: String(u.goal.bidsBidder), interviews: String(u.goal.interviewsSelf) };
};
const same = (a: Row, b: Row) => COLS.every(({ field }) => num(a[field]) === num(b[field]));
const edited = (u: TeamWeekUser, r: Row) => !same(r, rowOf(u));
/** Edited rows go, and so does a row with numbers but no saved plan; an empty one with no plan stays empty. */
const toSend = (u: TeamWeekUser, r: Row) => edited(u, r) || (!u.exists && COLS.some(({ field }) => num(r[field]) > 0));

/** `satGoal` is deliberately one-way: once pinned it is never cleared back to null (the contract allows null; nothing emits it).
 *  Saturday is sent only when the admin changed it, or changed Mon–Fri while it was the implied even share
 *  (the share moves with the total, so it is pinned at the number on screen). */
function toRow(u: TeamWeekUser, r: Row): TeamWeekRowIn {
  const was = goalTotals(u.goal, u.satGoal);
  const [weekday, sat] = [num(r.weekday), num(r.sat)];
  const row: TeamWeekRowIn = { userId: u.userId, goal: { bidsSelf: weekday + sat, bidsBidder: num(r.bidder), interviewsSelf: num(r.interviews) } };
  if (sat !== was.saturday || (was.evenSat && weekday !== was.weekday)) row.satGoal = { bidsSelf: sat, bidsBidder: u.satGoal?.bidsBidder ?? null };
  return row;
}

const planText = (u: TeamWeekUser) =>
  !u.goal.bidsSelf && !u.goal.bidsBidder && !u.goal.interviewsSelf ? '—'
    : u.plannedDays >= 6 ? 'All six days planned'
      : u.plannedDays > 0 ? `${u.plannedDays} of 6 days planned` : 'No days planned yet';

const TD = 'px-3 py-2 align-middle';
const PIN = 'sticky left-0 z-10 bg-white dark:bg-zinc-950';
const PIN_HEAD = 'sticky left-0 z-10 bg-zinc-50 dark:bg-zinc-900';

/** Admin: the week's four goals per person, saved in one go. */
export default function GoalGrid({ week, onDirtyChange, onCancel, onSaved }: {
  week: string;
  onDirtyChange?: (dirty: boolean) => void;
  /** Cancel was pressed; typed numbers may be unsaved (see `onDirtyChange`), so the parent asks before closing. */
  onCancel: () => void;
  /** Every row saved. */
  onSaved: () => void;
}) {
  const prevWeek = dateParam(addDays(parseDateParam(week) ?? new Date(), -7));
  const [base, setBase] = useState<TeamWeekUser[] | null>(null);
  const [rows, setRows] = useState<Rows>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingNow = useRef(false); // for the Undo toasts, which keep the render they were made in
  const { mutate: mutateAll } = useSWRConfig();
  const [bulk, setBulk] = useState<{ col: (typeof COLS)[number]; value: string } | null>(null);
  const bulkId = useId();
  const titleId = useId();
  const firstInput = useRef<HTMLInputElement>(null);
  const undoToasts = useRef<string[]>([]);

  const users = base ?? [];
  const sending = users.filter((u) => rows[u.userId] && toSend(u, rows[u.userId]));
  const dirty = users.some((u) => rows[u.userId] && edited(u, rows[u.userId])); // what the admin typed; `sending` is the save filter only
  const cur = useSWR(['team-week', week], () => api.getTeamWeek(week), { revalidateOnFocus: !dirty, revalidateOnReconnect: !dirty });
  const prev = useSWR(['team-week', prevWeek], () => api.getTeamWeek(prevWeek), { revalidateOnFocus: false });
  const prevUsers = prev.data?.users;

  // A re-read replaces what is typed only when nothing is waiting to be saved (typed rows of a failed save stay).
  useEffect(() => {
    const fresh = cur.data?.users;
    if (!fresh) return;
    setBase(fresh);
    setRows((r) => (dirty ? r : Object.fromEntries(fresh.map((u) => [u.userId, rowOf(u)]))));
  }, [cur.data]);

  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // An Undo toast stays until used: one for a closed form would do nothing.
      undoToasts.current.forEach((id) => notify.dismiss(id));
    };
  }, []);

  // The button that opened the form is gone, and focus with it: start on the first number.
  const ready = !!base?.length;
  useEffect(() => {
    if (ready && document.activeElement === document.body) firstInput.current?.focus();
  }, [ready]);

  useUnsavedGuard(dirty);

  const title = <h2 id={titleId} className="section-title mr-auto">Set weekly goals</h2>;
  const cancel = <Button variant="outline" disabled={saving} onClick={onCancel}>Cancel</Button>;

  if (!cur.data || !base || !users.length) {
    return (
      <section className="space-y-3" aria-labelledby={titleId}>
        <div className="flex flex-wrap items-center gap-3">{title}{cancel}</div>
        {cur.error && !cur.data ? (
          <ErrorState title="Couldn't load the team" error={cur.error} onRetry={() => void cur.mutate()} retrying={cur.isValidating} />
        ) : !cur.data || !base ? (
          <div className="table-wrap p-4" aria-busy="true">
            <span role="status" className="sr-only">Loading the week's goals…</span>
            <SkeletonTable rows={5} />
          </div>
        ) : (
          <EmptyState title="No teammates yet" description="People show up here once an admin approves their account." />
        )}
      </section>
    );
  }

  const rowFor = (u: TeamWeekUser) => rows[u.userId] ?? rowOf(u);
  const setField = (id: string, f: Field, v: string) => {
    // A teammate who arrived in a later read has no row yet: start from the saved numbers, never from zeros.
    setRows((r) => ({ ...r, [id]: { ...(r[id] ?? rowOf(users.find((u) => u.userId === id)!)), [f]: digits(v) } }));
    setErrors((e) => (e[id] ? Object.fromEntries(Object.entries(e).filter(([k]) => k !== id)) : e));
  };
  const lastWeek = (u: TeamWeekUser) => prevUsers?.find((p) => p.userId === u.userId && p.exists);
  const totals = (f: Field) => users.reduce((s, u) => s + num(rowFor(u)[f]), 0);

  /** Applies `next` and offers to put the numbers back. */
  const withUndo = (msg: string, next: Rows) => {
    const before = rows;
    setRows(next);
    undoToasts.current.push(notify.action(msg, 'Undo', () => { if (!savingNow.current) setRows(before); }));
  };

  const apply = (e: FormEvent) => {
    e.preventDefault();
    if (!bulk || saving) return;
    const n = String(num(bulk.value));
    withUndo(`${bulk.col.label} set to ${fmt(Number(n))} for everyone`, Object.fromEntries(users.map((u) => [u.userId, { ...rowFor(u), [bulk.col.field]: n }])));
    setBulk(null);
  };

  const copyLast = () =>
    withUndo('Copied last week into every row', Object.fromEntries(users.map((u) => {
      const p = lastWeek(u);
      return [u.userId, p ? rowOf(p) : rowFor(u)];
    })));

  const save = async () => {
    if (saving) return;
    savingNow.current = true;
    setSaving(true);
    setSaveError(null);
    const sent = sending.map((u) => toRow(u, rows[u.userId]));
    try {
      const res = await api.putTeamWeek(week, sent);
      // Forget what was read before the save (nothing here shows it), so the old goals don't flash up afterwards.
      void mutateAll((key) => Array.isArray(key) && PLAN_KEYS.includes(key[0]), undefined);
      const failed = Object.fromEntries(res.results.filter((r) => !r.ok).map((r) => [r.userId, r.error || "Couldn't save this row."]));
      const ok = new Map(sent.filter((r) => !failed[r.userId]).map((r) => [r.userId, r]));
      // Rows that saved are the saved state now, so a retry does not send them again.
      setBase((b) => (b ?? []).map((u) => {
        const r = ok.get(u.userId);
        return r ? { ...u, exists: true, goal: r.goal, satGoal: r.satGoal ?? u.satGoal } : u;
      }));
      setErrors(failed);
      const names = users.filter((u) => failed[u.userId]).map(nameOf);
      if (names.length) notify.warn(`Saved, except ${names.join(', ')}`);
      else notify.success('Weekly goals saved');
      void cur.mutate();
      // Closed while saving (another week, say): there is nothing left to close.
      if (!Object.keys(failed).length && mounted.current) onSaved();
    } catch (e) {
      if (mounted.current) setSaveError(friendlyMessage(e, 'Check your connection and try again.'));
      else notify.error(e, "Couldn't save the goals. Try again.");
    } finally {
      savingNow.current = false;
      setSaving(false);
    }
  };

  const failedNames = users.filter((u) => errors[u.userId]).map(nameOf);

  return (
    <section className="space-y-3" aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center gap-3">
        {title}
        <span className={dirty ? 'badge-warning' : 'badge-success'}>{dirty ? 'Unsaved changes' : 'Saved'}</span>
        {prev.error && <span className="text-xs text-muted">Last week couldn't be loaded.</span>}
        <Button variant="outline" disabled={saving || !prevUsers} title={prev.error ? "Last week couldn't be loaded." : undefined} onClick={copyLast}>Copy last week</Button>
        {cancel}
        <Button disabled={sending.length === 0} busy={saving} busyLabel="Saving…" onClick={() => void save()}>Save goals</Button>
      </div>

      {(saveError || failedNames.length > 0) && (
        <p className="break-words text-sm text-red-700 dark:text-red-400" role="alert">
          {saveError ? <><span className="font-medium">Couldn't save the goals.</span> {saveError}</>
            : <><span className="font-medium">Couldn't save {failedNames.join(', ')}.</span> Their numbers are still here: fix them and save again.</>}
        </p>
      )}

      {/* Read-only while saving (typing then would be lost to the re-read); not `disabled`, which drops focus to <body>. */}
      <fieldset className="m-0 min-w-0 border-0 p-0">
        <div className="table-wrap p-0">
          <table aria-label="Goals per person" className="w-full min-w-[760px] text-sm tabular-nums">
            <thead className="table-head">
              <tr>
                <th scope="col" className={`px-4 py-2 text-left font-medium ${PIN_HEAD}`}>Person</th>
                {COLS.map((c) => (
                  <th key={c.field} scope="col" className="px-3 py-2 text-right font-medium">
                    <ActionMenu label={`${c.label} column`} className="rounded px-1 hover:bg-zinc-100 focus-ring dark:hover:bg-zinc-800"
                      items={[{ label: 'Set for everyone', disabled: saving, onSelect: () => setBulk({ col: c, value: '' }) }]}>
                      {c.label} <span aria-hidden="true">▾</span>
                    </ActionMenu>
                  </th>
                ))}
                <th scope="col" className="px-3 py-2 text-right font-medium">All own bids</th>
                <th scope="col" className="px-3 py-2 text-left font-medium">Their plan</th>
              </tr>
            </thead>
            <tbody>
              {users.map((u, i) => {
                const r = rowFor(u);
                const p = lastWeek(u);
                const was = p ? rowOf(p) : null;
                const t = goalTotals(u.goal, u.satGoal);
                const evenHint = t.evenSat && t.saturday > 0 && !toRow(u, r).satGoal;
                return (
                  <tr key={u.userId}>
                    <th scope="row" className={`${TD} ${PIN} text-left font-medium text-strong`}>
                      <span className="block max-w-[10rem] truncate" title={nameOf(u)}>{nameOf(u)}</span>
                      {errors[u.userId] && <span className="block whitespace-normal break-words text-xs font-normal text-red-700 dark:text-red-400">{errors[u.userId]}</span>}
                    </th>
                    {COLS.map((c) => {
                      const changed = was && num(was[c.field]) !== num(r[c.field]);
                      const hint = c.field === 'sat' && evenHint ? `${u.userId}-even` : undefined;
                      return (
                        <td key={c.field} className={`${TD} text-right ${changed ? 'bg-amber-50/70 dark:bg-amber-900/10' : ''}`} title={changed ? `Last week: ${num(was[c.field])}` : undefined}>
                          <input
                            ref={i === 0 && c === COLS[0] ? firstInput : undefined}
                            type="number" inputMode="numeric" min={0} step={1} autoComplete="off"
                            aria-label={`${nameOf(u)} ${c.label}`} aria-describedby={hint}
                            className={`input py-1 ${NUMBER_FIELD}`}
                            onWheel={(e) => e.currentTarget.blur()}
                            value={r[c.field]} onChange={(e) => setField(u.userId, c.field, e.target.value)}
                            readOnly={saving} aria-disabled={saving || undefined}
                          />
                          {hint && <small id={hint} className="block text-micro text-muted">even split until edited</small>}
                          {changed && <small className="block text-micro leading-tight text-amber-700 dark:text-amber-300">was {num(was[c.field])}</small>}
                        </td>
                      );
                    })}
                    <td className={`${TD} text-right text-strong`}>{fmt(num(r.weekday) + num(r.sat))}</td>
                    <td className={`${TD} whitespace-nowrap text-muted`}>{planText(u)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-zinc-200 font-medium dark:border-zinc-800">
                <th scope="row" className={`${TD} ${PIN} px-4 text-left text-strong`}>Team</th>
                {COLS.map((c) => <td key={c.field} className={`${TD} text-right text-strong`}>{fmt(totals(c.field))}</td>)}
                <td className={`${TD} text-right text-strong`}>{fmt(totals('weekday') + totals('sat'))}</td>
                <td className={TD} />
              </tr>
            </tfoot>
          </table>
        </div>
      </fieldset>
      <p className="text-xs text-muted">Amber numbers changed since last week. Each person splits their own week into days.</p>

      <Modal
        open={!!bulk}
        onClose={() => setBulk(null)}
        title={bulk ? `${bulk.col.label} for everyone` : ''}
        size="sm"
        footer={<>
          <Button variant="outline" onClick={() => setBulk(null)}>Cancel</Button>
          <Button type="submit" form={bulkId} disabled={!bulk?.value}>Apply</Button>
        </>}
      >
        <form id={bulkId} onSubmit={apply}>
          <label className="block text-sm font-medium text-strong">
            Number
            <input
              type="number" inputMode="numeric" min={0} step={1} autoComplete="off"
              className={`input mt-1 ${NUMBER_FIELD}`} onWheel={(e) => e.currentTarget.blur()} value={bulk?.value ?? ''}
              onChange={(e) => setBulk((b) => b && { ...b, value: digits(e.target.value) })}
            />
          </label>
        </form>
      </Modal>
    </section>
  );
}
