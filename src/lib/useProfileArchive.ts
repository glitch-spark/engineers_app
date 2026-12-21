import { useCallback, useRef, useState } from 'react';
import { useSWRConfig } from 'swr';
import { updateAccount } from '../api/endpoints';
import { notify } from './notify';

type Named = { _id: string; name: string };

/**
 * Archive (at once, with an Undo) and unarchive a profile, then refresh whatever shows profiles. `busyId` is the
 * profile being saved. Both resolve to whether it worked; failures are reported here. Undo keeps working after the
 * row, or the whole page, is gone.
 */
export function useProfileArchive() {
  const { mutate } = useSWRConfig();
  const [busyId, setBusyId] = useState<string | null>(null);
  const saving = useRef(new Set<string>());

  const save = useCallback(async (acc: Named, archived: boolean): Promise<boolean> => {
    if (saving.current.has(acc._id)) return false;
    saving.current.add(acc._id);
    setBusyId(acc._id);
    try {
      await updateAccount(acc._id, { archived });
    } catch (err) {
      notify.error(err, `Couldn't ${archived ? 'archive' : 'unarchive'} "${acc.name}"`);
      return false;
    } finally {
      saving.current.delete(acc._id);
      setBusyId((id) => (id === acc._id ? null : id));
    }
    if (archived) notify.action(`"${acc.name}" archived`, 'Undo', () => void save(acc, false), { duration: 8000 });
    else notify.success(`"${acc.name}" is active again`);
    void mutate((key) => Array.isArray(key) && ['accounts', 'account-metrics', 'account'].includes(key[0] as string));
    return true;
  }, [mutate]);

  return {
    archive: useCallback((acc: Named) => save(acc, true), [save]),
    unarchive: useCallback((acc: Named) => save(acc, false), [save]),
    busyId,
  };
}
