/** Interview / pipeline stage labels and badge styling (shared across pages). */

/**
 * Per-round interview statuses. Rejected and canceled are statuses, never
 * stages; legacy values from older rows/clients are mapped on read.
 */
export const INTERVIEW_STATUSES = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'completed', label: 'Completed' },
  { value: 'passed', label: 'Passed' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'canceled', label: 'Canceled' },
] as const;

export type InterviewStatusValue = (typeof INTERVIEW_STATUSES)[number]['value'];

const LEGACY_STATUS: Record<string, InterviewStatusValue> = {
  failed: 'rejected',
  no_show: 'canceled',
  rescheduled: 'scheduled',
};

export function normalizeInterviewStatus(status?: string | null): InterviewStatusValue | '' {
  if (!status) return '';
  let s = status;
  if (s.startsWith('InterviewStatus.')) s = s.slice('InterviewStatus.'.length);
  const mapped = LEGACY_STATUS[s] ?? s;
  return INTERVIEW_STATUSES.some((x) => x.value === mapped) ? (mapped as InterviewStatusValue) : '';
}

/** Longest reason / feedback the API accepts. */
export const STATUS_NOTE_MAX = 2000;

type StatusNoteCopy = { title: string; statusLabel: string; label: string; placeholder: string; hint: string; short: string };

/**
 * Statuses that take free text, saved on the round as `statusNote`: the details next to the reason (Canceled,
 * Rejected) or the caller's feedback (Passed, on to the next round). Optional.
 */
const STATUS_NOTE_COPY: Partial<Record<InterviewStatusValue, StatusNoteCopy>> = {
  canceled: {
    title: 'Cancel round',
    statusLabel: 'Canceled',
    label: 'Details (optional)',
    placeholder: 'e.g. "Recruiter said the role was filled internally"',
    hint: 'Shown on the round.',
    short: 'Reason',
  },
  passed: {
    title: 'Passed to next round',
    statusLabel: 'Passed',
    label: "Caller's feedback",
    placeholder: 'How did it go? Feedback from the caller or the recruiter',
    hint: 'Shown on the round so the next caller can prepare. Leave empty if there is none yet.',
    short: 'Feedback',
  },
  rejected: {
    title: 'Reject round',
    statusLabel: 'Rejected',
    label: 'Details (optional)',
    placeholder: 'Feedback from the caller or the recruiter',
    hint: 'Shown on the round.',
    short: 'Feedback',
  },
};

export function statusNotePrompt(status?: string | null): StatusNoteCopy | null {
  const s = normalizeInterviewStatus(status);
  return (s && STATUS_NOTE_COPY[s]) || null;
}

/** "Reason" / "Feedback" for a saved note; "Note" for a status that doesn't ask. */
export function statusNoteLabel(status?: string | null): string {
  return statusNotePrompt(status)?.short ?? 'Note';
}

export type ReasonOption = { value: string; label: string; help?: string };

/** Why a round was canceled or rescheduled. The keys are the API contract (`statusReason`, `rescheduleReason`). */
export const CANCEL_REASONS: ReasonOption[] = [
  { value: 'company', label: 'Company', help: "They canceled or moved it, or the interviewer didn't join." },
  { value: 'me', label: 'Me', help: "I didn't confirm the time clearly with the company or the caller." },
  { value: 'caller', label: 'Caller', help: 'The caller had a schedule conflict or a personal matter.' },
  { value: 'job_mismatch', label: "Job doesn't match", help: 'The location, no remote work or another requirement ruled it out.' },
  { value: 'technical', label: 'Technical issue', help: 'Audio, video, internet or the meeting link failed.' },
];

/** Why a round was rejected. The keys are the API contract (`statusReason`). */
export const REJECT_REASONS: ReasonOption[] = [
  { value: 'no_reason', label: 'No reason given' },
  { value: 'no_answer', label: 'No answer from the company' },
  { value: 'location', label: 'Location, work permit or clearance' },
  { value: 'language', label: 'Language or communication' },
  { value: 'technical_answers', label: 'Weak technical answers' },
  { value: 'experience', label: "Experience didn't match (stack, seniority, domain)" },
  { value: 'background', label: 'Slip in the background story' },
  { value: 'test', label: 'Failed test or take-home' },
  { value: 'pay', label: 'Pay or contract terms' },
  { value: 'other_candidate', label: 'Another candidate chosen or position filled' },
  { value: 'av', label: 'Audio or video problem' },
  { value: 'other', label: 'Other' },
];

