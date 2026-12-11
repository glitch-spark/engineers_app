import { useMemo, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { Experience, Project } from '../../api/endpoints';
import { notify } from '../../lib/notify';
import {
  MAX_COMPANIES, MAX_PROJECTS_PER_COMPANY, emptyExperience, emptyProject, experienceLimitError, experienceMissingKeyError, moveItem, recordsDirty,
} from '../../lib/profileRecords';
import { EmptyState } from '../states';
import { ROW_FOCUS, RowActions, SaveBar, TagsField, TextField, useFocusAfterRemove, useFollowSaved, useUnsavedGuard } from './recordFields';

/** The profile's work history for interview prep: companies, each with projects. Saved as one list. */
export default function ExperienceEditor({ accountId, saved, onSaved }: {
  accountId: string; saved: Experience[]; onSaved: (list: Experience[]) => void;
}) {
  const [draft, setDraft] = useState<Experience[]>(saved);
  const [saving, setSaving] = useState(false);
  const sectionRef = useRef<HTMLElement>(null);
  const focusAfterRemove = useFocusAfterRemove(sectionRef);
  const dirty = useMemo(() => recordsDirty(saved, draft), [saved, draft]);
  const limitError = experienceLimitError(draft) ?? experienceMissingKeyError(draft);
  useUnsavedGuard(dirty);
  useFollowSaved(saved, dirty, setDraft);

  const patch = (i: number, change: Partial<Experience>) =>
    setDraft((d) => d.map((e, j) => (j === i ? { ...e, ...change } : e)));
  const patchProject = (i: number, k: number, change: Partial<Project>) =>
    patch(i, { projects: draft[i].projects.map((p, j) => (j === k ? { ...p, ...change } : p)) });

  async function save() {
    if (limitError || saving) return;
    setSaving(true);
    try {
      const res = await api.saveExperience(accountId, draft);
      setDraft(res.experiences);
      onSaved(res.experiences);
      notify.success('Experience saved');
    } catch (err) {
      notify.error(err, "Couldn't save the experience");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section ref={sectionRef} className="panel space-y-4 p-6" aria-labelledby="experience-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="experience-title" className="card-title">Experience</h2>
          <p className="text-xs text-muted">Companies and projects used to prepare interview answers (up to {MAX_COMPANIES} companies).</p>
        </div>
        <SaveBar dirty={dirty} saving={saving} onSave={() => void save()} error={limitError} />
      </div>

      {draft.length === 0 && (
        <EmptyState compact title="No companies yet" description="Add the companies and projects you talk about in interviews." />
      )}

      {draft.map((exp, i) => (
        <div
          key={exp.id}
          className={`card space-y-3 p-4 ${ROW_FOCUS}`}
          role="group"
          aria-label={`Company ${i + 1}`}
          tabIndex={-1}
          data-row-of="companies"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="min-w-0 break-words text-sm font-medium">{exp.companyName || `Company ${i + 1}`}</h3>
            <RowActions label={`company ${i + 1}`} index={i} count={draft.length} onMove={(to) => setDraft((d) => moveItem(d, i, to))}
              onRemove={() => {
                setDraft((d) => d.filter((_, j) => j !== i));
                focusAfterRemove('companies', i);
              }} />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <TextField label="Company" value={exp.companyName} onChange={(v) => patch(i, { companyName: v })} />
            <TextField label="Role title" value={exp.roleTitle} onChange={(v) => patch(i, { roleTitle: v })} />
            <TextField label="Period" value={exp.period} onChange={(v) => patch(i, { period: v })} placeholder="e.g. 2021 - 2024" />
          </div>
          <TextField label="Summary" multiline value={exp.summary} onChange={(v) => patch(i, { summary: v })} />

          <div className="space-y-3 border-l-2 border-zinc-200 pl-4 dark:border-zinc-800">
            {exp.projects.map((p, k) => (
              <div
                key={p.id}
                className={`space-y-3 rounded-md border border-zinc-200 p-3 dark:border-zinc-800 ${ROW_FOCUS}`}
                role="group"
                aria-label={`Project ${k + 1} of company ${i + 1}`}
                tabIndex={-1}
                data-row-of={`projects-${exp.id}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <h4 className="min-w-0 break-words text-xs font-medium text-muted">{p.name || `Project ${k + 1}`}</h4>
                  <RowActions label={`project ${k + 1}`} index={k} count={exp.projects.length}
                    onMove={(to) => patch(i, { projects: moveItem(exp.projects, k, to) })}
                    onRemove={() => {
                      patch(i, { projects: exp.projects.filter((_, j) => j !== k) });
                      focusAfterRemove(`projects-${exp.id}`, k);
                    }} />
                </div>
                <TextField label="Project name" value={p.name} onChange={(v) => patchProject(i, k, { name: v })} />
                <TextField label="Features" multiline value={p.features} onChange={(v) => patchProject(i, k, { features: v })} />
                <TagsField label="Tech stack (comma separated)" value={p.techStack} onChange={(v) => patchProject(i, k, { techStack: v })} placeholder="React, Node, PostgreSQL" />
                <TextField label="Challenges" multiline value={p.challenges} onChange={(v) => patchProject(i, k, { challenges: v })} />
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <TextField label="My role" multiline rows={2} value={p.myRole} onChange={(v) => patchProject(i, k, { myRole: v })} />
                  <TextField label="Impact" multiline rows={2} value={p.impact} onChange={(v) => patchProject(i, k, { impact: v })} />
                  <TextField label="Scale" multiline rows={2} value={p.scale} onChange={(v) => patchProject(i, k, { scale: v })} />
                </div>
              </div>
            ))}
            <button type="button" className="btn-outline btn-sm" disabled={exp.projects.length >= MAX_PROJECTS_PER_COMPANY}
              data-add-for={`projects-${exp.id}`}
              onClick={() => patch(i, { projects: [...exp.projects, emptyProject()] })}>
              <Plus className="h-3.5 w-3.5" aria-hidden /> Add project
            </button>
          </div>
        </div>
      ))}

      <button type="button" className="btn-outline btn-sm" disabled={draft.length >= MAX_COMPANIES}
        data-add-for="companies"
        onClick={() => setDraft((d) => [...d, emptyExperience()])}>
        <Plus className="h-3.5 w-3.5" aria-hidden /> Add company
      </button>
    </section>
  );
}
