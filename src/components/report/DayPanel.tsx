import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { Counts } from '../../api/endpoints';
import { friendlyMessage, notify } from '../../lib/notify';
import { bidsOf, dateParam, dayLabel, isToday, parseDateParam, withListedProfiles } from '../../lib/reportWeek';
import Button from '../Button';
import SidePanel from '../SidePanel';
import { ErrorState } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import GoalDoneFields from './GoalDoneFields';
import ItemRow, { kept, resultBody } from './ItemRow';
import type { RowResult } from './ItemRow';

interface FollowUp {
  done: Counts;
  results: Record<string, RowResult>;
  notes: string;
  /** Set only by "change for today". */
  override: Counts | null;
}

/** Bid Track counts bidder bids from this day on (backend plan_bidder.RELEASE_DAY); earlier days keep the typed number. */
const BIDDER_AUTO_FROM = '2026-11-16';

/** Follow up a day: bids done, ticks on the daily goal lines, notes.
 *  The goal comes from the weekly plan and isn't edited here. */
export default function DayPanel({
  date,
  userId,
  readOnly,
  open,
  onClose,
  onSaved,
}: {
  date: string;
  userId?: string;
  readOnly: boolean;
  open: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const day = parseDateParam(date) ?? new Date();
  const canFollowUp = date <= dateParam(new Date());
  const editable = !readOnly && canFollowUp;

  const { data, error, isLoading, isValidating, mutate } = useSWR(
    open ? ['day-plan', date, userId ?? 'me'] : null,
    () => api.getDayPlan(date, userId),
    { revalidateOnFocus: false },
  );

  const [form, setForm] = useState<FollowUp | null>(null);
  const [initial, setInitial] = useState('');
  // Which request runs: the post (Post update / Update post) or the delete, each with its own busy button.
  const [working, setWorking] = useState<'save' | 'delete' | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();
  // Notes are optional: the box opens on request, or when the day already has a note.
  const [notesOpen, setNotesOpen] = useState(false);

  useEffect(() => {
    if (!data) return;
    // Only listed profiles: a deleted one's bids would make the save fail.
    const done = withListedProfiles(data.done, data.profiles);
    const results = Object.fromEntries(
      data.items.filter(kept).map((i) => [i.id, { done: i.result?.done ?? false, value: i.result?.value ?? null, entries: i.result?.entries ?? [], text: i.result?.text ?? '', choice: i.result?.choice ?? null }]),
    );
    const next: FollowUp = { done, results, notes: data.notes, override: null };
    setForm(next);
    setInitial(JSON.stringify(next));
    setNotesOpen(!!data.notes);
  }, [data]);

  useEffect(() => {
    if (!open) {
      setForm(null);
      setSaveError(null);
    }
  }, [open]);

  const dirty = useMemo(() => !!form && JSON.stringify(form) !== initial, [form, initial]);

  const save = async () => {
    if (!form || working) return;
    const nothingDone = !form.done.bidsSelf && !bidder && !form.notes.trim()
      && !Object.values(form.results).some((r) => r.done || (r.value ?? 0) > 0);
    if (nothingDone && !(await confirm({
      title: 'Post an empty follow-up?',
      body: 'It has no bids, ticks or notes, and it goes to the team Slack channel.',
      confirmLabel: 'Post anyway',
      tone: 'default',
    }))) return;
    setWorking('save');
    setSaveError(null);
    try {
      // Entering a value (or ticking) on a weekly goal today puts it in focus.
      const touched = items.filter((i) => i.scope === 'goal' && !i.archived && (form.results[i.id]?.done || (form.results[i.id]?.value ?? 0) > 0)).map((i) => i.id);
      const { bidsBidder: _auto, ...bids } = bidsOf(form.done, data?.profiles);
      // Checks send done; counts / hours done + value (the server also ticks them at the frozen target); text / choice their answer.
      const results = Object.fromEntries(items.map((i) => [i.id, resultBody(i.kind, form.results[i.id] ?? { done: false, value: null })]));
      await api.putDayPlan(date, {
        results,
        focus: [...new Set([...(data?.focus ?? []), ...touched])],
        done: bids,
        notes: form.notes,
        ...(form.override ? { targetOverride: form.override } : {}),
      });
      await mutate();
      onSaved();
      notify.success(data?.submitted ? 'Follow-up updated' : 'Follow-up posted');
      onClose();
    } catch (e) {
      setSaveError(friendlyMessage(e, 'Could not save the follow-up.'));
    } finally {
      setWorking(null);
    }
  };

  // The dialog stays open and busy while the delete runs (one request), and shows the error if it fails. Only while the
  // request runs does the footer's Delete read "Deleting…" (never the Post button's "Saving…").
  const remove = async () => {
    if (working) return;
    setSaveError(null);
    const deleted = await confirm({
      title: 'Delete follow-up?',
      body: `The follow-up for ${dayLabel(day)} is deleted.`,
      confirmLabel: 'Delete follow-up',
      action: async () => {
        setWorking('delete');
        try {
          await api.deleteDayPlan(date);
        } finally {
          setWorking(null);
        }
      },
    });
    if (!deleted) return;
    onSaved();
    notify.success('Follow-up deleted');
    onClose();
  };

  // Cancel asks first, like Escape and the X, when something was typed.
  const cancel = async () => {
    if (dirty && editable && !(await confirm({
      title: 'Discard unsaved changes?',
      body: "Your changes in this panel haven't been saved.",
      confirmLabel: 'Discard',
    }))) return;
    onClose();
  };

  const footer = !editable ? (
    <Button variant="outline" onClick={onClose}>Close</Button>
  ) : (
    <>
      {data?.loggedAt && (
        <Button
          variant="outline"
          className="mr-auto text-red-700 dark:text-red-400"
          onClick={() => void remove()}
          disabled={!!working}
          busy={working === 'delete'}
          busyLabel="Deleting…"
        >
          Delete
        </Button>
      )}
      <Button variant="outline" onClick={() => void cancel()} disabled={!!working}>Cancel</Button>
      <Button onClick={() => void save()} disabled={!form || !!working} busy={working === 'save'} busyLabel="Saving…">
        {data?.submitted ? 'Update post' : 'Post update'}
      </Button>
    </>
  );

  const items = data?.items.filter(kept) ?? [];
  const bidder = date < BIDDER_AUTO_FROM ? data?.done.bidsBidder : data?.bidsBidderAuto;
  const hasGoal = !!data && (data.targets.bidsSelf + data.targets.bidsBidder > 0 || items.length > 0);

  return (
    <>
    <SidePanel
      open={open}
      title={`${dayLabel(day)}${isToday(day) ? ' · today' : ''}`}
      subtitle={readOnly ? 'View only' : canFollowUp ? 'Follow up what was done' : 'Upcoming — follow up on the day'}
      onClose={onClose}
      footer={footer}
      dirty={dirty && editable}
      busy={!!working}
    >
      {error && (
        <ErrorState compact className="mb-3" title="Couldn't load this day" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      )}
      {saveError && <p className="mb-3 break-words text-sm text-red-700 dark:text-red-400" role="alert">{saveError}</p>}
      {(isLoading || !form) && !error ? (
        <div className="space-y-2" aria-busy="true">
          <span role="status" className="sr-only">Loading the day…</span>
          <div aria-hidden="true" className="skeleton h-6 w-1/2 animate-pulse" />
          <div aria-hidden="true" className="skeleton h-40 w-full animate-pulse" />
        </div>
      ) : form && data ? (
        <div className="space-y-5">
          {!hasGoal && (
            <p className="text-sm text-muted">
              No daily goal for this week yet — set it in the week&apos;s goals.
            </p>
          )}
          {editable && canFollowUp && (
            <button
              type="button"
              className="link text-sm font-medium"
              onClick={() => setForm({ ...form, override: form.override ? null : data.targets })}
            >
              {form.override ? "Use the week's targets" : 'Change for today'}
            </button>
          )}
          <GoalDoneFields
            goal={form.override ?? data.targets}
            onGoal={editable && form.override ? (override) => setForm({ ...form, override }) : undefined}
            bidderAuto={bidder}
            done={{ ...form.done, interviewsSelf: data.interviews.self, interviewsCaller: data.interviews.caller }}
            onDone={editable ? (done) => setForm({ ...form, done }) : undefined}
            stages={data.interviews.stages}
            profiles={data.profiles}
            selfTracked={data.selfTracked}
            showDone={canFollowUp}
            readOnly={!editable}
          />
          {canFollowUp && <FollowUpsLine followUps={data.followUps} />}

          {(['routine', 'goal'] as const).map((scope) => {
            const rows = items.filter((i) => i.scope === scope);
            return rows.length > 0 && (
              <section key={scope}>
                <h3 className="form-label mb-1">{scope === 'routine' ? 'Daily to-dos' : 'Weekly to-dos'}</h3>
                <ul className="space-y-1.5">
                  {rows.map((item) => (
                    <ItemRow
                      key={item.id}
                      item={item}
                      result={form.results[item.id] ?? { done: false, value: null }}
                      profiles={data.profiles}
                      week={scope === 'goal' ? data.progress[item.id] : undefined}
                      disabled={!editable || item.archived}
                      onChange={(r) => setForm({ ...form, results: { ...form.results, [item.id]: r } })}
                    />
                  ))}
                </ul>
              </section>
            );
          })}

          {canFollowUp && editable && !notesOpen && (
            <button
              type="button"
              className="link text-sm font-medium"
              onClick={() => setNotesOpen(true)}
            >
              + Add a note
            </button>
          )}
          {canFollowUp && editable && notesOpen && (
            <section>
              <label className="form-label mb-1 block" htmlFor="day-notes">Note</label>
              <textarea
                id="day-notes"
                className="input min-h-[4.5rem] max-h-60 w-full [field-sizing:content]"
                maxLength={2000}
                placeholder="Anything worth explaining — e.g. why a goal moved"
                value={form.notes}
                autoFocus={!data.notes}
                onChange={(e) => setForm({ ...form, notes: e.target.value })}
              />
            </section>
          )}
          {!editable && form.notes && (
            <section>
              <h3 className="form-label mb-1">Note</h3>
              <p className="whitespace-pre-wrap break-words text-sm text-body">{form.notes}</p>
            </section>
          )}
        </div>
      ) : null}
    </SidePanel>
    {confirmDialog}
    </>
  );
}

const FOLLOW_UP_NAMES = 5;

/** The standup's read-only line about interview follow-ups; nothing when none were done and none wait. */
function FollowUpsLine({ followUps }: { followUps: api.DayPlan['followUps'] }) {
  const done = followUps?.doneToday ?? [];
  const toDo = followUps?.toDo ?? 0;
  if (!done.length && toDo <= 0) return null;
  const more = done.length - FOLLOW_UP_NAMES;
  return (
    <p className="text-xs text-muted">
      <span className="font-medium text-body">Follow-ups</span>
      {done.length > 0 && ` · done today: ${done.slice(0, FOLLOW_UP_NAMES).join(', ')}${more > 0 ? ` +${more}` : ''}`}
      {toDo > 0 && ` · still to do: ${toDo}`}
    </p>
  );
}
