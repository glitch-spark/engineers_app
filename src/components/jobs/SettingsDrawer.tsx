import { useEffect, useId, useMemo, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import Button from '../Button';
import SidePanel from '../SidePanel';
import { SkeletonText } from '../LoadingSpinner';
import { ErrorState } from '../states';
import { getJobsSettings, listAccounts, listJobAppliesResumeModels, putJobsSettings } from '../../api/endpoints';
import { messageOf } from '../../lib/notify';
import { toProfile } from '../jobApplies/ProfilePicker';

const kind = (uploaded: number, template: boolean) =>
  !uploaded ? 'Template only (always tailor)' : `${uploaded} uploaded${template ? ' + template' : ''}`;
const RANGE_ERROR = 'Minimum match must be between 50 and 95';

export default function SettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { mutate } = useSWRConfig();
  const id = useId();
  const settingsReq = useSWR(open ? ['jobs-settings'] : null, getJobsSettings);
  const accountsReq = useSWR(open ? ['jobs-profiles'] : null, () => listAccounts({ limit: 200 }));
  const modelsReq = useSWR(open ? ['jobs-resume-models'] : null, () => listJobAppliesResumeModels());
  const settings = settingsReq.data;
  const accounts = accountsReq.data;
  const models = modelsReq.data;
  const profiles = useMemo(() => (accounts?.accounts ?? []).map(toProfile), [accounts]);
  const loadError = settingsReq.error ?? accountsReq.error ?? modelsReq.error;
  const loaded = !!settings && !!accounts && !!models;

  const [ids, setIds] = useState<Set<string>>(new Set());
  const [model, setModel] = useState('');
  const [minMatch, setMinMatch] = useState('80');
  const [search, setSearch] = useState('');
  const [rangeError, setRangeError] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!settings) return;
    setIds(new Set(settings.accountIds));
    setModel(settings.resumeModel ?? settings.defaults.resumeModel);
    setMinMatch(String(settings.minMatch));
  }, [settings]);

  const q = search.trim().toLowerCase();
  const shown = profiles.filter((p) => !q || `${p.name} ${p.region ?? ''} ${p.country ?? ''}`.toLowerCase().includes(q));
  // Only listed (active) profiles count and save: one archived since it was picked can't be unticked here.
  const picked = profiles.filter((p) => ids.has(p._id)).map((p) => p._id);
  const toggle = (pid: string) => setIds((s) => { const n = new Set(s); if (!n.delete(pid)) n.add(pid); return n; });
  const retry = () => { void settingsReq.mutate(); void accountsReq.mutate(); void modelsReq.mutate(); };

  async function done() {
    if (saving) return;
    const m = Number(minMatch);
    const bad = !Number.isInteger(m) || m < 50 || m > 95;
    setRangeError(bad);
    if (bad) return;
    setError('');
    setSaving(true);
    try {
      const def = settings?.defaults.resumeModel;
      await putJobsSettings({ accountIds: picked, resumeModel: model && model !== def ? model : null, minMatch: m });
      // Close once it is saved; the tables and counts refresh behind the drawer.
      void mutate((k) => Array.isArray(k) && ['jobs-settings', 'jobs-rows', 'jobs-table'].includes(k[0]));
      onClose();
    } catch (e) {
      setError(messageOf(e, 'Could not save settings'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <SidePanel
      open={open}
      title="My settings"
      onClose={onClose}
      busy={saving}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button busy={saving} busyLabel="Saving…" disabled={!loaded} onClick={() => void done()}>Done</Button>
        </>
      }
    >
      {loadError && !loaded ? (
        <ErrorState title="Couldn't load your settings" error={loadError} onRetry={retry}
          retrying={settingsReq.isValidating || accountsReq.isValidating || modelsReq.isValidating} />
      ) : !loaded ? (
        <div className="space-y-5">
          <span role="status" className="sr-only">Loading your settings…</span>
          <SkeletonText lines={6} />
          <SkeletonText lines={2} className="max-w-xs" />
        </div>
      ) : (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void done(); }}>
          <section>
            <div className="mb-2 flex items-center gap-2">
              <input type="search" className="input" placeholder="Search profiles" aria-label="Search profiles" autoComplete="off" value={search} onChange={(e) => setSearch(e.target.value)} />
              <Button variant="outline" size="sm" onClick={() => setIds(new Set(profiles.map((p) => p._id)))}>All</Button>
              <Button variant="outline" size="sm" onClick={() => setIds(new Set())}>None</Button>
            </div>
            <p className="mb-1 text-xs text-muted">{picked.length} of {profiles.length} selected</p>
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {shown.map((p) => (
                <li key={p._id}>
                  <label className="flex cursor-pointer items-center gap-2 py-1.5 text-sm">
                    <input type="checkbox" checked={ids.has(p._id)} onChange={() => toggle(p._id)} />
                    <span className="min-w-0 flex-1 truncate" title={p.name}>{p.name}</span>
                    <span className="text-xs text-muted">{p.region ?? p.country ?? ''}</span>
                    <span className="text-xs text-muted">{kind(p.resumes.length, p.hasTemplate)}</span>
                  </label>
                </li>
              ))}
            </ul>
          </section>

          <section className="space-y-1.5">
            <label htmlFor="jobs-resume-model" className="form-label block">Resume model</label>
            <div className="select-wrapper">
              <select id="jobs-resume-model" className="select pr-8" value={model} onChange={(e) => setModel(e.target.value)}>
                {(models?.models ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label}{m.id === settings?.defaults.resumeModel ? ' (default)' : ''}
                    {m.estCostUsd != null ? ` · ~$${m.estCostUsd.toFixed(2)} per resume` : ''}
                  </option>
                ))}
              </select>
            </div>
          </section>

          <section className="space-y-1.5">
            <label htmlFor="jobs-min-match" className="form-label block">Minimum match</label>
            <input id="jobs-min-match" type="number" inputMode="numeric" min={50} max={95} className="input w-24" value={minMatch}
              aria-invalid={rangeError} aria-describedby={`${id}-min-hint${rangeError ? ` ${id}-min-error` : ''}`}
              onChange={(e) => setMinMatch(e.target.value)} />
            {rangeError && <p id={`${id}-min-error`} className="text-sm text-red-700 dark:text-red-400">{RANGE_ERROR}</p>}
            <p id={`${id}-min-hint`} className="hint">At or above this, a fixed (uploaded) resume is used instead of tailoring.</p>
          </section>

          <p className="text-sm text-muted">Cover letters and application questions: per job, from the job's panel.</p>
          {error && <p role="alert" className="break-words text-sm text-red-700 dark:text-red-400">{error}</p>}
        </form>
      )}
    </SidePanel>
  );
}
