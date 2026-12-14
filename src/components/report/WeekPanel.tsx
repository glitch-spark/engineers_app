import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { Counts, PlanItemIn, SatGoal } from '../../api/endpoints';
import { bidsPlan, regionPerDay, regionWeeks } from '../../lib/teamGrid';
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

/** The person's own to-dos and recap, with the week's goal as read-only text and the split of self bids by region. */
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
  mode: 'own' | 'view';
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

  const canSave = mode === 'own';
  const splitEditable = canSave;
  // The person splits the week's self bids by the regions they have profiles in (the admin sets the total).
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
  const bids = bidsPlan(form ?? { goal: { bidsSelf: 0, bidsBidder: 0 } }, 'bidsSelf');
  const goalLine = form
    ? [
        `${num(form.goal.bidsSelf)} bids${bids.sat ? ` (${num(bids.daily)} / day Mon–Fri + ${num(bids.sat)} Saturday)` : ''}`,
        form.goal.bidsBidder ? `${num(form.goal.bidsBidder)} bidder bids` : null,
        `${num(form.goal.interviewsSelf)} interviews`,
      ].filter(Boolean).join(' · ')
    : '';

  const save = async () => {
    if (!form || !data || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      const routines = cleanItems(form.routines);
      const weeklyGoals = cleanItems(form.weeklyGoals);
      const goal = oneRegion && splitEditable
        ? { ...form.goal, bidsSelfUs: 0, bidsSelfEu: 0, bidsSelfLatam: 0, [oneRegion]: form.goal.bidsSelf }
        : form.goal;
      // The goal's other numbers, `satGoal` and `dayBids` are not the panel's: absent keeps what is stored.
      await api.putWeekPlan(weekStart, { goal, routines, weeklyGoals, recapNotes: form.recapNotes });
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
      subtitle={!canSave ? 'View only' : 'Daily and weekly to-dos'}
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
          <section className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800" aria-labelledby="week-targets-title">
            <h3 id="week-targets-title" className="card-title">The week's goal</h3>
            <p className="text-sm text-body">
              {goalLine}
            </p>
            <p className="mb-2 text-xs text-muted">Set by your admin. Counted automatically from bids and the Interviews page.</p>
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
              <PlanItemsEditor items={form.routines} scope="routine" onChange={(routines) => setForm({ ...form, routines })} readOnly={!canSave} />
            </section>

            <section className="rounded-md border border-zinc-200 p-3 dark:border-zinc-800" aria-labelledby="week-goals-title">
              <h3 id="week-goals-title" className="card-title">Weekly to-dos</h3>
              <p className="mb-2 text-xs text-muted">One-off outcomes; count / hours targets are for the whole week.</p>
              <PlanItemsEditor items={form.weeklyGoals} scope="goal" onChange={(weeklyGoals) => setForm({ ...form, weeklyGoals })} readOnly={!canSave} />
            </section>
          </div>

          <section>
            <label className="form-label mb-1 block" htmlFor="week-recap">Recap notes</label>
            {!canSave ? (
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
