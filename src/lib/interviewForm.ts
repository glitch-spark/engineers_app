/** Pure state helpers for the Application + Round interview form. */
import type {
  AppliedByInput, AppliedByOption, CallerInput, InterviewStageEntry, NoMatchReason, ResumeLinkInput, RoundInput,
  InterviewStageInput, RoundInterviewer,
} from '../api/endpoints';
import { blankInterviewer, interviewersFromForm } from './roundDetails';
import {
  INTERVIEW_STAGE_ORDER, JUST_FIXING_TIME, normalizeInterviewStatus, statusNotePrompt, statusReasonPrompt, type InterviewStatusValue,
} from './stageBadge';
import { browserZone, fromZoned, parseServerTime, zonedDateKey, zonedTime } from './interviewTimezone';

export type InterviewFormMode = 'new' | 'editDetails' | 'addRound' | 'editRound';

export type ApplicationFormState = {
  accountId: string;
  companyName: string;
  appliedPosition: string;
  jobUrl: string;
  /** The company's website ('' = none); edited on an existing interview only. */
  companyUrl: string;
  /** AI summary of the company's website (editable text). */
  companyResearch: string;
  link: LinkChoice;
  /** Who applied: '' = not set, SELF, or a bidder id. */
  appliedBy: string;
  /** Picked by hand: the profile's default no longer replaces it. */
  appliedByTouched: boolean;
};

export const SELF = 'self';

/** The default "Applied by" for a profile: its only bidder when it has exactly one, otherwise Self. */
export function defaultAppliedBy(bidders: AppliedByOption[]): string {
  const mine = bidders.filter((b) => b.onProfile);
  return mine.length === 1 ? mine[0].id : SELF;
}

/** What the API gets for "Applied by": nothing when not set. */
export function appliedByPayload(value: string): AppliedByInput | undefined {
  if (!value) return undefined;
  return value === SELF ? { kind: 'self' } : { kind: 'bidder', bidderId: value };
}

/**
 * The resume this interview came from. `keep`: the interview's saved link, unchanged (edit). `search`: nothing picked
 * yet (the Company box searches). `match`: a picked search result. `none`: no company found, and why.
 */
export type LinkChoice =
  | { mode: 'keep' }
  | { mode: 'search' }
  | { mode: 'match'; matchId: string }
  | { mode: 'none'; reason: NoMatchReason | ''; note: string };

export const NO_MATCH_REASONS: { value: NoMatchReason; label: string }[] = [
  { value: 'outside_app', label: 'Applied outside the app' },
  { value: 'recruiter', label: 'Recruiter reached out' },
  { value: 'referral', label: 'Referral' },
  { value: 'name_differs', label: 'Company name differs' },
  { value: 'other', label: 'Other' },
];

/** What the API gets for the link: nothing (keep the saved one / none picked), the pick, or the reason. */
export function linkPayload(link: LinkChoice): ResumeLinkInput | undefined {
  if (link.mode === 'match') return { matchId: link.matchId };
  if (link.mode === 'none' && link.reason) return { none: true, reason: link.reason, note: link.note.trim() };
  return undefined;
}

/**
 * True when nothing ties this interview to a bid: no job link, no resume picked (or kept), and no reason given for
 * having none. Statistics → Conversion can only count such an interview as "couldn't be tied to a job".
 */
export function lacksJobLink(jobUrl: string, link: LinkChoice, hasSavedLink: boolean): boolean {
  if (jobUrl.trim()) return false;
  if (link.mode === 'match') return false;
  if (link.mode === 'keep') return !hasSavedLink;
  if (link.mode === 'none') return !link.reason;
  return true;
}

export type RoundFormState = {
  stage: string;
  /** Local YYYY-MM-DD. */
  date: string;
  /** Local HH:MM. */
  time: string;
  durationMin: number;
  status: InterviewStatusValue;
  interviewerName: string;
  /** Owner / admin only, existing rounds only: the round's interviewers (replace the saved list). */
  interviewers: RoundInterviewer[];
  /** '' = not set. */
  interviewType: string;
  meetingUrl: string;
  note: string;
  /** The recruiter's reason (Canceled) or feedback (Passed / Rejected); sent only with those statuses. */
  statusNote: string;
  /** Why it was canceled / rejected (a key from that status's list); '' = not picked, or an older round. */
  statusReason: string;
  /** Asked when an existing scheduled round's start changes: a reschedule key or JUST_FIXING_TIME; '' = not picked. */
  rescheduleReason: string;
  rescheduleNote: string;
  callerEnabled: boolean;
  /** The saved caller's name (shown when it is not on the caller list). */
  callerName: string;
  /** Picked from the caller list: '' = not assigned yet, OFF_LIST_CALLER = a name not on the list. */
  callerId: string;
  /** callerId as saved: the caller is sent only when the pick changes, so a round keeps the caller it has. */
  callerIdSaved: string;
  callerMethod: string;
  callerMethodValue: string;
};

