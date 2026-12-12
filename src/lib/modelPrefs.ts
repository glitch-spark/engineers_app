import type { ModelPrefs, ModelPrefsUpdate, PrefModelOption, PrefTask, TaskModelPrefs } from '../api/endpoints';

/** The tasks listed in Account settings > Models, in the order they appear. */
export const PREF_TASKS: readonly { task: PrefTask; label: string; what: string }[] = [
  { task: 'resume', label: 'Resume', what: 'Tailoring your resume to a job' },
  { task: 'cover_letter', label: 'Cover letter', what: 'Writing, reviewing and revising a cover letter' },
  { task: 'screening', label: 'Q&A answers', what: 'Answering application questions' },
];

/** The "no pick" choice of a provider control: the server decides (see each task's `serverDefaultId`). */
export const AUTO = 'auto';

export interface TaskPick {
  /** A model id, or null = automatic. */
  default: string | null;
  fallback: string | null;
}
export type PrefsForm = Record<PrefTask, TaskPick>;

const TASK_IDS = PREF_TASKS.map((t) => t.task);

/** The form as it opens: what is saved. A saved model the server can no longer run shows as automatic. */
export function formFromServer(data: ModelPrefs): PrefsForm {
  const form = {} as PrefsForm;
  for (const task of TASK_IDS) {
    const t = data.tasks[task];
    form[task] = {
      default: t.defaultUnavailable ? null : t.default,
      fallback: t.fallbackUnavailable ? null : t.fallback,
    };
  }
  return form;
}

function changed(task: PrefTask, form: PrefsForm, data: ModelPrefs): boolean {
  const saved = data.tasks[task];
  return form[task].default !== saved.default || form[task].fallback !== saved.fallback;
}

/** True when the form differs from what is saved. */
export function formIsDirty(form: PrefsForm, data: ModelPrefs): boolean {
  return TASK_IDS.some((task) => changed(task, form, data));
}

/** The request body: only the tasks that changed, each as a whole pair. */
export function toUpdate(form: PrefsForm, data: ModelPrefs): ModelPrefsUpdate {
  const body: ModelPrefsUpdate = {};
  for (const task of TASK_IDS) {
    if (changed(task, form, data)) body[task] = { default: form[task].default, fallback: form[task].fallback };
  }
  return body;
}

/** Provider id of a model id, or AUTO for no pick (or a model this list doesn't offer). */
export function providerOf(models: PrefModelOption[], id: string | null): string {
  return models.find((m) => m.id === id)?.provider ?? AUTO;
}

export function modelsOf(t: TaskModelPrefs, provider: string): PrefModelOption[] {
  return t.models.filter((m) => m.provider === provider);
}

/** The model a provider switch lands on: that provider's recommended one, never `avoid` (the default, for a fallback). */
export function pickForProvider(t: TaskModelPrefs, provider: string, avoid: string | null): string | null {
  const options = modelsOf(t, provider).filter((m) => m.id !== avoid);
  return (options.find((m) => m.recommended) ?? options[0])?.id ?? null;
}

/** What is wrong with a task's pair, in words for the fallback field; null when it can be saved. */
export function fallbackProblem(pick: TaskPick): string | null {
  return pick.fallback && pick.fallback === pick.default ? 'Pick a different model than the default.' : null;
}
