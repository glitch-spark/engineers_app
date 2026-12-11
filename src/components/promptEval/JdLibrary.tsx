import { useEffect, useId, useMemo, useRef, useState } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { Archive, ArchiveRestore, Pencil, Plus } from 'lucide-react';
import * as api from '../../api/endpoints';
import { EVAL_ROLES, type EvalJobDescription, type EvalRole } from '../../api/endpoints';
import { notify } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { useUrlFilters } from '../../lib/useUrlFilters';
import { JD_CLEAR_KEYS, JD_URL_DEFAULTS, jdCanClear, matchesJd, parseJdValues, type JdKey } from '../../lib/promptEvalFilters';
import Button from '../Button';
import FilterBar, { FilterField } from '../filters/FilterBar';
import SearchFilter from '../filters/SearchFilter';
import Select from '../Select';
import SidePanel from '../SidePanel';
import Switch from '../Switch';
import { EmptyState, TableStateRow } from '../states';
import { useConfirmDialog } from '../useConfirmDialog';
import { ROLE_LABEL } from './format';

const TEXT_MAX = 40_000;
const LABEL = 'form-label mb-1 block';

type Draft = { role: EvalRole; title: string; company: string; text: string };
const EMPTY: Draft = { role: 'fullstack', title: '', company: '', text: '' };
type DraftErrors = Partial<Record<'title' | 'company' | 'text', string>>;

