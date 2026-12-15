import { useCallback, useContext, useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import { AuthContext } from '../auth/AuthContext';
import * as api from '../api/endpoints';

/**
 * Tasks whose pick is the person's next default: the cover letter and the answers to application questions. They are
 * written for many jobs in a row, so a person who prefers another model than the system default should pick it once.
 * Resume and the judge start on the default on every visit.
 */
const REMEMBERED: ReadonlySet<api.ModelTask> = new Set<api.ModelTask>(['cover_letter', 'screening']);

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* storage unavailable (private mode, full): the pick then lasts for this visit only */
  }
}

export interface ModelChoice {
  /** Providers the server can use, in picker order. */
  providers: api.ModelProviderInfo[];
  /** Provider of the current pick ('' when no models could be loaded). */
  provider: string;
  /** Switch provider: selects that provider's recommended preset. */
  setProvider: (id: string) => void;
  /** The current provider's suggested models, best first. */
  options: api.ModelOption[];
  /** Selected model id; '' when the model list could not load (callers then omit it). */
  value: string;
  setValue: (id: string) => void;
  loading: boolean;
}

/**
 * The selectable models for one task plus the user's current pick.
 *
 * `value` is the pick, else the server's default, else the first model. For the cover letter and the answers
 * (`REMEMBERED`) the pick is kept in this browser, per person, and is the starting model of the next card and visit;
 * a remembered model the server no longer offers falls back to the default. Every other task starts on the default
 * on each visit: its pick lasts until the page is reloaded. It is '' when the model list could not load: callers
 * then omit the model from the request and the server picks, so generation never depends on this endpoint.
 *
 * `scope` 'job_applies' (resume only): the cheap models Job Applies tailors with.
 */
export function useModelChoice(task: api.ModelTask, scope?: 'job_applies'): ModelChoice {
  // Read without `useAuth`, which throws outside the provider: a picker must not need a signed-in tree to render.
  const userId = useContext(AuthContext)?.user?.id;
  const remembered = REMEMBERED.has(task) && !scope;
  // `v3`: picks stored under the older `resume-model:<user>:<task>` and `resume-model:v2:…` keys are left alone.
  const storageKey = `resume-model:v3:${userId ?? 'anon'}:${task}`;
  const { data, isLoading } = useSWR(
    scope ? ['resume-models', task, scope] : ['resume-models', task],
    () => (scope ? api.listJobAppliesResumeModels() : api.listResumeModels(task)),
    { shouldRetryOnError: false, revalidateOnFocus: false },
  );
  const [picked, setPicked] = useState<string | null>(() => (remembered ? readStored(storageKey) : null));
  // The person can change after the first render (the session loads); another tab can pick too.
  useEffect(() => {
    if (!remembered) return;
    setPicked(readStored(storageKey));
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey) setPicked(e.newValue);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [remembered, storageKey]);

  const all = useMemo(() => data?.models ?? [], [data]);
  const providers = useMemo(() => data?.providers ?? [], [data]);
  const value = useMemo(() => {
    if (picked && all.some((o) => o.id === picked)) return picked;
    return data?.defaultId ?? all[0]?.id ?? '';
  }, [picked, all, data]);
  const provider = all.find((o) => o.id === value)?.provider ?? '';
  const options = useMemo(() => all.filter((o) => o.provider === provider), [all, provider]);

  const setValue = useCallback(
    (id: string) => {
      setPicked(id);
      if (remembered) writeStored(storageKey, id);
    },
    [remembered, storageKey],
  );
  const setProvider = useCallback(
    (id: string) => {
      const preset = all.find((o) => o.provider === id && o.recommended) ?? all.find((o) => o.provider === id);
      if (preset) setValue(preset.id);
    },
    [all, setValue],
  );

  return { providers, provider, setProvider, options, value, setValue, loading: isLoading };
}
