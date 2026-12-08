import { useEffect, useMemo, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import SidePanel from '../SidePanel';
import { getJobsSettings, listAccounts, listJobAppliesResumeModels, putJobsSettings } from '../../api/endpoints';
import { toProfile } from '../jobApplies/ProfilePicker';

const kind = (uploaded: number, template: boolean) =>
  !uploaded ? 'Template only (always tailor)' : `${uploaded} uploaded${template ? ' + template' : ''}`;

export default function SettingsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { mutate } = useSWRConfig();
  const { data: settings } = useSWR(open ? ['jobs-settings'] : null, getJobsSettings);
  const { data: accounts } = useSWR(open ? ['jobs-profiles'] : null, () => listAccounts({ limit: 200 }));
  const { data: models } = useSWR(open ? ['jobs-resume-models'] : null, () => listJobAppliesResumeModels());
  const profiles = useMemo(() => (accounts?.accounts ?? []).map(toProfile), [accounts]);

  const [ids, setIds] = useState<Set<string>>(new Set());
  const [model, setModel] = useState('');
  const [minMatch, setMinMatch] = useState('80');
  const [search, setSearch] = useState('');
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
  const toggle = (id: string) => setIds((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });

  async function done() {
    const m = Number(minMatch);
    if (!Number.isInteger(m) || m < 50 || m > 95) return setError('Minimum match must be between 50 and 95');
    setError('');
    setSaving(true);
    try {
      const def = settings?.defaults.resumeModel;
      await putJobsSettings({ accountIds: picked, resumeModel: model && model !== def ? model : null, minMatch: m });
      await mutate((k) => Array.isArray(k) && ['jobs-settings', 'jobs-rows', 'jobs-table'].includes(k[0]));
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save settings');
    } finally {
      setSaving(false);
    }
  }

  return (
    <SidePanel
      open={open}
      title="My settings"
      onClose={onClose}
      footer={<button type="button" className="btn-primary" disabled={saving || !settings || !accounts} onClick={done}>Done</button>}
    >
      <div className="space-y-5">
        <section>
          <div className="mb-2 flex items-center gap-2">
            <input className="input" placeholder="Search profiles" aria-label="Search profiles" value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="button" className="btn-outline btn-sm" onClick={() => setIds(new Set(profiles.map((p) => p._id)))}>All</button>
            <button type="button" className="btn-outline btn-sm" onClick={() => setIds(new Set())}>None</button>
          </div>
          <p className="mb-1 text-xs text-muted">{picked.length} of {profiles.length} selected</p>
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {shown.map((p) => (
              <li key={p._id}>
                <label className="flex cursor-pointer items-center gap-2 py-1.5 text-sm">
                  <input type="checkbox" checked={ids.has(p._id)} onChange={() => toggle(p._id)} />
                  <span className="min-w-0 flex-1 truncate">{p.name}</span>
                  <span className="text-xs text-muted">{p.region ?? p.country ?? ''}</span>
                  <span className="text-xs text-muted">{kind(p.resumes.length, p.hasTemplate)}</span>
                </label>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-1">
          <label htmlFor="jobs-resume-model" className="text-sm font-medium">Resume model</label>
          <select id="jobs-resume-model" className="input" value={model} onChange={(e) => setModel(e.target.value)}>
            {(models?.models ?? []).map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}{m.id === settings?.defaults.resumeModel ? ' (default)' : ''}
                {m.estCostUsd != null ? ` · ~$${m.estCostUsd.toFixed(2)} per resume` : ''}
              </option>
            ))}
          </select>
        </section>

        <section className="space-y-1">
          <label htmlFor="jobs-min-match" className="text-sm font-medium">Minimum match</label>
          <input id="jobs-min-match" type="number" min={50} max={95} className="input w-24" value={minMatch} onChange={(e) => setMinMatch(e.target.value)} />
          <p className="text-xs text-muted">At or above this, a fixed (uploaded) resume is used instead of tailoring.</p>
        </section>

        <p className="text-sm text-muted">Cover letters and application questions: per job, from the job's panel.</p>
        {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
      </div>
    </SidePanel>
  );
}
