import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { Story } from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { MAX_STORIES, STORY_COMPETENCIES, emptyStory, moveItem, recordsDirty, storyLimitError, storyMissingKeyError } from '../../lib/profileRecords';
import { RowActions, SaveBar, TextField, useFollowSaved, useUnsavedGuard } from './recordFields';

/** Behavioural interview stories (situation / action / result / lesson), tagged by competency. Saved as one list. */
export default function StoriesEditor({ accountId, saved, onSaved }: {
  accountId: string; saved: Story[]; onSaved: (list: Story[]) => void;
}) {
  const [draft, setDraft] = useState<Story[]>(saved);
  const [saving, setSaving] = useState(false);
  const dirty = useMemo(() => recordsDirty(saved, draft), [saved, draft]);
  const limitError = storyLimitError(draft) ?? storyMissingKeyError(draft);
  useUnsavedGuard(dirty);
  useFollowSaved(saved, dirty, setDraft);

  const patch = (i: number, change: Partial<Story>) =>
    setDraft((d) => d.map((s, j) => (j === i ? { ...s, ...change } : s)));

  async function save() {
    if (limitError) return;
    setSaving(true);
    try {
      const res = await api.saveStories(accountId, draft);
      setDraft(res.stories);
      onSaved(res.stories);
      notify.success('Stories saved');
    } catch (err) {
      notify.error(err, 'Failed to save stories');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="panel space-y-4 p-6" aria-labelledby="stories-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="stories-title" className="card-title">Stories</h2>
          <p className="text-xs text-muted">Behavioural stories to reuse in interviews (up to {MAX_STORIES}).</p>
        </div>
        <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} error={limitError} />
      </div>

      {draft.length === 0 && <p className="text-sm text-muted">No stories added yet.</p>}

      {draft.map((s, i) => (
        <div key={s.id} className="card space-y-3 p-4" role="group" aria-label={`Story ${i + 1}`}>
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">{s.title || `Story ${i + 1}`}</h3>
            <RowActions label={`story ${i + 1}`} index={i} count={draft.length} onMove={(to) => setDraft((d) => moveItem(d, i, to))}
              onRemove={() => setDraft((d) => d.filter((_, j) => j !== i))} />
          </div>
          <TextField label="Title" value={s.title} onChange={(v) => patch(i, { title: v })} />
          <Competencies value={s.competencies} onChange={(v) => patch(i, { competencies: v })} />
          <TextField label="Situation" multiline value={s.situation} onChange={(v) => patch(i, { situation: v })} />
          <TextField label="Action" multiline rows={4} value={s.action} onChange={(v) => patch(i, { action: v })} />
          <TextField label="Result" multiline value={s.result} onChange={(v) => patch(i, { result: v })} />
          <TextField label="Lesson" multiline rows={2} value={s.lesson} onChange={(v) => patch(i, { lesson: v })} />
        </div>
      ))}

      <button type="button" className="btn-outline btn-sm disabled:opacity-50" disabled={draft.length >= MAX_STORIES}
        onClick={() => setDraft((d) => [...d, emptyStory()])}>
        <Plus className="h-3.5 w-3.5" aria-hidden /> Add story
      </button>
    </section>
  );
}

/** Suggested competencies as toggle chips, plus any custom tag typed in. */
function Competencies({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [custom, setCustom] = useState('');
  const has = (t: string) => value.some((v) => v.toLowerCase() === t.toLowerCase());
  const toggle = (t: string) => onChange(has(t) ? value.filter((v) => v.toLowerCase() !== t.toLowerCase()) : [...value, t]);
  const extras = value.filter((v) => !STORY_COMPETENCIES.some((c) => c.toLowerCase() === v.toLowerCase()));
  const chip = (t: string) => (
    <button key={t} type="button" aria-pressed={has(t)} onClick={() => toggle(t)}
      className={`rounded-full border px-2.5 py-0.5 text-xs ${has(t)
        ? 'border-sky-600 bg-sky-50 text-sky-800 dark:border-sky-500 dark:bg-sky-950 dark:text-sky-200'
        : 'border-zinc-300 text-muted hover:bg-zinc-50 dark:border-zinc-700 dark:hover:bg-zinc-900'}`}>
      {t}
    </button>
  );
  function addCustom() {
    const t = custom.trim();
    if (t && !has(t)) onChange([...value, t]);
    setCustom('');
  }
  return (
    <div>
      <span className="form-label">Competencies</span>
      <div className="flex flex-wrap gap-1.5">
        {[...STORY_COMPETENCIES, ...extras].map(chip)}
      </div>
      <div className="mt-2 flex gap-2">
        <input className="input w-full max-w-xs text-sm" value={custom} placeholder="Add your own" aria-label="Add a custom competency"
          onChange={(e) => setCustom(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addCustom(); } }} />
        <button type="button" className="btn-outline btn-sm" onClick={addCustom} disabled={!custom.trim()}>Add</button>
      </div>
    </div>
  );
}
