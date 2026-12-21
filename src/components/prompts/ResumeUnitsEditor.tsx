import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { AlertTriangle, Plus, Star, Trash2, X } from 'lucide-react';
import type { PromptRole, ResumePrompt } from '../../api/endpoints';
import Button from '../Button';
import ConfirmDialog from '../ConfirmDialog';
import ResumePromptField from '../ResumePromptField';
import Tabs from '../Tabs';
import TemplatePane from './TemplatePane';
import { MAX_PROMPTS, MAX_PROMPT_NAME, NO_ROLE_LABEL, PROMPT_ROLES, PROMPT_ROLE_LABEL, newPromptId, unitRoles } from './promptRoles';

/** A unit's tab: its name, plus the default star, an unsaved dot and an error mark, each with words for screen readers. */
function UnitTabLabel({ unit, isDefault, dirty, error }: { unit: ResumePrompt; isDefault: boolean; dirty: boolean; error: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {error && (
        <>
          <AlertTriangle className="h-3.5 w-3.5 text-red-700 dark:text-red-400" aria-hidden />
          <span className="sr-only">Has errors: </span>
        </>
      )}
      <span className="max-w-[14rem] truncate">{unit.name.trim() || 'Untitled'}</span>
      {isDefault && (
        <>
          <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" aria-hidden />
          <span className="sr-only">(default)</span>
        </>
      )}
      {dirty && (
        <>
          <span className="text-sky-600 dark:text-sky-400" aria-hidden title="Unsaved changes">•</span>
          <span className="sr-only">(unsaved changes)</span>
        </>
      )}
    </span>
  );
}

/**
 * A profile's tailoring units: a tab per unit (★ default, • unsaved); the selected unit's name, role marks, default
 * and delete controls; then its tailor draft (HTML template) and its tailoring prompt side by side. Saving is the
 * page's (one Save for every prompt).
 */
