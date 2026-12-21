import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import * as api from '../../api/endpoints';
import { PROFILE_REGION_OPTIONS } from '../../lib/countries';
import { notify } from '../../lib/notify';
import type { ProfileDoc } from '../../lib/profileSetup';
import { useProfileArchive } from '../../lib/useProfileArchive';
import Button from '../Button';
import CountrySelect from '../CountrySelect';
import { SAVED } from '../LeaveGuard';
import Select from '../Select';
import Switch from '../Switch';
import { useConfirmDialog } from '../useConfirmDialog';
import { useSaveSection } from './ProfileSave';

export type SaveInto = (doc: ProfileDoc, fields: readonly (keyof ProfileDoc)[]) => Promise<unknown>;
type Fields = { name: string; country: string; region: string; showInGenerate: boolean };

/** Name, country, region and Show in Generate, saved together by the page's save bar (only what changed is sent). */
export default function ProfileDetails({ id, account, onSaved }: { id: string; account: ProfileDoc; onSaved: SaveInto }) {
  const saved: Fields = {
    name: (account.name ?? '').trim(),
    country: (account.country ?? '').toUpperCase(),
    region: account.region ?? '',
    showInGenerate: account.showInGenerate !== false,
  };
  // Only what was touched; everything else follows the saved profile.
  const [edits, setEdits] = useState<Partial<Fields>>({});
  const now = { ...saved, ...edits };
  const wanted = { ...now, name: now.name.trim() };
  const changed = (Object.keys(saved) as (keyof Fields)[]).filter((k) => wanted[k] !== saved[k]);
  const nameError = wanted.name ? null : 'A profile needs a name.';
  const edit = (change: Partial<Fields>) => setEdits((prev) => ({ ...prev, ...change }));

  useSaveSection('details', {
    label: 'Details',
    dirty: changed.length > 0,
    error: nameError,
    discard: () => setEdits({}),
    save: async () => {
      const doc = (await api.updateAccount(id, Object.fromEntries(changed.map((k) => [k, wanted[k]])))) as ProfileDoc;
      await onSaved(doc, changed);
      // What was typed while it saved stays.
      setEdits((prev) => Object.fromEntries(Object.entries(prev).filter(([k, v]) => v !== edits[k as keyof Fields])));
    },
  });

  return (
    <section className="panel space-y-4 p-6" aria-labelledby="details-title">
      <h2 id="details-title" className="card-title">Basics</h2>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,12rem)_minmax(8rem,10rem)]">
        <div>
          <label className="form-label mb-1 block" htmlFor="profile-name">Profile name</label>
          <input
            id="profile-name"
            className="input w-full text-sm"
            value={now.name}
            onChange={(e) => edit({ name: e.target.value })}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? 'profile-name-error' : undefined}
            autoComplete="off"
            placeholder="e.g. AI Full-stack, Backend, QA Engineer"
          />
          {nameError && <p id="profile-name-error" className="mt-1 text-xs text-red-700 dark:text-red-400">{nameError}</p>}
        </div>
        <div>
          <label className="form-label mb-1 block" htmlFor="profile-country">
            Country <span className="font-normal text-faint">(optional)</span>
          </label>
          <CountrySelect id="profile-country" value={now.country} onChange={(country) => edit({ country })} />
        </div>
        <div>
          <label className="form-label mb-1 block" htmlFor="profile-region">
            Region <span className="font-normal text-faint">(optional)</span>
          </label>
          <Select id="profile-region" value={now.region} onChange={(region) => edit({ region })} options={PROFILE_REGION_OPTIONS} className="text-sm" />
        </div>
      </div>
      <div className="max-w-md">
        <Switch
          label="Show in Generate"
          description="Lets you pick this profile on the Tailor resume page."
          checked={now.showInGenerate}
          onChange={(showInGenerate) => edit({ showInGenerate })}
        />
      </div>
    </section>
  );
}

/** Archive (at once, with Undo) and Delete (asks first, then goes to the list). */
export function ArchiveOrDelete({ id, name, archived }: { id: string; name: string; archived: boolean }) {
  const navigate = useNavigate();
  const { archive, unarchive, busyId } = useProfileArchive();
  const [confirm, confirmDialog] = useConfirmDialog();
  const profile = { _id: id, name };

  async function remove() {
    const done = await confirm({
      title: 'Delete profile?',
      body: (
        <>
          <p>"{name}" will be permanently deleted. This can't be undone.</p>
          {!archived && <p className="mt-2 text-muted">To hide it but keep its history, archive it instead.</p>}
        </>
      ),
      confirmLabel: 'Delete profile',
      action: () => api.deleteAccount(id),
    });
    if (!done) return;
    notify.success(`Profile "${name}" deleted`);
    navigate('/accounts', { replace: true, state: SAVED }); // unsaved edits went with the profile: don't ask
  }

  return (
    <section className="panel flex flex-wrap items-center justify-between gap-3 p-6" aria-labelledby="archive-title">
      <div>
        <h2 id="archive-title" className="card-title">Archive or delete</h2>
        <p className="text-xs text-muted">Archiving hides the profile and keeps its history. Deleting can't be undone.</p>
      </div>
      <div className="flex gap-2">
        <Button variant="outline" busy={busyId === id} busyLabel="Saving…" onClick={() => void (archived ? unarchive(profile) : archive(profile))}>
          {archived ? 'Unarchive' : 'Archive'}
        </Button>
        <Button variant="danger" onClick={() => void remove()}>Delete</Button>
      </div>
      {confirmDialog}
    </section>
  );
}