/** Picked when a time change is only a correction: the new time is saved and no reschedule is logged. Never sent. */
export const JUST_FIXING_TIME = 'fix';
export const RESCHEDULE_QUESTION = 'Why was it rescheduled?';
export const RESCHEDULE_REASONS: ReasonOption[] = [
  ...CANCEL_REASONS,
  { value: JUST_FIXING_TIME, label: 'Just fixing the time', help: "The time was entered wrong. This won't count as a reschedule." },
];

/** The required reason for a status: Canceled and Rejected have one, every other status has none. */
export function statusReasonPrompt(status?: string | null): { question: string; options: ReasonOption[] } | null {
  const s = normalizeInterviewStatus(status);
  if (s === 'canceled') return { question: 'Why was it canceled?', options: CANCEL_REASONS };
  if (s === 'rejected') return { question: 'Why was it rejected?', options: REJECT_REASONS };
  return null;
}

/**
 * What to show for a round's status: the reason's label, then the details ("Reason: Company — role filled").
 * Rounds from before reasons existed have only the note; null when there is nothing to show.
 */
export function statusWhy(
  status?: string | null, reason?: string | null, note?: string | null,
): { label: string; text: string } | null {
  const picked = statusReasonPrompt(status)?.options.find((o) => o.value === reason)?.label;
  const text = [picked, note?.trim()].filter(Boolean).join(' — ');
  return text ? { label: picked ? 'Reason' : statusNoteLabel(status), text } : null;
}

export function interviewStatusLabel(status?: string | null): string {
  const s = normalizeInterviewStatus(status);
  return INTERVIEW_STATUSES.find((x) => x.value === s)?.label ?? '—';
}

/**
 * A round status as a badge, one look everywhere: the shared `badge-*` classes (sky scheduled, zinc completed, emerald
 * passed, red rejected, zinc struck through canceled). Always next to the status text, never colour alone.
 */
export function interviewStatusBadgeClass(status?: string | null): string {
  switch (normalizeInterviewStatus(status)) {
    case 'scheduled':
      return 'badge-info';
    case 'passed':
      return 'badge-success';
    case 'rejected':
      return 'badge-danger';
    case 'canceled':
      return 'badge-neutral line-through';
    case 'completed':
    default:
      return 'badge-neutral';
  }
}

/** The status colours of `interviewStatusBadgeClass` for a control that is not a badge (the status select). */
export function interviewStatusTint(status?: string | null): string {
  switch (normalizeInterviewStatus(status)) {
    case 'scheduled':
      return 'border-sky-200 bg-sky-50 text-sky-700 dark:border-sky-900/50 dark:bg-sky-950/40 dark:text-sky-300';
    case 'passed':
      return 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/50 dark:bg-emerald-950/40 dark:text-emerald-300';
    case 'rejected':
      return 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300';
    case 'canceled':
    case 'completed':
    default:
      return 'border-zinc-200 bg-zinc-100 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300';
  }
}

/** One dot colour per status, for the totals strip, the round trail and the round timeline (same hues as the badges). */
export const STATUS_DOT: Record<string, string> = {
  scheduled: 'bg-sky-500',
  completed: 'bg-zinc-500 dark:bg-zinc-400',
  passed: 'bg-emerald-500',
  rejected: 'bg-red-500',
  canceled: 'bg-zinc-300 dark:bg-zinc-600',
};

/** Board-level stage shown in the interview form (Tech expands to sub-stages). */
export const BOARD_FORM_STAGES = [
  { value: 'ai_interview', label: 'AI Interview' },
  { value: 'intro', label: 'Intro' },
  { value: 'tech', label: 'Tech' },
  { value: 'cultural', label: 'Hiring Manager' },
  { value: 'panel', label: 'Panel' },
  { value: 'final', label: 'Final' },
] as const;

