import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { Counts, PlanItemIn, SatGoal } from '../../api/endpoints';
import { bidsPlan, regionPerDay, regionWeeks, withBids, type BidKey } from '../../lib/teamGrid';
import { friendlyMessage, notify } from '../../lib/notify';
import { parseDateParam, REGION_FIELD, selfRegionsTotal, SELF_REGIONS, weekLabel, type SelfRegionField } from '../../lib/reportWeek';
import Button from '../Button';
import SidePanel from '../SidePanel';
import { ErrorState } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import PlanItemsEditor, { cleanItems, hasOptionsError } from './PlanItemsEditor';

interface WeekForm {
  goal: Counts;
  routines: PlanItemIn[];
  weeklyGoals: PlanItemIn[];
  recapNotes: string;
  satGoal: SatGoal | null;
}

const BIDS: { key: BidKey; label: string; hint: string }[] = [
  { key: 'bidsSelf', label: 'Bids / day', hint: 'Mon–Fri, plus a Saturday extra' },
  { key: 'bidsBidder', label: 'Bidder bids / day', hint: 'Mon–Fri' },
];
const cleanSat = (s: SatGoal | null): SatGoal | null => (s && (s.bidsSelf != null || s.bidsBidder != null) ? s : null);

/** Set the week's targets, routines and weekly goals at the start of the week. */
export default function WeekPanel({
  weekStart,
  userId,
  mode,
  open,
  onClose,
  onSaved,
}: {
  weekStart: string;
  userId?: string;
  mode: 'own' | 'admin' | 'view';
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    open ? ['week-plan', weekStart, userId ?? 'me'] : null,
    () => api.getWeekPlan(weekStart, userId),
    { revalidateOnFocus: false },
  );
  const { data: days } = useSWR(open ? ['day-plans', weekStart, userId ?? 'me'] : null, () => api.getDayPlans(weekStart, userId), { revalidateOnFocus: false });
  const [form, setForm] = useState<WeekForm | null>(null);
  const [initial, setInitial] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();

  useEffect(() => {
    if (!data) return;
    const next: WeekForm = {
      goal: data.goal,
      routines: data.routines,
      weeklyGoals: data.weeklyGoals,
      recapNotes: data.recapNotes,
      satGoal: data.satGoal ?? null,
    };
    setForm(next);
    setInitial(JSON.stringify(next));
  }, [data]);

  useEffect(() => {
    if (!open) {
      setForm(null);
      setMessage(null);
    }
  }, [open]);

  const dirty = useMemo(() => !!form && JSON.stringify(form) !== initial, [form, initial]);

  // Planned by the admin: the person changes the week's numbers, adds their own items and writes the recap, once the
  // week is saved. The admin's items keep their name, type and days.
  const adminPlans = mode === 'own' && data?.plansOwnWeek === false;
  const planEditable = mode === 'admin' || (mode === 'own' && !adminPlans);
  const ownItems = adminPlans && !!data?.exists; // the planned person edits their own items, once the week is saved
  const numbersEditable = planEditable || ownItems; // bids, Sat extra, bidder bids, interviews (and admin item targets)
  const recapEditable = mode === 'own' && (!adminPlans || !!data?.exists);
  const canSave = planEditable || ownItems || recapEditable;
  // The person splits the week's self bids by the regions they have profiles in (the admin sets the total).
  const splitEditable = mode === 'own' && (planEditable || !!data?.exists);
  const profileRegions = new Set((days?.profiles ?? []).filter((p) => !p.archived && p.region).map((p) => REGION_FIELD[p.region!]));
  const regions = SELF_REGIONS.filter((r) => profileRegions.has(r.field) || !!form?.goal[r.field]);
  // With every live profile in US / EU / LATAM, a part left out of the split belongs nowhere: the days' region
  // targets then add up to less than the self total (e.g. US 182 / day against 200).
  const onlySplitRegions = !(days?.profiles ?? []).some((p) => !p.archived && !(p.region && REGION_FIELD[p.region]));
  // The split is typed per day (user, 2026-11-30), the unit of the admin's grid; the week amounts are stored.
  const split = form ? { goal: form.goal, satGoal: form.satGoal } : null;
  const dailySelf = split ? bidsPlan(split, 'bidsSelf').daily : 0;
  const perDay = (f: SelfRegionField) => (split ? regionPerDay(form!.goal[f] ?? 0, split) : 0);
  // Every live profile in one location: that location is the whole total, so there is nothing to split.
  const oneRegion = onlySplitRegions && profileRegions.size === 1 ? [...profileRegions][0] : null;
  // Over / under is the week's (what the server holds to): the days only say by how much, and their rounding can
  // put a week that adds up exactly a bid over or under per day.
  const weekLeft = form ? form.goal.bidsSelf - selfRegionsTotal(form.goal) : 0;
  const dayGap = Math.max(Math.abs(dailySelf - regions.reduce((sum, r) => sum + perDay(r.field), 0)), 1);
  const splitOver = !!form && !oneRegion && weekLeft < 0;
  const typePerDay = (field: SelfRegionField, n: number) => {
    if (!form || !split) return;
    const byDay = Object.fromEntries(regions.map((r) => [r.field, r.field === field ? n : perDay(r.field)]));
    setForm({ ...form, goal: { ...form.goal, ...regionWeeks(byDay, split) } });
  };
  const num = (n: number) => n.toLocaleString('en-US');

  const save = async () => {
    if (!form || !data || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const routines = cleanItems(form.routines);
      const weeklyGoals = cleanItems(form.weeklyGoals);
      if (mode === 'admin') {
        const removedIds = [...form.routines, ...form.weeklyGoals].flatMap((i) => (i.addedBy === 'self' && i.archived && i.id ? [i.id] : []));
        const { bidsSelf, bidsBidder, interviewsSelf } = form.goal;
        const res = await api.putTeamWeek(weekStart, [
          { userId: userId!, plansOwnWeek: data.plansOwnWeek, goal: { bidsSelf, bidsBidder, interviewsSelf }, routines, weeklyGoals, exists: data.exists, removedIds, satGoal: cleanSat(form.satGoal) },
        ]);
        const failed = res.results.find((r) => !r.ok);
        if (failed) {
          setMessage(failed.error || 'Could not save the week.');
          return;
        }
      } else {
        const goal = oneRegion && splitEditable
          ? { ...form.goal, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, [oneRegion]: form.goal.bidsSelf }
          : form.goal;
        await api.putWeekPlan(weekStart, { goal, routines, weeklyGoals, recapNotes: form.recapNotes, ...(numbersEditable ? { satGoal: cleanSat(form.satGoal) } : {}) });
      }
      await mutate();
      onSaved();
      notify.success('Week saved');
      onClose();
    } catch (e) {
      setMessage(friendlyMessage(e, 'Could not save the week.'));
    } finally {
      setSaving(false);
    }
  };

  const monday = parseDateParam(weekStart) ?? new Date();
  // Cancel asks first, like Escape and the X, when something was typed.
  const cancel = async () => {
    if (dirty && canSave && !(await confirm({
      title: 'Discard unsaved changes?',
      body: "Your changes in this panel haven't been saved.",
      confirmLabel: 'Discard',
    }))) return;
    onClose();
  };
  const optionsBad = !!form && hasOptionsError([...form.routines, ...form.weeklyGoals]);
  const footer = !canSave ? (
    <Button variant="outline" onClick={onClose}>Close</Button>
  ) : (
    <>
      {/* Why Save waits, in words (a title tooltip never shows on touch or keyboard focus). */}
      {optionsBad && <span className="mr-auto text-xs text-red-700 dark:text-red-400">Fix the choice options first.</span>}
      <Button variant="outline" onClick={() => void cancel()} disabled={saving}>Cancel</Button>
      <Button onClick={() => void save()} disabled={!form || splitOver || optionsBad} busy={saving} busyLabel="Saving…">
        Save week
      </Button>
    </>
  );

  return (
    <>
    <SidePanel
      open={open}
      title={`Week ${weekLabel(monday)}`}
      subtitle={!canSave ? 'View only' : 'Targets, daily and weekly to-dos'}
      onClose={onClose}
      footer={footer}
      dirty={dirty && canSave}
      busy={saving}
      wide
    >
      {error && (
        <ErrorState compact className="mb-3" title="Couldn't load this week" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      )}
      {message && <p className="mb-3 break-words text-sm text-red-700 dark:text-red-400" role="alert">{message}</p>}
      {(isLoading || !form) && !error ? (
        <div className="space-y-2" aria-busy="true">
          <span role="status" className="sr-only">Loading the week…</span>
          <div aria-hidden="true" className="skeleton h-6 w-1/2 animate-pulse" />
          <div aria-hidden="true" className="skeleton h-40 w-full animate-pulse" />
        </div>
      ) : form && data ? (
        <div className="space-y-5">
          {data.draft && (
            <p className="rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-900/20 dark:text-amber-200" role="status">
              Copied from last week — save to keep
            </p>
          )}
          {adminPlans && (
            <p className="rounded-md bg-zinc-100 px-3 py-2 text-sm text-body dark:bg-zinc-800" role="status">
              {ownItems ? 'Planned by your admin. You can change the numbers and add your own to-dos.' : 'Planned by your admin'}
            </p>
          )}
          <section className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800" aria-labelledby="week-targets-title">
            <h3 id="week-targets-title" className="card-title">Bids and interviews</h3>
            <p className="mb-2 text-xs text-muted">Counted automatically from bids and the Interviews page.</p>
            <div className="flex flex-wrap gap-x-6 gap-y-3">
              {BIDS.map((b) => {
                const plan = bidsPlan(form, b.key);
                const set = (patch: { daily?: number; sat?: number }) => {
                  const next = withBids(form, b.key, patch);
                  // A smaller self total drops a region split that no longer fits, except for a planned person: their split
                  // is theirs, typing 250 passes through 2, so it is flagged (Save waits) instead of dropped.
                  const goal = b.key === 'bidsSelf' && !ownItems && selfRegionsTotal(next.goal) > next.goal.bidsSelf
                    ? { ...next.goal, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0 } : next.goal;
                  setForm({ ...next, goal });
                };
                const num = (v: string) => Math.max(0, Math.floor(Number(v) || 0));
                return (
                  <div key={b.key} className="flex flex-col gap-1 text-xs text-muted">
                    <span className="form-label">{b.label}</span>
                    {numbersEditable ? (
                      <div className="flex items-center gap-2">
                        <input type="number" min={0} className="input w-24" aria-label={b.label} value={plan.total ? plan.daily : ''} placeholder="0"
                          onChange={(e) => set({ daily: num(e.target.value) })} />
                        {b.key === 'bidsSelf' && (
                          <label className="flex items-center gap-1">
                            Sat +
                            <input type="number" min={0} className="input w-20" aria-label="Saturday extra bids" value={plan.total ? plan.sat : ''} placeholder="0"
                              onChange={(e) => set({ sat: num(e.target.value) })} />
                          </label>
                        )}
                      </div>
                    ) : (
                      <span className="text-sm text-body">{plan.daily}{b.key === 'bidsSelf' && plan.sat ? ` + ${plan.sat} Sat` : ''}</span>
                    )}
                    <span>
                      {b.hint}{plan.total ? ` · = ${plan.total} / week` : ''}{plan.even ? ' · even split until edited' : ''} · done {data.done[b.key]}
                    </span>
                  </div>
                );
              })}
              <div className="flex flex-col gap-1 text-xs text-muted">
                <span className="form-label">Interviews this week</span>
                {numbersEditable ? (
                  <input type="number" min={0} className="input w-24" aria-label="Interviews this week" value={form.goal.interviewsSelf || ''} placeholder="0"
                    onChange={(e) => setForm({ ...form, goal: { ...form.goal, interviewsSelf: Math.max(0, Math.floor(Number(e.target.value) || 0)) } })} />
                ) : (
                  <span className="text-sm text-body">{form.goal.interviewsSelf}</span>
                )}
                <span>done {data.done.interviewsSelf}</span>
              </div>
            </div>
            {form.goal.bidsSelf > 0 && regions.length > 0 && (
              <div className="mt-3 border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <p className="form-label">Self bids by region</p>
                {oneRegion && splitEditable ? (
                  <p className="text-xs text-muted">All {num(dailySelf)} / day count as {SELF_REGIONS.find((r) => r.field === oneRegion)!.label}</p>
                ) : (
                  <>
                    <p className="mb-2 text-xs text-muted">
                      {splitEditable ? "Split your daily self bids across your profiles' regions." : 'Set by the person.'} {num(dailySelf)} / day.
                    </p>
                    <div className="flex flex-wrap items-end gap-3">
                      {regions.map((r) => (
                        <label key={r.field} className="flex flex-col gap-1 text-xs text-muted">
                          {r.label} / day
                          {splitEditable ? (
                            <input type="number" min={0} className="input w-24" aria-label={`Self bids ${r.label} per day`} value={perDay(r.field) || ''} placeholder="0"
                              onChange={(e) => typePerDay(r.field, Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
                          ) : (
                            <span className="text-sm text-body">{perDay(r.field)}</span>
                          )}
                        </label>
                      ))}
                      <span className="pb-2 text-xs text-muted">
                        {splitOver ? <span className="text-red-700 dark:text-red-400" role="alert">{num(dayGap)} / day more than the daily total</span>
                          : weekLeft === 0 ? null
                          : onlySplitRegions ? (
                            <span className="text-amber-700 dark:text-amber-400" role="status">
                              {num(dayGap)} / day not in any region: {regions.map((r) => r.label).join(' + ')} targets will add up to less than the total
                            </span>
                          ) : `Other / no region: ${num(dayGap)} / day`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-muted">
                      Week: {regions.map((r) => `${r.label} ${num(form.goal[r.field] ?? 0)}`).join(' · ')} · other {num(Math.max(form.goal.bidsSelf - selfRegionsTotal(form.goal), 0))}
                    </p>
                  </>
                )}
              </div>
            )}
          </section>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <section className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800" aria-labelledby="week-routines-title">
              <h3 id="week-routines-title" className="card-title">Daily to-dos</h3>
              <p className="mb-2 text-xs text-muted">Shown every working day; count / hours targets are per day.</p>
              <PlanItemsEditor items={form.routines} scope="routine" onChange={(routines) => setForm({ ...form, routines })} readOnly={!planEditable && !ownItems} lockedFor={ownItems ? (i) => i.addedBy !== 'self' : undefined} targetEditable={ownItems} />
            </section>

            <section className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800" aria-labelledby="week-goals-title">
              <h3 id="week-goals-title" className="card-title">Weekly to-dos</h3>
              <p className="mb-2 text-xs text-muted">One-off outcomes; count / hours targets are for the whole week.</p>
              <PlanItemsEditor items={form.weeklyGoals} scope="goal" onChange={(weeklyGoals) => setForm({ ...form, weeklyGoals })} readOnly={!planEditable && !ownItems} lockedFor={ownItems ? (i) => i.addedBy !== 'self' : undefined} targetEditable={ownItems} />
            </section>
          </div>

          <section>
            <label className="form-label mb-1 block" htmlFor="week-recap">Recap notes</label>
            {!recapEditable ? (
              <p className="whitespace-pre-wrap break-words text-sm text-body">{form.recapNotes || '—'}</p>
            ) : (
              <textarea
                id="week-recap"
                className="input min-h-[5rem] max-h-72 w-full [field-sizing:content]"
                maxLength={4000}
                value={form.recapNotes}
                onChange={(e) => setForm({ ...form, recapNotes: e.target.value })}
              />
            )}
          </section>
        </div>
      ) : null}
    </SidePanel>
    {confirmDialog}
    </>
  );
}