export const DEFAULT_START_TIME = '10:00';
/** A round's caller typed before the caller list existed (e.g. "David"). */
export const OFF_LIST_CALLER = '__off_list';
export const DEFAULT_DURATION_MIN = 60;
export const DURATION_OPTIONS = [15, 30, 45, 60, 90, 120];

export function blankApplication(): ApplicationFormState {
  return {
    accountId: '', companyName: '', appliedPosition: '', jobUrl: '', companyUrl: '', companyResearch: '', link: { mode: 'search' }, appliedBy: '',
    appliedByTouched: false,
  };
}

/** `tz` is the IANA zone the form's date and time are read in (default: browser). */
export function blankRound(
  opts: { date?: string; time?: string; stage?: string; callerEnabled?: boolean } = {},
  tz: string = browserZone(),
): RoundFormState {
  return {
    stage: opts.stage ?? '',
    date: opts.date ?? zonedDateKey(new Date(), tz),
    time: opts.time ?? DEFAULT_START_TIME,
    durationMin: DEFAULT_DURATION_MIN,
    status: 'scheduled',
    interviewerName: '',
    interviewers: [],
    interviewType: '',
    meetingUrl: '',
    note: '',
    statusNote: '',
    statusReason: '',
    rescheduleReason: '',
    rescheduleNote: '',
    callerEnabled: !!opts.callerEnabled,
    callerName: '',
    callerId: '',
    callerIdSaved: '',
    callerMethod: '',
    callerMethodValue: '',
  };
}

export function roundFromEntry(e: InterviewStageEntry, tz: string = browserZone()): RoundFormState {
  const start = e.scheduledAt ? parseServerTime(e.scheduledAt) : null;
  const end = e.endsAt ? parseServerTime(e.endsAt) : null;
  const valid = start && !isNaN(start.getTime());
  const minutes = valid && end && !isNaN(end.getTime()) ? Math.round((end.getTime() - start.getTime()) / 60000) : 0;
  const caller = e.caller;
  const typedName = caller?.callerName && caller.callerName !== 'TBD' ? caller.callerName : '';
  const callerId = caller?.callerId || (typedName ? OFF_LIST_CALLER : '');
  return {
    stage: e.stage || '',
    date: valid ? zonedDateKey(start, tz) : '',
    time: valid ? zonedTime(start, tz) : DEFAULT_START_TIME,
    durationMin: minutes > 0 ? minutes : DEFAULT_DURATION_MIN,
    status: normalizeInterviewStatus(e.status) || 'scheduled',
    interviewerName: e.interviewerName || '',
    // A round with only the old single name starts the list with it.
    interviewers: e.interviewers?.length
      ? e.interviewers.map((i) => ({ ...i }))
      : e.interviewerName ? [{ ...blankInterviewer(), name: e.interviewerName }] : [],
    interviewType: e.interviewType || '',
    meetingUrl: e.meetingUrl || '',
    note: e.note || '',
    statusNote: e.statusNote || '',
    statusReason: e.statusReason || '',
    rescheduleReason: '',
    rescheduleNote: '',
    callerEnabled: !!caller?.enabled,
    callerName: typedName,
    callerId,
    callerIdSaved: callerId,
    callerMethod: caller?.method || '',
    callerMethodValue: caller?.methodValue || '',
  };
}

/** The picked reason when it belongs to the round's status; '' for a status that takes none or a key from another list. */
function statusReasonOf(r: RoundFormState): string {
  return statusReasonPrompt(r.status)?.options.some((o) => o.value === r.statusReason) ? r.statusReason : '';
}

/** True when `date` + `time` (read in `tz`) is a different minute than the saved start. */
export function startMoved(scheduledAt: string | null | undefined, date: string, time: string, tz: string): boolean {
  if (!scheduledAt || !date || !time) return false;
  const was = Math.floor(parseServerTime(scheduledAt).getTime() / 60000);
  const now = Math.floor(fromZoned(date, time, tz).getTime() / 60000);
  return !isNaN(was) && !isNaN(now) && was !== now;
}