/** Sub-stages that live under the Tech board column. */
export const TECH_SUB_STAGES = [
  { value: 'tech_round_1', label: 'Tech round 1' },
  { value: 'tech_round_2', label: 'Tech round 2' },
  { value: 'live_coding', label: 'Live Coding' },
  { value: 'system_design', label: 'System Design' },
  { value: 'home_assessment', label: 'Home Assessment' },
] as const;

export const TECH_SUB_STAGE_VALUES = TECH_SUB_STAGES.map((s) => s.value);

export function isTechSubStage(stage?: string | null): boolean {
  return !!stage && (TECH_SUB_STAGE_VALUES as readonly string[]).includes(stage);
}

/** True when the stored stage belongs in the Tech pan (including legacy `tech`). */
export function isTechBoardStage(stage?: string | null): boolean {
  return stage === 'tech' || stage === 'tech1' || stage === 'tech2' || isTechSubStage(stage);
}

/** Map a stored API stage → board-level form stage value. */
export function toBoardFormStage(stage?: string | null): string {
  if (!stage) return '';
  if (isTechBoardStage(stage)) return 'tech';
  if (stage === 'hiring_manager') return 'cultural';
  return stage;
}

/** Tech sub-stage value for the form (empty when not a known tech sub-stage). */
export function toTechSubStage(stage?: string | null): string {
  if (!stage) return '';
  if (stage === 'tech' || stage === 'tech1') return 'tech_round_1';
  if (stage === 'tech2') return 'tech_round_2';
  if (isTechSubStage(stage)) return stage;
  return '';
}

/**
 * Coerce legacy/generic tech keys to a concrete Tech sub-stage.
 * Plain `tech` is a board column, not a real interview stage — never show/store it.
 * Also strip leaked Python enum labels like `InterviewStage.tech`.
 */
export function normalizeInterviewStage(stage?: string | null): string {
  if (!stage) return '';
  let s = stage;
  if (s.startsWith('InterviewStage.')) s = s.slice('InterviewStage.'.length);
  if (s === 'tech' || s === 'tech1') return 'tech_round_1';
  if (s === 'tech2') return 'tech_round_2';
  if (s === 'hiring_manager') return 'cultural';
  return s;
}

/** Resolve form board stage + optional tech sub-stage into the API stage string. */
export function resolveInterviewStage(boardStage: string, techSubStage: string): string {
  if (!boardStage) return '';
  // Tech is only a board column — no stage until a sub-stage is chosen.
  if (boardStage === 'tech') return techSubStage || '';
  return boardStage;
}

export const INTERVIEW_STAGES = [
  { value: 'ai_interview', label: 'AI Interview' },
  { value: 'intro', label: 'Intro' },
  { value: 'tech_round_1', label: 'Tech round 1' },
  { value: 'tech_round_2', label: 'Tech round 2' },
  { value: 'live_coding', label: 'Live Coding' },
  { value: 'system_design', label: 'System Design' },
  { value: 'home_assessment', label: 'Home Assessment' },
  { value: 'cultural', label: 'Hiring Manager' },
  { value: 'panel', label: 'Panel' },
  { value: 'final', label: 'Final' },
] as const;

/** Canonical interview-stage order (mirrors backend STAGE_ORDER, minus bid_sent/terminal). */
export const INTERVIEW_STAGE_ORDER = [
  'intro',
  'tech_round_1',
  'tech_round_2',
  'live_coding',
  'system_design',
  'home_assessment',
  'panel',
  'cultural',
  'ai_interview',
  'final',
] as const;

export type InterviewStageValue = (typeof INTERVIEW_STAGE_ORDER)[number];

const INTERVIEW_STAGE_SET = new Set<string>(INTERVIEW_STAGE_ORDER);

export function isInterviewStage(stage: string): stage is InterviewStageValue {
  return INTERVIEW_STAGE_SET.has(normalizeInterviewStage(stage));
}

/** Distinct interview stages reached, from history + current stage, in pipeline order. */
export function getReachedInterviewStages(app: {
  stage: string;
  stageHistory: Array<{ stage: string }>;
}): string[] {
  const reached = new Set<string>();
  for (const h of app.stageHistory) {
    const s = normalizeInterviewStage(h.stage);
    if (isInterviewStage(s)) reached.add(s);
  }
  const current = normalizeInterviewStage(app.stage);
  if (isInterviewStage(current)) reached.add(current);
  return INTERVIEW_STAGE_ORDER.filter((s) => reached.has(s));
}

