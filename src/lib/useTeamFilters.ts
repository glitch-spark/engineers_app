import { useCallback, useMemo } from 'react';
import useSWR from 'swr';
import * as api from '../api/endpoints';
import { ApiError } from '../api/client';
import { notify } from './notify';
import { DAY_URL_DEFAULTS, TEAM_KEYS, type DayUrlValues } from './jobScraperFilters';

const KEY = 'job-scraper-review-filters';

export type TeamFilterState = {
  /** The team's values for TEAM_KEYS (defaults filled in); null while loading, after a failure, or from an older server. */
  values: Partial<DayUrlValues> | null;
  by: string | null;
  at: string | null;
  /** May change them (a review lead, or an older server without team filters: everyone's own filters as before). */
  canEdit: boolean;
  error: unknown;
  /** Loaded, failed or unsupported: the list can go ahead. */
  settled: boolean;
  retrying: boolean;
  retry: () => void;
  /** Save the team's values (lead only): shown at once, the server's answer replaces them, a failure rolls back. */
  save: (next: Partial<DayUrlValues>) => Promise<void>;
};

const teamValues = (filters: Record<string, string>): Partial<DayUrlValues> =>
  Object.fromEntries(TEAM_KEYS.map((k) => [k, filters[k] ?? DAY_URL_DEFAULTS[k]]));

/** To review's team filters, polled every 30 s and on focus so a lead's change reaches everyone's open page. */
export function useTeamFilters(): TeamFilterState {
  const { data, error, isValidating, mutate } = useSWR(KEY, api.getTeamFilters, {
    refreshInterval: 30_000, revalidateOnFocus: true, shouldRetryOnError: false,
  });
  const filtersKey = data ? JSON.stringify(data.filters) : null;
  // the same object until the team's filters change, so callers can key SWR and effects on it
  const values = useMemo(() => (filtersKey ? teamValues(JSON.parse(filtersKey)) : null), [filtersKey]);
  const save = useCallback(async (next: Partial<DayUrlValues>) => {
    const filters = Object.fromEntries(TEAM_KEYS.flatMap((k) => (next[k] !== undefined && next[k] !== DAY_URL_DEFAULTS[k] ? [[k, next[k]!]] : [])));
    try {
      await mutate(api.putTeamFilters(filters), {
        optimisticData: (cur) => ({ ...(cur ?? { by: null, at: null, canEdit: true }), filters }), rollbackOnError: true, revalidate: false,
      });
    } catch (e) {
      notify.error(e, "Couldn't save the team filters");
    }
  }, [mutate]);
  // A server from before team filters answers 404: everyone keeps their own filters, and that's not an error.
  const unsupported = error instanceof ApiError && error.status === 404;
  return {
    values, by: data?.by ?? null, at: data?.at ?? null, canEdit: data ? data.canEdit : true,
    error: data || unsupported ? null : error, settled: !!data || !!error, retrying: isValidating, retry: () => void mutate(), save,
  };
}