/**
 * The form asks "Why was it rescheduled?": only for a saved round that is scheduled (and stays so) whose start
 * changed. A new round, a held one, or one being canceled in the same save is not a reschedule.
 */
export function asksReschedule(entry: InterviewStageEntry | undefined, r: RoundFormState, tz: string = browserZone()): boolean {
  if (!entry || normalizeInterviewStatus(entry.status) !== 'scheduled' || r.status !== 'scheduled') return false;
  return startMoved(entry.scheduledAt, r.date, r.time || DEFAULT_START_TIME, tz);
}

/** What the round PATCH gets for the answer: nothing for "Just fixing the time" (the time is saved, no reschedule logged). */
export function reschedulePayload(reason: string, note: string): { rescheduleReason?: string; rescheduleNote?: string } {
  return reason && reason !== JUST_FIXING_TIME ? { rescheduleReason: reason, rescheduleNote: note.trim() } : {};
}

/** Date + time read in `tz` → UTC ISO; end = start + duration. */
export function roundPayload(r: RoundFormState, tz: string = browserZone()): RoundInput {
  const start = fromZoned(r.date, r.time || DEFAULT_START_TIME, tz);
  const end = new Date(start.getTime() + (r.durationMin || DEFAULT_DURATION_MIN) * 60000);
  const caller: CallerInput | undefined = r.callerEnabled
    ? {
      enabled: true,
      method: r.callerMethod || undefined,
      methodValue: r.callerMethodValue.trim(),
      // Only a changed pick is sent; left out, the round keeps its caller (or starts with none).
      ...(r.callerId !== r.callerIdSaved && r.callerId !== OFF_LIST_CALLER ? { callerId: r.callerId } : {}),
    }
    : undefined;
  return {
    stage: r.stage,
    scheduledAt: start.toISOString(),
    endsAt: end.toISOString(),
    status: r.status,
    interviewerName: r.interviewerName.trim(),
    note: r.note,
    statusNote: statusNotePrompt(r.status) ? r.statusNote.trim() : '',
    // Left out for a status that takes no reason: the server clears the saved one when the status changes.
    ...(statusReasonOf(r) ? { statusReason: statusReasonOf(r) } : {}),
    ...(caller ? { caller } : {}),
  };
}

/** The owner/admin-only round details for the round PATCH ('' clears the type and the link). */
export function roundDetailsPayload(r: RoundFormState): Pick<InterviewStageInput, 'interviewers' | 'interviewType' | 'meetingUrl'> {
  return {
    interviewers: interviewersFromForm(r.interviewers),
    interviewType: r.interviewType as InterviewStageInput['interviewType'],
    meetingUrl: r.meetingUrl.trim(),
  };
}

/** Next unused stage after the latest round, in pipeline order ('' when none is left). */
export function nextStage(history: { stage: string }[]): string {
  const order = INTERVIEW_STAGE_ORDER as readonly string[];
  const used = new Set(history.map((h) => h.stage));
  const tip = history[history.length - 1]?.stage;
  const from = tip ? order.indexOf(tip) + 1 : 0;
  return order.slice(Math.max(from, 0)).find((s) => !used.has(s)) ?? '';
}

/** Labels of required fields that are still empty for this form mode. */
export function missingFields(
  mode: InterviewFormMode,
  app: ApplicationFormState | null,
  round: RoundFormState | null,
): string[] {
  const out: string[] = [];
  if (mode !== 'addRound' && app) {
    if (!app.accountId) out.push('Profile');
    if (!app.companyName.trim()) out.push('Company');
    // A new interview says who applied; older ones may stay unset until someone picks.
    if (mode === 'new' && !app.appliedBy) out.push('Applied by');
    // A new interview links its resume or says why there's none; editing older ones may leave it unlinked.
    // Named after what the form shows: a result of the Company search, or the "No company found" box.
    if (mode === 'new' && app.link.mode === 'search') out.push('a Company search result or "No company found"');
    if (app.link.mode === 'none') {
      if (!app.link.reason) out.push('Reason');
      else if (app.link.reason === 'other' && !app.link.note.trim()) out.push('Note');
    }
  }
  if (mode !== 'editDetails' && round) {
    if (!round.stage) out.push('Stage');
    if (!round.date) out.push('Date');
    if (!round.time) out.push('Start time');
    if (statusReasonPrompt(round.status) && !statusReasonOf(round)) out.push(`Reason it was ${round.status}`);
  }
  return out;
}