/** Chronological movement trail for an interview card (history + current). */
export function getInterviewMovementTrail(iv: {
  stage?: string | null;
  stageHistory?: Array<{ stage: string }>;
}): string[] {
  return getInterviewMovementEntries(iv).map((e) => e.stage);
}

export type MovementEntry = { id?: string; stage: string; scheduledAt?: string };

/** Movement trail with per-round scheduled dates (YYYY-MM-DD when available). */
export function getInterviewMovementEntries(iv: {
  stage?: string | null;
  scheduledAt?: string | null;
  stageHistory?: Array<{ id?: string; stage: string; scheduledAt?: string | null }>;
}): MovementEntry[] {
  const trail: MovementEntry[] = [];
  const toDate = (raw?: string | null): string | undefined => {
    if (!raw) return undefined;
    // Prefer the calendar date prefix so UTC midnight does not shift the day.
    if (/^\d{4}-\d{2}-\d{2}/.test(raw)) return raw.slice(0, 10);
    const d = new Date(raw);
    if (isNaN(d.getTime())) return undefined;
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd}`;
  };
  const push = (rawStage?: string | null, rawDate?: string | null, id?: string) => {
    const s = normalizeInterviewStage(rawStage);
    if (!s) return;
    const date = toDate(rawDate);
    const tip = trail[trail.length - 1];
    if (tip?.stage === s) {
      if (date && tip.scheduledAt !== date) tip.scheduledAt = date;
      if (!tip.id && id) tip.id = id;
      return;
    }
    trail.push({ stage: s, ...(id ? { id } : {}), ...(date ? { scheduledAt: date } : {}) });
  };
  for (const h of iv.stageHistory ?? []) {
    push(h.stage, h.scheduledAt, h.id);
  }
  push(iv.stage, iv.scheduledAt);
  return trail;
}

const EXTRA_LABELS: Record<string, string> = {
  bid_sent: 'Applied',
  offer: 'Offer',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  hiring_manager: 'Hiring Manager',
  tech: 'Tech round 1',
  tech1: 'Tech round 1',
  tech2: 'Tech round 2',
};

export function stageLabel(stage?: string | null): string {
  if (!stage) return '—';
  const s = normalizeInterviewStage(stage) || stage;
  return INTERVIEW_STAGES.find((x) => x.value === s)?.label
    ?? EXTRA_LABELS[s]
    ?? EXTRA_LABELS[stage]
    ?? s.replace(/_/g, ' ');
}

export function stageBadgeClass(stage?: string | null): string {
  switch (stage) {
    case 'intro':
      return 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';
    case 'tech':
    case 'tech_round_1':
    case 'tech_round_2':
    case 'tech1':
    case 'tech2':
      // Not blue: a tech stage must not look like the (sky) Scheduled status next to it.
      return 'bg-violet-100 text-violet-800 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800';
    case 'panel':
      return 'bg-purple-100 text-purple-800 border-purple-200 dark:bg-purple-950/40 dark:text-purple-300 dark:border-purple-800';
    case 'live_coding':
      return 'bg-teal-100 text-teal-800 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800';
    case 'system_design':
      return 'bg-cyan-100 text-cyan-800 border-cyan-200 dark:bg-cyan-950/40 dark:text-cyan-300 dark:border-cyan-800';
    case 'home_assessment':
      return 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800';
    case 'cultural':
    case 'hiring_manager':
      return 'bg-pink-100 text-pink-800 border-pink-200 dark:bg-pink-950/40 dark:text-pink-300 dark:border-pink-800';
    case 'final':
      return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800';
    case 'ai_interview':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    case 'offer':
      return 'bg-emerald-100 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800';
    case 'rejected':
      return 'bg-red-100 text-red-800 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-800';
    case 'withdrawn':
      return 'bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-400 dark:border-zinc-700';
    case 'bid_sent':
      return 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';
    default:
      return 'bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700';
  }
}
