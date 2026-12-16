import { useId, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import * as api from '../../api/endpoints';
import { notify, friendlyMessage } from '../../lib/notify';
import {
  SELF,
  appliedByPayload,
  asksReschedule,
  blankApplication,
  blankRound,
  lacksJobLink,
  linkPayload,
  missingFields,
  nextStage,
  reschedulePayload,
  roundFromEntry,
  roundDetailsPayload,
  roundPayload,
  type ApplicationFormState,
  type InterviewFormMode,
  type RoundFormState,
} from '../../lib/interviewForm';
import {
  STATUS_NOTE_MAX, interviewStatusBadgeClass, interviewStatusLabel, normalizeInterviewStatus, stageBadgeClass, stageLabel,
} from '../../lib/stageBadge';
import Button from '../Button';
import ApplicationFields from './ApplicationFields';
import RoundFields from './RoundFields';
import type { Interview } from './types';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import { formatInZone } from '../../lib/interviewTimezone';
import { useAuth } from '../../auth/useAuth';

/** `caller`: start with "Request a caller" on (new interview from the Caller interviews calendar). */
export type RoundPrefill = { date?: string; time?: string; stage?: string; caller?: boolean };

/** What the panel around the form needs to know: unsaved changes (ask before closing) and a save running (don't close). */
export type InterviewFormState = { dirty: boolean; saving: boolean };

export const CLEAN_FORM: InterviewFormState = { dirty: false, saving: false };

/** Where each `missingFields` label is shown (the field's id without the form prefix) and the message under it. */
const FIELD_ERRORS: Record<string, [field: string, message: string]> = {
  Profile: ['app-profile', 'Pick a profile.'],
  'Applied by': ['app-applied-by', 'Pick who applied.'],
  Company: ['app-company', 'Enter the company.'],
  'a Company search result or "No company found"': ['app-company', 'Pick a search result, or tick "No company found".'],
  Reason: ['app-reason', 'Pick why no company was found.'],
  Note: ['app-reason-note', 'Say what happened.'],
  Stage: ['round-stage', 'Pick the stage.'],
  Date: ['round-date', 'Enter the date.'],
  'Start time': ['round-time', 'Enter the start time.'],
  'Reason it was rescheduled': ['round-reschedule', 'Pick why it was rescheduled.'],
};

/** Messages per field for the missing labels (the first one wins when two land on one field). */
function fieldErrors(missing: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const label of missing) {
    const [field, message] = FIELD_ERRORS[label]
      ?? (label.startsWith('Reason it was ')
        ? ['round-status-reason', `Pick why it was ${label.slice('Reason it was '.length)}.`]
        : ['', '']);
    if (field) out[field] ??= message;
  }
  return out;
}

function applicationFromInterview(iv: Interview): ApplicationFormState {
  return {
    accountId: typeof iv.accountId === 'object' ? iv.accountId._id : iv.accountId || '',
    companyName: iv.companyName || '',
    appliedPosition: iv.appliedPosition || '',
    jobUrl: iv.jobUrl || '',
    companyUrl: iv.companyUrl || '',
    companyResearch: iv.companyResearch || '',
    link: iv.resumeLink ? { mode: 'keep' } : { mode: 'search' },
    appliedBy: iv.appliedBy ? (iv.appliedBy.kind === 'self' ? SELF : iv.appliedBy.bidderId || '') : '',
    // Saved already: a profile change doesn't replace it.
    appliedByTouched: !!iv.appliedBy,
  };
}