export default function ResumeUnitsEditor({
  prompts,
  defaultId,
  onChange,
  dirtyIds,
  errors,
  initialUnitId,
}: {
  prompts: ResumePrompt[];
  defaultId: string;
  onChange: (prompts: ResumePrompt[], defaultId: string) => void;
  /** Units with unsaved changes (their tab shows •). */
  dirtyIds: Set<string>;
  /** What's wrong with each unit's name (id → message). */
  errors: Record<string, string>;
  /** The unit to open (from a link); one that isn't there leaves the first one open. */
  initialUnitId?: string;
}) {
  const [selectedId, setSelectedId] = useState(prompts[0]?.id ?? '');
  const [lastIndex, setLastIndex] = useState(0);
  const nameRef = useRef<HTMLInputElement>(null);
  const [focusName, setFocusName] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const ids = useId();

  // A saved unit gets its real id from the server: keep the same tab selected by position.
  const current = prompts.find((p) => p.id === selectedId) ?? prompts[Math.min(lastIndex, prompts.length - 1)];

  useEffect(() => {
    if (focusName) {
      nameRef.current?.select();
      setFocusName(false);
    }
  }, [focusName, current?.id]);

  // Also when it changes: the editor stays mounted while a link on another tab points at a unit.
  useLayoutEffect(() => {
    const i = prompts.findIndex((p) => p.id === initialUnitId);
    if (i < 0) return;
    setSelectedId(prompts[i].id);
    setLastIndex(i);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUnitId]);

  if (!current) return null;
  const isDefault = current.id === defaultId;
  const error = errors[current.id];
  const roles = unitRoles(current);

  const select = (id: string) => {
    setSelectedId(id);
    setLastIndex(Math.max(0, prompts.findIndex((p) => p.id === id)));
  };
  const update = (patch: Partial<ResumePrompt>) =>
    onChange(prompts.map((p) => (p.id === current.id ? { ...p, ...patch } : p)), defaultId);
  const add = () => {
    const p: ResumePrompt = { id: newPromptId(), name: 'New unit', roles: [], body: '', templateHtml: '', templateName: '' };
    onChange([...prompts, p], defaultId);
    setSelectedId(p.id);
    setLastIndex(prompts.length);
    setFocusName(true);
  };
  const remove = () => {
    setConfirmDelete(false);
    if (isDefault) return;
    const i = prompts.findIndex((p) => p.id === current.id);
    const rest = prompts.filter((p) => p.id !== current.id);
    onChange(rest, defaultId);
    const next = rest[Math.min(i, rest.length - 1)];
    if (next) select(next.id);
  };
  const setRoles = (next: PromptRole[]) => update({ roles: next, role: null });

  return (
    <div className="space-y-3">
      {/* The button sits outside the tab list (a tab list holds only tabs). */}
      {prompts.length < MAX_PROMPTS && (
        <div className="flex justify-end">
          <Button variant="outline" size="sm" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={add}>
            New unit
          </Button>
        </div>
      )}
      <Tabs
        tabs={prompts.map((p) => ({
          key: p.id,
          label: <UnitTabLabel unit={p} isDefault={p.id === defaultId} dirty={dirtyIds.has(p.id)} error={!!errors[p.id]} />,
        }))}
        value={current.id}
        onChange={select}
        ariaLabel="Resume units"
        navGap="mb-4"
      >
        <div className="space-y-4">
          {/* The selected unit: its name, roles and default / delete, then its template and prompt cards */}
          <div className="flex flex-wrap items-end gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-700">
            <div className="min-w-[14rem] flex-1 sm:max-w-xs">
              <label htmlFor={`${ids}-name`} className="form-label">
                Name
              </label>
              <input
                id={`${ids}-name`}
                ref={nameRef}
                className="input"
                value={current.name}
                maxLength={MAX_PROMPT_NAME + 20}
                autoComplete="off"
                onChange={(e) => update({ name: e.target.value })}
                aria-invalid={!!error}
                aria-describedby={error ? `${ids}-name-error` : undefined}
              />
            </div>
            <div className="min-w-[16rem] flex-1">
              <span id={`${ids}-roles`} className="form-label">
                Roles
              </span>
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-labelledby={`${ids}-roles`}>
                {roles.length === 0 && <span className="text-sm text-muted">{NO_ROLE_LABEL}</span>}
                {roles.map((r) => (
                  <span
                    key={r}
                    className="inline-flex items-center gap-0.5 badge-role gap-0.5 pl-2 pr-0.5 font-semibold"
                  >
                    {PROMPT_ROLE_LABEL[r]}
                    {/* A 24 px target around the 12 px icon (WCAG 2.5.8), without making the chip taller. */}
                    <button
                      type="button"
                      className="-my-1 inline-flex min-h-[24px] min-w-[24px] items-center justify-center rounded hover:bg-violet-200 dark:hover:bg-violet-900"
                      onClick={() => setRoles(roles.filter((x) => x !== r))}
                      aria-label={`Remove role ${PROMPT_ROLE_LABEL[r]}`}
                    >
                      <X className="h-3 w-3" aria-hidden />
                    </button>
                  </span>
                ))}
                {roles.length < PROMPT_ROLES.length && (
                  <select
                    className="input w-auto shrink-0 py-1 text-xs"
                    value=""
                    aria-label="Add role"
                    onChange={(e) => e.target.value && setRoles([...roles, e.target.value as PromptRole])}
                  >
                    <option value="">+ role</option>
                    {PROMPT_ROLES.filter((r) => !roles.includes(r)).map((r) => (
                      <option key={r} value={r}>
                        {PROMPT_ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            </div>
            {!isDefault && (
              <Button variant="outline" size="sm" icon={<Star className="h-3.5 w-3.5" aria-hidden />} onClick={() => onChange(prompts, current.id)}>
                Set as default
              </Button>
            )}
            <Button variant="outline" size="sm" icon={<Trash2 className="h-3.5 w-3.5" aria-hidden />} onClick={() => setConfirmDelete(true)}>
              Delete
            </Button>
          </div>
          {error && (
            <p id={`${ids}-name-error`} className="text-xs text-red-700 dark:text-red-400">
              {error}
            </p>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <section aria-label="Tailor draft (HTML template)" className="card-compact flex min-w-0 flex-col">
              <TemplatePane
                html={current.templateHtml ?? ''}
                name={current.templateName ?? ''}
                onChange={(templateHtml, templateName) => update({ templateHtml, templateName })}
              />
            </section>
            <section aria-label="Prompt" className="card-compact flex min-w-0 flex-col">
              <ResumePromptField
                inCard
                value={current.body}
                onChange={(body) => update({ body })}
                label="Tailoring prompt"
                hint={
                  isDefault
                    ? 'Empty = inherit global.'
                    : 'Empty = use this profile’s default prompt (or global if that’s empty too).'
                }
                defaultSource="global"
              />
            </section>
          </div>
        </div>
      </Tabs>

      <ConfirmDialog
        open={confirmDelete}
        title={`Delete the "${current.name.trim() || 'Untitled'}" unit?`}
        body={<p>Its tailor draft and prompt are removed when you save. Until then you can still leave without saving.</p>}
        confirmLabel="Delete unit"
        tone="danger"
        // The default unit can't go: the dialog says why instead of a tooltip on a dead button.
        disabledReason={isDefault ? 'This is the default unit. Make another unit the default first.' : undefined}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
