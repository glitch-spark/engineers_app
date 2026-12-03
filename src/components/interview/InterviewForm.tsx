import { useId, useState, type FormEvent } from 'react';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { messageOf, notify } from '../../lib/notify';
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
import ApplicationFields from './ApplicationFields';
import RoundFields from './RoundFields';
import type { Interview } from './types';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';
import { formatInZone } from '../../lib/interviewTimezone';
import { useAuth } from '../../auth/useAuth';

/** `caller`: start with "Request a caller" on (new interview from the Caller interviews calendar). */
export type RoundPrefill = { date?: string; time?: string; stage?: string; caller?: boolean };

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

const SAVED_MESSAGE: Record<InterviewFormMode, string> = {
  new: 'Interview created',
  editDetails: 'Details saved',
  addRound: 'Round added',
  editRound: 'Round saved',
};

/** The one interview form: application details, a round, or both. */
export default function InterviewForm({
  mode,
  interview,
  roundId,
  prefill,
  onSaved,
  onCancel,
  onResearched,
}: {
  mode: InterviewFormMode;
  interview?: Interview | null;
  roundId?: string;
  prefill?: RoundPrefill;
  onSaved: (saved: Interview) => void;
  onCancel: () => void;
  /** Company research was saved on the interview (outside the form's own Save). */
  onResearched?: (res: { companyUrl: string; companyResearch: string }) => void;
}) {
  const idPrefix = useId();
  const { tz } = useInterviewTimezone();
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
  const hintId = `${idPrefix}-missing`;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (missing.length || saving) return;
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
      onSaved(saved as Interview);
    } catch (err) {
      setError(err instanceof ApiError ? messageOf(err, 'Failed to save') : 'Failed to save');
      notify.error(err, 'Failed to save interview');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="flex min-h-0 flex-1 flex-col" noValidate>
      <div className="flex-1 space-y-5 overflow-y-auto p-4">
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        {linkWarned && asksJobLink && (
          <p role="status" className="rounded border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-200">
            No job link or resume — this interview can't be counted in Statistics → Conversion. Add the job link or pick
            the resume below, or press Save again to save anyway.
          </p>
        )}
        {showApp && (
          <ApplicationFields
            app={app}
            onChange={(p) => setApp((a) => ({ ...a, ...p }))}
            idPrefix={idPrefix}
            savedLink={interview?.resumeLink}
            interviewId={interview?._id}
            onResearched={onResearched}
            savedAppliedBy={interview?.appliedBy}
            autoAppliedBy={mode === 'new'}
          />
        )}
        {mode === 'editDetails' && history.length > 0 && (
          <section aria-label="Rounds">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted mb-2">Rounds</h3>
            <ul className="space-y-1 text-sm">
              {[...history].reverse().map((e) => (
                <li key={e.id} className="flex items-center gap-2">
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
                <label htmlFor={`${idPrefix}-previous-feedback`} className="block text-sm font-medium mb-1">
                  Caller&apos;s feedback on {stageLabel(previous.stage)}
                </label>
                <textarea id={`${idPrefix}-previous-feedback`} className="input min-h-[72px]" value={previousFeedback}
                  maxLength={STATUS_NOTE_MAX} placeholder="How did it go? Feedback from the caller or the recruiter"
                  onChange={(e) => setPreviousFeedback(e.target.value)} />
              </div>
            )}
          </div>
        )}
      </div>
      <footer className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-zinc-200 bg-zinc-50/80 px-4 py-3 dark:border-zinc-800 dark:bg-zinc-900/80">
        {missing.length > 0 && (
          <p id={hintId} className="mr-auto text-xs text-muted">Required: {missing.join(', ')}</p>
        )}
        <button type="button" className="btn-outline text-sm" onClick={onCancel} disabled={saving}>Cancel</button>
        <button
          type="submit"
          className="btn text-sm"
          disabled={saving || missing.length > 0}
          aria-describedby={missing.length ? hintId : undefined}
        >
          {saving ? 'Saving…' : mode === 'new' ? 'Create interview' : mode === 'addRound' ? 'Add round' : 'Save'}
        </button>
      </footer>
    </form>
  );
}
