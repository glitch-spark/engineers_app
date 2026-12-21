import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, Plus } from 'lucide-react';
import * as api from '../../api/endpoints';
import { promptsDirty, promptsOf, tailoringSetUp, type ProfileDoc, type PromptsState } from '../../lib/profileSetup';
import ResumePromptField from '../ResumePromptField';
import PromptEvalBlock from '../promptEval/PromptEvalBlock';
import ResumeUnitsEditor from '../prompts/ResumeUnitsEditor';
import { promptErrors, unitRoles } from '../prompts/promptRoles';
import { useSaveSection } from './ProfileSave';

/** Everything prompt-related for one profile, edited together and saved by the page's save bar: the tailoring units
 * (Tailoring) and the screening / cover-letter prompts, with `children` (the fixed resumes) between them. `unitId`
 * opens that unit. */
export default function ProfilePrompts({ id, account, unitId, onSaved, children }: {
  id: string; account: ProfileDoc; unitId?: string; onSaved: (doc: ProfileDoc) => void; children: ReactNode;
}) {
  const saved = useMemo(() => promptsOf(account), [account]);
  const [draft, setDraft] = useState<PromptsState>(saved);
  const [moreOpen, setMoreOpen] = useState(readMoreOpen);
  // Tailoring shows as one line until it's set up, or until the user asks to set it up in this visit.
  const [tailoringOpen, setTailoringOpen] = useState(() => tailoringSetUp(saved.prompts));
  const errors = useMemo(() => promptErrors(draft.prompts), [draft.prompts]);
  const dirty = useMemo(() => promptsDirty(saved, draft), [saved, draft]);
  // When the stored prompts change under an untouched draft (a fresh load replacing a cached copy), follow them.
  const lastSaved = useRef(saved);
  useEffect(() => {
    const before = lastSaved.current;
    lastSaved.current = saved;
    if (before !== saved && !promptsDirty(before, draft).changed) setDraft(saved);
  }, [saved, draft]);

  useSaveSection('prompts', {
    label: 'Prompts',
    dirty: dirty.changed,
    error: Object.keys(errors).length ? 'Fix the unit names first.' : null,
    discard: () => setDraft(saved),
    save: async () => {
      const doc = (await api.updateAccount(id, {
        resumePrompts: draft.prompts.map((p) => ({
          id: p.id,
          name: p.name.trim(),
          roles: unitRoles(p),
          body: p.body,
          templateHtml: p.templateHtml ?? '',
          templateName: p.templateName ?? '',
          ...(p.pageFormat ? { pageFormat: p.pageFormat } : {}),
        })),
        defaultPromptId: draft.defaultId,
        screeningPrompt: draft.screeningPrompt,
        coverLetterPrompt: draft.coverLetterPrompt,
      })) as ProfileDoc;
      onSaved(doc);
      // Saved units get their real ids from the server; start again from what was stored, unless more was typed.
      if (doc?.resumePrompts?.length) setDraft((now) => (now === draft ? promptsOf(doc) : now));
    },
  });

  return (
    <>
      {tailoringOpen ? (
        <section className="panel space-y-4 p-6" aria-labelledby="tailoring-title">
          <div>
            <h2 id="tailoring-title" className="card-title">Tailoring</h2>
            <p className="text-xs text-muted">The unit whose roles fit the job: its draft rewritten by its prompt.</p>
          </div>
          <ResumeUnitsEditor
            prompts={draft.prompts}
            defaultId={draft.defaultId}
            onChange={(prompts, defaultId) => setDraft((d) => ({ ...d, prompts, defaultId }))}
            dirtyIds={new Set(dirty.dirtyUnitIds)}
            errors={errors}
            initialUnitId={unitId}
          />
        </section>
      ) : (
        <section className="panel flex flex-wrap items-center gap-3 px-6 py-4" aria-labelledby="tailoring-title">
          <h2 id="tailoring-title" className="card-title">Tailoring</h2>
          <span className="text-sm text-muted">No tailoring set up.</span>
          <button type="button" className="btn btn-sm" onClick={() => setTailoringOpen(true)}>
            <Plus className="h-3.5 w-3.5" aria-hidden /> Set up tailoring
          </button>
        </section>
      )}

      {children}

      <section className="panel">
        <button
          type="button"
          onClick={() => setMoreOpen(writeMoreOpen(!moreOpen))}
          aria-expanded={moreOpen}
          aria-controls="profile-more"
          className="flex w-full items-center gap-3 rounded-[inherit] px-6 py-4 text-left hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
        >
          {moreOpen ? <ChevronDown className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden /> : <ChevronRight className="h-4 w-4 shrink-0 text-zinc-500" aria-hidden />}
          <span className="card-title">More: screening answers, cover letter, prompt eval</span>
          {dirty.moreChanged && <span className="text-xs text-sky-700 dark:text-sky-300">Unsaved</span>}
        </button>
        <div id="profile-more" hidden={!moreOpen} className="space-y-6 border-t border-zinc-200 p-6 dark:border-zinc-800">
          <ResumePromptField
            kind="screening"
            value={draft.screeningPrompt}
            onChange={(screeningPrompt) => setDraft((d) => ({ ...d, screeningPrompt }))}
            label="Screening Q&A answering prompt"
            hint="Overrides your global screening prompt. Empty = inherit global → built-in default."
            defaultSource="global"
          />
          <ResumePromptField
            kind="coverLetter"
            value={draft.coverLetterPrompt}
            onChange={(coverLetterPrompt) => setDraft((d) => ({ ...d, coverLetterPrompt }))}
            label="Cover letter prompt"
            hint="Plain text, used when opted in at submit time. Overrides your global cover-letter prompt. Empty = inherit global."
            defaultSource="global"
          />
          <PromptEvalBlock accountId={id} embedded />
        </div>
      </section>
    </>
  );
}

const MORE_OPEN_KEY = 'profileEdit.moreOpen';

/** The More fold is closed by default and remembered per browser. */
function readMoreOpen(): boolean {
  try {
    return window.localStorage.getItem(MORE_OPEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeMoreOpen(open: boolean): boolean {
  try {
    window.localStorage.setItem(MORE_OPEN_KEY, open ? '1' : '0');
  } catch {
    /* storage unavailable: just don't remember */
  }
  return open;
}