/** The shared sample-JD library: filter by role, add or edit postings, archive the ones to stop using. */
export default function JdLibrary() {
  const filterId = useId();
  const formId = useId();
  const [urlValues, patchUrl] = useUrlFilters(JD_URL_DEFAULTS);
  const filters = useMemo(() => parseJdValues(urlValues), [urlValues]);
  const { role, archived: showArchived } = filters;
  // Its own key (the New eval panel's picker shares ['prompt-eval-jds', 'active'] with raw data), tagged with the
  // list it answers: showing or hiding archived postings keeps the rows on screen until the other list arrives.
  const key = ['prompt-eval-jds', 'library', showArchived ? 'all' : 'active'] as const;
  const keyId = key.join('|');
  const { data, error, mutate } = useSWR(
    key,
    async () => ({ ...(await api.listEvalJds({ includeArchived: showArchived })), key: keyId }),
    { keepPreviousData: true },
  );
  const current = data?.key === keyId;
  const switching = !!data && !current;
  /** This list failed to load: an error replaces the rows. */
  const failed = !!error && !current;
  const { mutate: mutateAll } = useSWRConfig();
  const jds = useMemo(() => (data && !failed ? data.jds.filter((j) => matchesJd(j, filters)) : []), [data, failed, filters]);
  const canClear = jdCanClear(filters);
  const clearFilters = () => patchUrl(Object.fromEntries(JD_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<JdKey, string>>);

  const [editing, setEditing] = useState<EvalJobDescription | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [draftErrors, setDraftErrors] = useState<DraftErrors>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();
  const tableRef = useRef<HTMLDivElement>(null);

  function refreshLists() {
    return mutateAll((k) => Array.isArray(k) && k[0] === 'prompt-eval-jds');
  }

  function openNew() {
    setDraft({ ...EMPTY, role: role || 'fullstack' });
    setDraftErrors({});
    setEditing('new');
  }

  function openEdit(jd: EvalJobDescription) {
    setDraft({ role: jd.role, title: jd.title, company: jd.company, text: jd.text });
    setDraftErrors({});
    setEditing(jd);
  }

  const original: Draft | null = editing && editing !== 'new' ? { role: editing.role, title: editing.title, company: editing.company, text: editing.text } : null;
  const dirty = editing === 'new'
    ? !!(draft.title || draft.company || draft.text)
    : !!original && (original.role !== draft.role || original.title !== draft.title || original.company !== draft.company || original.text !== draft.text);

  const { run: save, pending: saving } = useAsyncAction(
    async () => {
      const errors: DraftErrors = {
        title: draft.title.trim() ? undefined : 'Give the posting a title.',
        company: draft.company.trim() ? undefined : 'Name the company.',
        text: draft.text.trim() ? undefined : 'Paste the job description.',
      };
      setDraftErrors(errors);
      const firstBad = (['title', 'company', 'text'] as const).find((f) => errors[f]);
      if (firstBad) {
        document.getElementById(`${formId}-${firstBad}`)?.focus();
        return;
      }
      const body = { ...draft, title: draft.title.trim(), company: draft.company.trim(), text: draft.text.trim() };
      if (editing === 'new') {
        await api.createEvalJd(body);
        notify.success('Job description added');
      } else if (editing) {
        await api.updateEvalJd(editing._id, body);
        notify.success('Job description updated');
      }
      setEditing(null);
      await refreshLists();
    },
    { error: "Couldn't save the job description" },
  );

  // The footer's Cancel asks before throwing typed work away, as the X, Escape and the backdrop do.
  async function cancelEdit() {
    if (
      dirty &&
      !(await confirm({ title: 'Discard unsaved changes?', body: "Your changes in this panel haven't been saved.", confirmLabel: 'Discard' }))
    ) {
      return;
    }
    setEditing(null);
  }

  /** After an archive or restore: the control that takes the focus once the list has caught up. */
  const focusAfter = useRef<{ id: string; next?: string } | null>(null);
  useEffect(() => {
    const pending = focusAfter.current;
    if (!pending) return;
    const root = tableRef.current;
    // The same row (shown with archived ones: its button swapped), else the next row, else the list itself.
    const target =
      root?.querySelector<HTMLElement>(`[data-jd-id="${pending.id}"] [data-row-toggle]`) ??
      (pending.next ? root?.querySelector<HTMLElement>(`[data-jd-id="${pending.next}"] [data-row-toggle]`) : null);
    focusAfter.current = null;
    (target ?? root)?.focus();
  }, [jds]);

  async function archive(jd: EvalJobDescription) {
    const ok = await confirm({
      title: 'Archive this job description?',
      body: (
        <>
          <strong>{jd.title}</strong> will no longer be offered for new runs. Past runs keep their results. You can restore it later.
        </>
      ),
      confirmLabel: 'Archive',
      tone: 'default',
      action: () => api.archiveEvalJd(jd._id),
    });
    if (!ok) return;
    const ids = jds.map((j) => j._id);
    const at = ids.indexOf(jd._id);
    focusAfter.current = { id: jd._id, next: ids[at + 1] ?? ids[at - 1] };
    notify.success('Archived; it will no longer be offered for new runs');
    await refreshLists();
  }

  const { run: unarchive } = useAsyncAction(
    async (jd: EvalJobDescription) => {
      setBusyId(jd._id);
      try {
        await api.unarchiveEvalJd(jd._id);
        focusAfter.current = { id: jd._id };
        await refreshLists();
      } finally {
        setBusyId(null);
      }
    },
    { success: 'Restored; it is offered for new runs again', error: "Couldn't restore the job description" },
  );

  const fieldError = (field: keyof DraftErrors) =>
    draftErrors[field] && (
      <p id={`${formId}-${field}-error`} className="mt-1 text-xs text-red-700 dark:text-red-400">
        {draftErrors[field]}
      </p>
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted">Sample postings every prompt eval can score against.</p>
        <Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={openNew}>
          New job description
        </Button>
      </div>
      <FilterBar canClear={canClear} onClear={clearFilters}>
        <FilterField label="Role" htmlFor={`${filterId}-role`} width="w-48">
          <Select
            id={`${filterId}-role`}
            className="w-full text-sm"
            value={role}
            onChange={(v) => patchUrl({ role: v })}
            options={[{ value: '', label: 'All roles' }, ...EVAL_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))]}
          />
        </FilterField>
        <SearchFilter value={filters.q} onChange={(q) => patchUrl({ q })} placeholder="Search job descriptions…" />
        {/* Bottom-aligned like the fields beside it (the bar aligns its items to the end). */}
        <div className="pb-2">
          <Switch checked={showArchived} onChange={(on) => patchUrl({ archived: on ? '1' : '' })} label="Show archived" />
        </div>
      </FilterBar>

      <div
        ref={tableRef}
        role="region"
        aria-label="Job descriptions"
        tabIndex={-1}
        aria-busy={switching || undefined}
        className="table-wrap refresh-region focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400"
      >
        <table className="min-w-full text-sm">
          <thead className="table-head whitespace-nowrap">
            <tr>
              <th scope="col" className="px-3 py-2 text-left font-medium">Role</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Title</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Company</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">Length</th>
              <th scope="col" className="px-3 py-2 text-left font-medium">Source</th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {jds.length > 0 ? (
              jds.map((jd) => (
                <tr key={jd._id} data-jd-id={jd._id} className="table-row align-middle">
                  <td className="px-3 py-2">
                    <span className="badge-neutral">{ROLE_LABEL[jd.role]}</span>
                  </td>
                  <td className="px-3 py-2 text-strong [overflow-wrap:anywhere]">{jd.title}</td>
                  <td className="px-3 py-2 text-body [overflow-wrap:anywhere]">{jd.company}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-muted">{jd.text.length.toLocaleString()} chars</td>
                  <td className="px-3 py-2">
                    <span className="flex gap-1">
                      {jd.seedKey ? <span className="badge-neutral">seed</span> : <span className="badge-info">added</span>}
                      {jd.archived && <span className="badge-warning">archived</span>}
                    </span>
                  </td>
                  <td className="px-3 py-2 text-right">
                    <div className="inline-flex justify-end gap-1">
                      <button type="button" className="btn-icon" onClick={() => openEdit(jd)} aria-label={`Edit ${jd.title}`} title="Edit">
                        <Pencil className="h-4 w-4" aria-hidden />
                      </button>
                      {jd.archived ? (
                        <Button
                          variant="icon"
                          data-row-toggle=""
                          icon={<ArchiveRestore className="h-4 w-4" aria-hidden />}
                          busy={busyId === jd._id}
                          onClick={() => void unarchive(jd)}
                          aria-label={`Restore ${jd.title}`}
                          title="Restore"
                        />
                      ) : (
                        <button
                          type="button"
                          className="btn-icon"
                          data-row-toggle=""
                          onClick={() => void archive(jd)}
                          aria-label={`Archive ${jd.title}`}
                          title="Archive"
                        >
                          <Archive className="h-4 w-4" aria-hidden />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <TableStateRow
                colSpan={6}
                loading={(!data && !error) || (switching && !failed)}
                error={failed ? error : undefined}
                onRetry={() => void mutate()}
                errorTitle="Couldn't load the job descriptions"
                empty={
                  canClear ? (
                    <EmptyState
                      compact
                      title="No job descriptions match these filters"
                      description="Try another role or search, or show the archived ones."
                      action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
                    />
                  ) : (
                    <EmptyState
                      compact
                      title="No job descriptions yet"
                      description="Add real postings to score prompts against."
                      action={<Button size="sm" icon={<Plus className="h-4 w-4" aria-hidden />} onClick={openNew}>New job description</Button>}
                    />
                  )
                }
              />
            )}
          </tbody>
        </table>
      </div>

      <SidePanel
        open={editing != null}
        onClose={() => setEditing(null)}
        title={editing === 'new' ? 'New job description' : 'Edit job description'}
        subtitle="Paste a real posting. Keep the location line in; the judge is told to ignore it."
        dirty={dirty}
        busy={saving}
        footer={
          <>
            <Button variant="outline" onClick={() => void cancelEdit()} disabled={saving}>
              Cancel
            </Button>
            <Button type="submit" form={formId} busy={saving} busyLabel={editing === 'new' ? 'Adding…' : 'Saving…'}>
              {editing === 'new' ? 'Add job description' : 'Save changes'}
            </Button>
          </>
        }
      >
        {/* A real form: Enter in Title or Company saves; the messages below name what is missing. */}
        <form
          id={formId}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
          className="space-y-4"
        >
          <Select
            label="Role"
            labelClassName={LABEL}
            value={draft.role}
            onChange={(v) => setDraft((d) => ({ ...d, role: v as EvalRole }))}
            options={EVAL_ROLES.map((r) => ({ value: r, label: ROLE_LABEL[r] }))}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor={`${formId}-title`} className={LABEL}>
                Title <span className="text-red-700 dark:text-red-400" aria-hidden>*</span>
              </label>
              <input
                id={`${formId}-title`}
                className="input w-full text-sm"
                value={draft.title}
                maxLength={200}
                required
                autoComplete="off"
                aria-invalid={!!draftErrors.title}
                aria-describedby={draftErrors.title ? `${formId}-title-error` : undefined}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, title: e.target.value }));
                  setDraftErrors((er) => ({ ...er, title: undefined }));
                }}
              />
              {fieldError('title')}
            </div>
            <div>
              <label htmlFor={`${formId}-company`} className={LABEL}>
                Company <span className="text-red-700 dark:text-red-400" aria-hidden>*</span>
              </label>
              <input
                id={`${formId}-company`}
                className="input w-full text-sm"
                value={draft.company}
                maxLength={200}
                required
                autoComplete="off"
                aria-invalid={!!draftErrors.company}
                aria-describedby={draftErrors.company ? `${formId}-company-error` : undefined}
                onChange={(e) => {
                  setDraft((d) => ({ ...d, company: e.target.value }));
                  setDraftErrors((er) => ({ ...er, company: undefined }));
                }}
              />
              {fieldError('company')}
            </div>
          </div>
          <div>
            <div className="mb-1 flex items-center justify-between">
              <label htmlFor={`${formId}-text`} className="form-label">
                Job description <span className="text-red-700 dark:text-red-400" aria-hidden>*</span>
              </label>
              <span id={`${formId}-count`} className="text-xs tabular-nums text-muted">
                {draft.text.length.toLocaleString()}/{TEXT_MAX.toLocaleString()}
                <span className="sr-only"> characters</span>
              </span>
            </div>
            <textarea
              id={`${formId}-text`}
              className="input min-h-[16rem] w-full text-sm [field-sizing:content] max-h-[70dvh]"
              rows={18}
              value={draft.text}
              maxLength={TEXT_MAX}
              required
              aria-invalid={!!draftErrors.text}
              aria-describedby={`${draftErrors.text ? `${formId}-text-error ` : ''}${formId}-count`}
              onChange={(e) => {
                setDraft((d) => ({ ...d, text: e.target.value }));
                setDraftErrors((er) => ({ ...er, text: undefined }));
              }}
              placeholder="Title, company, about the team, what you'll do, requirements, nice to have…"
            />
            {fieldError('text')}
          </div>
        </form>
      </SidePanel>
      {confirmDialog}
    </div>
  );
}