function formatWhen(iso: string | null | undefined, tz: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return formatInZone(d, tz, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

/** The form as the user sees it, for "has anything changed?". "Applied by" filled in by the app (the profile's default)
 *  is not a change the user made. */
function snapshot(app: ApplicationFormState, round: RoundFormState, markPrevious: boolean, previousFeedback: string): string {
  const { appliedBy, appliedByTouched, ...rest } = app;
  return JSON.stringify({ app: rest, appliedBy: appliedByTouched ? appliedBy : '', round, markPrevious, previousFeedback });
}

const SAVED_MESSAGE: Record<InterviewFormMode, string> = {
  new: 'Interview created',
  editDetails: 'Details saved',
  addRound: 'Round added',
  editRound: 'Round saved',
};

const SUBMIT: Record<InterviewFormMode, { label: string; busy: string }> = {
  new: { label: 'Create interview', busy: 'Creating…' },
  addRound: { label: 'Add round', busy: 'Adding…' },
  editDetails: { label: 'Save', busy: 'Saving…' },
  editRound: { label: 'Save', busy: 'Saving…' },
};

/** Cancel and the submit button of an interview form; the panel shows it in its footer (`form` ties the button to the
 *  form, which lives in the panel's scrolling body). Submit stays enabled: a submit with gaps names them under the
 *  fields. `cancel`: a ready Cancel button (the panel's guarded one) instead of one calling `onCancel`. */
export function InterviewFormFooter({
  formId, mode, saving, onCancel, cancel,
}: {
  formId: string;
  mode: InterviewFormMode;
  saving: boolean;
  onCancel?: () => void;
  cancel?: ReactNode;
}) {
  return (
    <>
      {cancel ?? <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>Cancel</Button>}
      <Button
        type="submit"
        size="sm"
        form={formId}
        busy={saving}
        busyLabel={SUBMIT[mode].busy}
      >
        {SUBMIT[mode].label}
      </Button>
    </>
  );
}

/** The one interview form: application details, a round, or both. With `onStateChange` the panel around it shows the
 *  footer (`hideFooter`) and asks before discarding typed changes. */
export default function InterviewForm({
  mode,
  interview,
  roundId,
  prefill,
  onSaved,
  onCancel,
  onResearched,
  formId: givenFormId,
  hideFooter = false,
  onStateChange,
}: {
  mode: InterviewFormMode;
  interview?: Interview | null;
  roundId?: string;
  prefill?: RoundPrefill;
  onSaved: (saved: Interview) => void;
  onCancel: () => void;
  /** Company research was saved on the interview (outside the form's own Save). */
  onResearched?: (res: { companyUrl: string; companyResearch: string }) => void;
  /** Id of the `<form>`, for a submit button outside it. */
  formId?: string;
  /** The panel renders `InterviewFormFooter` itself. */
  hideFooter?: boolean;
  onStateChange?: (state: InterviewFormState) => void;
}) {
  const idPrefix = useId();
  const formId = givenFormId ?? `${idPrefix}-form`;
  // The zone the date and time are typed in stays the one the form opened with: changing the page's zone while the
  // form is open must not move the round (10:00 Eastern saved as 10:00 Pacific).
  const { tz: openedTz } = useInterviewTimezone();
  const [tz] = useState(openedTz);
  const { user } = useAuth();
  // A new interview is owned by whoever creates it.
  const ownerId = interview
    ? (typeof interview.createdBy === 'object' ? interview.createdBy?._id : interview.createdBy)
    : user?.id;
  // The owner, Admin and interview managers assign the caller.
  // Interviewers, type and meeting link: the owner and Admin only (the server refuses an interview manager).
  const detailsEditable = mode === 'editRound' && (user?.role === 'admin' || ownerId === user?.id);
  const callerEditable = mode !== 'editRound' || user?.role === 'admin' || user?.role === 'interview_manager' || ownerId === user?.id;
  const history = interview?.stageHistory ?? [];
  const entry = mode === 'editRound' ? history.find((e) => e.id === roundId) : undefined;
  const previous = history[history.length - 1];
  const previousOpen = mode === 'addRound' && !!previous
    && ['scheduled', 'completed'].includes(normalizeInterviewStatus(previous.status));

  const [app, setApp] = useState<ApplicationFormState>(() => (interview ? applicationFromInterview(interview) : blankApplication()));
  // As loaded: editing a round saves the application only when it changed.
  const [savedApp] = useState(app);
  const [round, setRound] = useState<RoundFormState>(() => (entry
    ? roundFromEntry(entry, tz)
    : blankRound({
      date: prefill?.date,
      time: prefill?.time,
      stage: prefill?.stage ?? (mode === 'addRound' ? nextStage(history) : ''),
      callerEnabled: prefill?.caller,
    }, tz)));
  const updateRound = (p: Partial<RoundFormState>) => setRound((r) => ({ ...r, ...p }));
  const [markPrevious, setMarkPrevious] = useState(true);
  const [previousFeedback, setPreviousFeedback] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const errorRef = useRef<HTMLDivElement>(null);
  const formRef = useRef<HTMLFormElement>(null);
  // Errors show under the fields after the first submit attempt (not while the user is still filling the form in).
  const [submitted, setSubmitted] = useState(false);
  // Asked once: an interview with no job link and no resume can't be counted in Statistics → Conversion.
  const [linkWarned, setLinkWarned] = useState(false);
  const asksJobLink = (mode === 'new' || mode === 'editDetails')
    && lacksJobLink(app.jobUrl, app.link, !!interview?.resumeLink);

  // Every form but Add round shows the application (company search, linked resume) above the round.
  const showApp = mode !== 'addRound';
  const showRound = mode !== 'editDetails';
  // Moving a saved, scheduled round: the reason is asked in the round fields and required to save.
  const reschedule = asksReschedule(entry, round, tz);
  const missing = missingFields(mode, showApp ? app : null, showRound ? round : null);
  if (reschedule && !round.rescheduleReason) missing.push('Reason it was rescheduled');
  const errors = submitted ? fieldErrors(missing) : undefined;

  // "Unsaved changes": anything differs from the form as it opened (research saved on its own moves the baseline).
  const [baseline, setBaseline] = useState(() => snapshot(app, round, markPrevious, previousFeedback));
  const dirty = snapshot(app, round, markPrevious, previousFeedback) !== baseline;

  const report = useRef(onStateChange);
  report.current = onStateChange;
  useLayoutEffect(() => {
    report.current?.({ dirty, saving });
  }, [dirty, saving]);
  // Gone (saved, or switched to another form): nothing of it is unsaved any more.
  useLayoutEffect(() => () => report.current?.(CLEAN_FORM), []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (missing.length) {
      setSubmitted(true);
      // After the errors render: focus the first invalid field, which reads its message.
      requestAnimationFrame(() => formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    if (asksJobLink && !linkWarned) {
      setLinkWarned(true);
      return;
    }
    setSaving(true);
    setError('');
    try {
      let saved: unknown;
      const appBody = {
        accountId: app.accountId,
        companyName: app.companyName.trim(),
        appliedPosition: app.appliedPosition.trim(),
        jobUrl: app.jobUrl.trim(),
        resumeLink: linkPayload(app.link),
        // Sent when new or changed, so an edit never re-checks a bidder saved earlier.
        appliedBy: mode === 'new' || app.appliedBy !== savedApp.appliedBy ? appliedByPayload(app.appliedBy) : undefined,
      };
      // Company website and summary exist on a saved interview only ("" clears the website).
      const savedBody = { ...appBody, companyUrl: app.companyUrl.trim(), companyResearch: app.companyResearch };
      if (mode === 'new') {
        saved = await api.createInterview({ ...appBody, round: roundPayload(round, tz) });
      } else if (mode === 'editDetails' && interview) {
        saved = await api.updateInterview(interview._id, savedBody);
      } else if (mode === 'addRound' && interview) {
        saved = await api.addInterviewStage(interview._id, {
          ...roundPayload(round, tz),
          markPreviousPassed: previousOpen && markPrevious,
          ...(previousOpen && markPrevious && previousFeedback.trim()
            ? { previousStatusNote: previousFeedback.trim() } : {}),
        });
      } else if (mode === 'editRound' && interview && roundId) {
        if (JSON.stringify(app) !== JSON.stringify(savedApp)) await api.updateInterview(interview._id, savedBody);
        const body: api.InterviewStageInput = {
          ...roundPayload(round, tz),
          ...(reschedule ? reschedulePayload(round.rescheduleReason, round.rescheduleNote) : {}),
          ...(detailsEditable ? roundDetailsPayload(round) : {}),
        };
        if (!round.callerEnabled && entry?.caller?.enabled) body.caller = { enabled: false };
        saved = await api.updateInterviewStage(interview._id, roundId, body);
      }
      notify.success(SAVED_MESSAGE[mode]);
      setBaseline(snapshot(app, round, markPrevious, previousFeedback));
      onSaved(saved as Interview);
    } catch (err) {
      // Shown once, at the top of the form, which scrolls to it (no second copy in a toast).
      setError(friendlyMessage(err, "Couldn't save the interview. Try again."));
      requestAnimationFrame(() => errorRef.current?.scrollIntoView?.({ block: 'nearest' }));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form ref={formRef} id={formId} onSubmit={submit} className="space-y-5" noValidate>
      {error && <div ref={errorRef} role="alert" className="alert-error break-words">{error}</div>}
      {linkWarned && asksJobLink && (
        <p role="status" className="banner-warning p-3 text-sm">
          No job link or resume — this interview can't be counted in Statistics → Conversion. Add the job link or pick
          the resume below, or press {SUBMIT[mode].label} again to save anyway.
        </p>
      )}
      {showApp && (
        <ApplicationFields
          app={app}
          onChange={(p) => setApp((a) => ({ ...a, ...p }))}
          idPrefix={idPrefix}
          savedLink={interview?.resumeLink}
          interviewId={interview?._id}
          onResearched={(res) => {
            // Research is saved on the interview by itself: it is not an unsaved change of this form.
            setBaseline((b) => {
              const parsed = JSON.parse(b) as { app: Record<string, unknown> };
              return JSON.stringify({ ...parsed, app: { ...parsed.app, companyUrl: res.companyUrl, companyResearch: res.companyResearch } });
            });
            onResearched?.(res);
          }}
          savedAppliedBy={interview?.appliedBy}
          autoAppliedBy={mode === 'new'}
          errors={errors}
        />
      )}
      {mode === 'editDetails' && history.length > 0 && (
        <section aria-label="Rounds">
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Rounds</h3>
          <ul className="space-y-1 text-sm">
            {history.toReversed().map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-2">
                <span className={`badge ${stageBadgeClass(e.stage)}`}>{stageLabel(e.stage)}</span>
                <span className="text-muted tabular-nums">{formatWhen(e.scheduledAt, tz)}</span>
                <span className={`badge ${interviewStatusBadgeClass(e.status)}`}>{interviewStatusLabel(e.status)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      {showRound && (
        <RoundFields
          round={round}
          onChange={updateRound}
          idPrefix={idPrefix}
          tz={tz}
          legend={mode === 'new' ? 'First round' : mode === 'addRound' ? 'Next round' : 'Round'}
          callerEditable={callerEditable}
          ownerId={ownerId}
          reschedule={reschedule}
          details={detailsEditable}
          errors={errors}
        />
      )}
      {previousOpen && previous && (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={markPrevious} onChange={(e) => setMarkPrevious(e.target.checked)} />
            Mark {stageLabel(previous.stage)} as Passed
          </label>
          {markPrevious && (
            <div>
              <label htmlFor={`${idPrefix}-previous-feedback`} className="form-label mb-1 block">
                Caller&apos;s feedback on {stageLabel(previous.stage)}
              </label>
              <textarea id={`${idPrefix}-previous-feedback`} className="input min-h-[72px] max-h-72 [field-sizing:content]" value={previousFeedback}
                maxLength={STATUS_NOTE_MAX} placeholder="How did it go? Feedback from the caller or the recruiter"
                onChange={(e) => setPreviousFeedback(e.target.value)} />
            </div>
          )}
        </div>
      )}
      {!hideFooter && (
        <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <InterviewFormFooter formId={formId} mode={mode} saving={saving} onCancel={onCancel} />
        </footer>
      )}
    </form>
  );
}
