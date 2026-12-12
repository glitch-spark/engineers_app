import type {
  EvalRole,
  PromptEvalPromptSource,
  PromptEvalRowStatus,
  PromptEvalRun,
  PromptEvalRunStatus,
  UnitPick,
} from '../../api/endpoints';
import { formatDate, formatDateTime } from '../../lib/dates';

/** Run timestamps are naive UTC ("2026-12-11T10:54:26.232"): read them as UTC, not as local time. */
export function utcDate(iso: string | null | undefined): Date | null {
  if (!iso) return null;
  const d = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(iso) ? iso : `${iso}Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Dec 11, 2026, 10:54 AM" for a run timestamp ("—" when missing). */
export const runDateTime = (iso: string | null | undefined): string => formatDateTime(utcDate(iso));

/** "Dec 11, 2026" for a run timestamp ("—" when missing). */
export const runDate = (iso: string | null | undefined): string => formatDate(utcDate(iso));

export const ROLE_LABEL: Record<EvalRole, string> = {
  fullstack: 'Fullstack',
  frontend: 'Frontend',
  backend: 'Backend',
  ai: 'AI',
  ml: 'ML',
  llm: 'LLM',
  data: 'Data',
  test: 'Test',
  senior_swe: 'Senior SWE',
  staff_swe: 'Staff SWE',
};

export const RUN_STATUS_LABEL: Record<PromptEvalRunStatus, string> = {
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  stopped: 'Stopped',
};

export const RUN_STATUS_BADGE: Record<PromptEvalRunStatus, string> = {
  running: 'badge-info',
  done: 'badge-success',
  failed: 'badge-danger',
  stopped: 'badge-warning',
};

/** What stopping asks before it does it (the same words on the run page and in the list). */
export const STOP_RUN_QUESTION = {
  title: 'Stop this run?',
  body: 'No more job descriptions are started. Rows that already finished keep their scores; the rest are marked failed. A model call already in flight may still be billed.',
  confirmLabel: 'Stop run',
  busyLabel: 'Stopping…',
} as const;

export const ROW_STATUS_LABEL: Record<PromptEvalRowStatus, string> = {
  pending: 'Pending',
  generating: 'Generating',
  judging: 'Judging',
  done: 'Done',
  failed: 'Failed',
};

export const ROW_STATUS_BADGE: Record<PromptEvalRowStatus, string> = {
  pending: 'badge-neutral',
  generating: 'badge-info',
  judging: 'badge-info',
  done: 'badge-success',
  failed: 'badge-danger',
};

export const PROMPT_SOURCE_LABEL: Record<PromptEvalPromptSource, string> = {
  custom: 'Edited in the eval form',
  profile: 'Profile prompt',
  global: 'Global prompt',
  none: 'No custom prompt (built-in rules only)',
};

/** Server-side cap, mirrored so the picker can stop at it. */
export const MAX_JDS_PER_RUN = 50;

export const isRunActive = (status: PromptEvalRunStatus) => status === 'running';

/** Badge class for a 0-100 score: same bands as the judge rubric. */
export function scoreClass(n: number | null | undefined): string {
  if (n == null) return 'badge-neutral';
  if (n >= 80) return 'badge-success';
  if (n >= 65) return 'badge-info';
  if (n >= 50) return 'badge-warning';
  return 'badge-danger';
}

/** 'anthropic:claude-opus-5-5' → 'claude-opus-5-5'; empty → 'default'. */
export function modelShort(id: string | null | undefined): string {
  if (!id) return 'default';
  const i = id.indexOf(':');
  return i >= 0 ? id.slice(i + 1) : id;
}

/** The judge as shown in run lists: 'rules' for the Job Applies rules judge, else the model's short name. */
export function judgeLabel(run: Pick<PromptEvalRun, 'judgeMode' | 'judgeModelId'>): string {
  return run.judgeMode === 'rules' ? 'rules' : modelShort(run.judgeModelId);
}

/** How a run used the profile's resume units: the whole profile, one named unit, or (older runs) one prompt. */
export function promptModeLabel(run: Pick<PromptEvalRun, 'promptMode' | 'units'>): string {
  const units = run.units ?? [];
  if (run.promptMode === 'profile') return `whole profile · ${units.length} unit${units.length === 1 ? '' : 's'}`;
  return units[0] ? `unit: ${units[0].name}` : 'one prompt';
}

export const UNIT_PICK_LABEL: Record<UnitPick, string> = {
  auto: 'auto',
  manual: 'manual',
  single: 'the run’s unit',
};

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null) return '';
  if (ms < 1000) return `${ms} ms`;
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  return `${Math.floor(s / 60)}m ${s % 60}s`;
}

export function formatScore(n: number | null | undefined): string {
  return n == null ? '—' : String(Math.round(n));
}

/** How a run is named in headers and legends: its label, else when it ran. */
export function runTitle(run: PromptEvalRun): string {
  return run.label?.trim() || runDateTime(run.createdAt);
}

/**
 * Series colors for overlaid runs, one slot per run in fixed order (validated categorical palette, light and
 * dark steps). Identity never relies on color alone: the legend and the matrix below name every run.
 */
export const SERIES_COLORS: { light: string; dark: string }[] = [
  { light: '#2a78d6', dark: '#3987e5' },
  { light: '#eb6834', dark: '#d95926' },
  { light: '#1baf7a', dark: '#199e70' },
  { light: '#eda100', dark: '#c98500' },
];

export const MAX_COMPARE = SERIES_COLORS.length;
