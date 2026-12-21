import { useEffect, useState, type FormEvent } from 'react';
import type { MyWeekInput, WeekPlan } from '../../api/endpoints';
import { cleanNote, noteLength } from '../../lib/bullets';
import { useStandupClock } from '../../lib/standup';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { openDays } from '../../lib/weekSplit';
import BulletField, { BulletList } from '../BulletField';
import Button from '../Button';
import { useUnsavedGuard } from '../LeaveGuard';
import WeekTable, { bidsInputId, wholeBids } from './WeekTable';

const MAX_NOTE = 4000;
const MAX_BIDS = 99_999;
const NOTE_ID = 'week-note';
const NOTE_LABEL = "Notes on this week's goals";
const BIDS_ERROR = `Enter whole numbers from 0 to ${MAX_BIDS.toLocaleString('en-US')}.`;

/** What the person typed and has not saved: only the fields they touched, so new data still fills in the others. */
interface Edits { bids: Record<string, string>; note?: string }
const NONE: Edits = { bids: {} };

const isBlank = (text: string) => text.trim() === '';
const sameBids = (text: string, stored?: number) => (isBlank(text) ? stored == null : wholeBids(text) === stored);
const isBad = (text: string) => !isBlank(text) && !((wholeBids(text) ?? Infinity) <= MAX_BIDS);
/** The edits that still differ from what is stored. */
const unsaved = (edits: Edits, stored: MyWeekInput): Edits => ({
  bids: Object.fromEntries(Object.entries(edits.bids).filter(([d, text]) => !sameBids(text, stored.dayBids[d]))),
  note: edits.note === cleanNote(stored.recapNotes) ? undefined : edits.note,
});

interface Props {
  week: WeekPlan;
  readOnly: boolean;
  /** The whole `dayBids` map (it replaces the stored one) and the clean note. Rejects when the save failed. */
  onSave: (body: MyWeekInput) => Promise<void>;
  onOpenDay: (date: string) => void;
  onDirtyChange?: (dirty: boolean) => void;
}

/** One person's planned bids per day and notes on the week, saved together. */
export default function MyWeek(props: Props) {
  // Typed text belongs to one person's one week.
  return <WeekForm key={`${props.week.userId} ${props.week.weekStart}`} {...props} />;
}

function WeekForm({ week, readOnly, onSave, onOpenDay, onDirtyChange }: Props) {
  const clock = useStandupClock();
  const [edits, setEdits] = useState(NONE);
  const [checked, setChecked] = useState(false); // a save was tried: bad numbers say so
  // The last save stands in for the stored week until that is read again.
  const [saved, setSaved] = useState<MyWeekInput | null>(null);
  const weekKey = JSON.stringify([week.dayBids, week.recapNotes]); // content, not identity
  useEffect(() => setSaved(null), [weekKey]);
  const stored = saved ?? { dayBids: week.dayBids ?? {}, recapNotes: week.recapNotes };

  // Every day without a posted standup: "Split evenly" also puts a 0 on past days, unless a number was stored since. A
  // past day has no input to correct a bad number in, so one left there is dropped.
  const typed = (readOnly ? [] : openDays(week, week.weekStart))
    .filter((d) => edits.bids[d] !== undefined && (d >= clock.today
      || !(isBad(edits.bids[d]) || (edits.bids[d] === '0' && stored.dayBids[d] != null))));
  const bids: Record<string, string> = {
    ...Object.fromEntries(Object.entries(stored.dayBids).map(([d, n]) => [d, String(n)])),
    ...Object.fromEntries(typed.map((d) => [d, edits.bids[d]])),
  };
  const note = edits.note ?? stored.recapNotes;
  const bad = typed.filter((d) => isBad(edits.bids[d]));
  const dirty = !readOnly
    && (typed.some((d) => !sameBids(edits.bids[d], stored.dayBids[d])) || cleanNote(note) !== cleanNote(stored.recapNotes));

  useUnsavedGuard(dirty);
  useEffect(() => {
    onDirtyChange?.(dirty);
    return () => onDirtyChange?.(false);
  }, [dirty, onDirtyChange]);

  const { run, pending } = useAsyncAction(async (body: MyWeekInput) => {
    await onSave(body);
    setSaved(body);
    setEdits((e) => unsaved(e, body)); // what was typed during the save stays
    setChecked(false);
  }, { success: 'Week saved', error: "Couldn't save your week. Try again." });

  // During a save every edit is kept: typing the old value back must undo what is being saved.
  const edit = (change: (e: Edits) => Edits) => setEdits((e) => (pending ? change(e) : unsaved(change(e), stored)));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!dirty) return;
    setChecked(true);
    if (bad.length || noteLength(note) > MAX_NOTE) {
      document.getElementById(bad.length ? bidsInputId(bad[0]) : NOTE_ID)?.focus();
      return;
    }
    const dayBids = { ...stored.dayBids };
    for (const d of typed) {
      const n = wholeBids(edits.bids[d]);
      if (n === null) delete dayBids[d];
      else dayBids[d] = n;
    }
    void run({ dayBids, recapNotes: cleanNote(note) });
  };

  const table = (
    <WeekTable
      week={week} clock={clock} readOnly={readOnly} onOpenDay={onOpenDay}
      bids={bids} onBids={(changed) => edit((e) => ({ ...e, bids: { ...e.bids, ...changed } }))}
      errors={checked ? Object.fromEntries(bad.map((d) => [d, BIDS_ERROR])) : undefined}
    />
  );

  if (readOnly) {
    return (
      <div className="space-y-4">
        {table}
        <section className="panel space-y-2 p-4" aria-labelledby="week-note-title">
          <h2 id="week-note-title" className="card-title">{NOTE_LABEL}</h2>
          {cleanNote(note) ? <BulletList text={note} /> : <p className="text-sm text-muted">No notes yet.</p>}
        </section>
      </div>
    );
  }
  return (
    <form className="space-y-4" aria-label="My week" noValidate onSubmit={submit}>
      {table}
      <div className="panel space-y-4 p-4">
        <BulletField
          id={NOTE_ID} label={NOTE_LABEL} maxLength={MAX_NOTE}
          hint="One point per line. Press Enter for the next bullet. Your team can read this."
          value={note} onChange={(v) => edit((e) => ({ ...e, note: v }))}
        />
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="outline" disabled={!dirty || pending} onClick={() => { setEdits(NONE); setChecked(false); }}>Discard changes</Button>
          <Button type="submit" disabled={!dirty} busy={pending} busyLabel="Saving…">Save my week</Button>
        </div>
      </div>
    </form>
  );
}
