import { useCallback, useMemo, useState } from 'react';
import useSWR from 'swr';
import * as api from '../api/endpoints';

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
 * `value` is the pick made on this page, else the server's default, else the first model. A pick is never stored: a
 * reload starts on the default again. It is '' when the model list could not load: callers then omit the model from
 * the request and the server picks, so generation never depends on this endpoint.
 *
 * `scope` 'job_applies' (resume only): the cheap models Job Applies tailors with.
 */
export function useModelChoice(task: api.ModelTask, scope?: 'job_applies'): ModelChoice {
  const { data, isLoading } = useSWR(
    scope ? ['resume-models', task, scope] : ['resume-models', task],
    () => (scope ? api.listJobAppliesResumeModels() : api.listResumeModels(task)),
    { shouldRetryOnError: false, revalidateOnFocus: false },
  );
  const [picked, setPicked] = useState<string | null>(null);

  const all = useMemo(() => data?.models ?? [], [data]);
  const providers = useMemo(() => data?.providers ?? [], [data]);
  const value = useMemo(() => {
    if (picked && all.some((o) => o.id === picked)) return picked;
    return data?.defaultId ?? all[0]?.id ?? '';
  }, [picked, all, data]);
  const provider = all.find((o) => o.id === value)?.provider ?? '';
  const options = useMemo(() => all.filter((o) => o.provider === provider), [all, provider]);

  const setProvider = useCallback(
    (id: string) => {
      const preset = all.find((o) => o.provider === id && o.recommended) ?? all.find((o) => o.provider === id);
      if (preset) setPicked(preset.id);
    },
    [all],
  );

  return { providers, provider, setProvider, options, value, setValue: setPicked, loading: isLoading };
}
