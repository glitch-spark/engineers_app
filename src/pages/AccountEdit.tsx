import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import { AlertTriangle, ChevronDown, ChevronRight, Plus, Save } from 'lucide-react';
import * as api from '../api/endpoints';
import { ApiError } from '../api/client';
import { notify } from '../lib/notify';
import { useAsyncAction } from '../lib/useAsyncAction';
import ResumePromptField from '../components/ResumePromptField';
import ResumesSection from '../components/ResumesSection';
import PromptEvalBlock from '../components/promptEval/PromptEvalBlock';
import ResumeUnitsEditor from '../components/prompts/ResumeUnitsEditor';
import { promptErrors, unitRoles } from '../components/prompts/promptRoles';
import CountrySelect from '../components/CountrySelect';
import Select from '../components/Select';
import Button from '../components/Button';
import Spinner from '../components/Spinner';
import { ErrorState } from '../components/states';
import { SkeletonCard, SkeletonText } from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import ProfileMetricsPanel from '../components/profiles/ProfileMetricsPanel';
import ExperienceEditor from '../components/profiles/ExperienceEditor';
import StoriesEditor from '../components/profiles/StoriesEditor';
import Tabs from '../components/Tabs';
import { PROFILE_REGION_OPTIONS } from '../lib/countries';
import {
  PROFILE_SWR_OPTIONS, PROMPT_FIELDS, RESUME_FIELDS, leaveOnLoadError, mergeOwned, promptsDirty, promptsOf,
  setupStrip, tailoringSetUp, type ProfileDoc, type PromptsState,
} from '../lib/profileSetup';

const PROFILE_TABS = [
  { key: 'profile', label: 'Profile' },
  { key: 'prompts', label: 'Prompts' },
  { key: 'metrics', label: 'Metrics' },
  { key: 'experience', label: 'Experience' },
  { key: 'stories', label: 'Stories' },
];
const TAB_KEYS = PROFILE_TABS.map((t) => t.key);
const EMPTY_LIST: never[] = [];

type AccShape = ProfileDoc;
type SaveInto = (doc: ProfileDoc, fields: readonly (keyof ProfileDoc)[]) => Promise<unknown>;

/** After a control is disabled mid-save the browser drops its focus to the page; put it back once it works again. */
function refocus(el: HTMLElement | null | undefined) {
  if (el?.isConnected && (!document.activeElement || document.activeElement === document.body)) el.focus();
}

export default function AccountEditPage() {
  const { id } = useParams<{ id?: string }>();
  const isNew = !id || id === 'new';
  return isNew ? <NewProfile /> : <EditProfile id={id} />;
}

/** The New profile page: name, country, region, then create. A real form: Enter in the name creates it. */
function NewProfile() {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [region, setRegion] = useState('');
  const [nameError, setNameError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);

  const create = useAsyncAction(
    async (fields: { name: string; country?: string; region?: string }) => (await api.createAccount(fields)) as AccShape,
    {
      error: "Couldn't create the profile",
      onSuccess: (created) => {
        notify.success(`Profile "${created?.name || name.trim()}" created`);
        if (typeof created?._id === 'string') navigate(`/accounts/${created._id}`, { replace: true });
        else navigate('/accounts');
      },
    },
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      // Explained under the field (not a toast), and focus goes there so it is read out.
      setNameError('Enter a profile name.');
      nameRef.current?.focus();
      return;
    }
    void create.run({ name: trimmed, ...(country ? { country } : {}), ...(region ? { region } : {}) });
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="New profile" backTo="/accounts" />

      <form className="panel p-6 space-y-4" onSubmit={onSubmit} noValidate aria-label="New profile">
        <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,12rem)_minmax(8rem,10rem)] gap-4">
          <div>
            <label className="form-label mb-1 block" htmlFor="profile-name">
              Profile name <span className="text-red-700 dark:text-red-400" aria-hidden>*</span>
            </label>
            <input
              ref={nameRef}
              id="profile-name"
              required
              aria-required
              aria-invalid={nameError ? true : undefined}
              aria-describedby={nameError ? 'profile-name-error profile-name-hint' : 'profile-name-hint'}
              className="input w-full text-sm"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                if (nameError) setNameError('');
              }}
              placeholder="e.g. AI Full-stack, Backend, QA Engineer"
              autoComplete="off"
              enterKeyHint="done"
              autoFocus
            />
            {nameError && <p id="profile-name-error" className="mt-1 text-xs text-red-700 dark:text-red-400">{nameError}</p>}
          </div>
          <div>
            <label className="form-label mb-1 block" htmlFor="profile-country">
              Country <span className="font-normal text-faint">(optional)</span>
            </label>
            <CountrySelect id="profile-country" value={country} onChange={setCountry} />
          </div>
          <div>
            <label className="form-label mb-1 block" htmlFor="profile-region">
              Region <span className="font-normal text-faint">(optional)</span>
            </label>
            <Select
              id="profile-region"
              value={region}
              onChange={setRegion}
              options={PROFILE_REGION_OPTIONS}
              className="text-sm"
            />
          </div>
        </div>
        <p id="profile-name-hint" className="hint">
          A label to distinguish this profile in dropdowns. Country and region appear with the
          profile name on Interviews. After creating, upload your HTML resume template and
          (optionally) customize the prompts.
        </p>

        <div className="flex justify-end">
          <Button type="submit" busy={create.pending} busyLabel="Creating…" icon={<Save className="h-4 w-4" aria-hidden />}>
            Create profile
          </Button>
        </div>
      </form>
    </div>
  );
}

/** An existing profile: its name as the title, what it has set up, then the Profile or Metrics tab. The profile is
 * loaded once here and handed to the sections; a section's save puts the server's copy back (`onSaved`). */
function EditProfile({ id }: { id: string }) {
  const navigate = useNavigate();
  // The open tab lives in the URL (?tab=metrics), so a link or a reload lands on it.
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') ?? '';
  const tab = TAB_KEYS.includes(rawTab) ? rawTab : 'profile';
  const setTab = (key: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (key !== 'profile') next.set('tab', key);
      else next.delete('tab');
      return next;
    }, { replace: true });

  const { data: account, error, isValidating, mutate } = useSWR(
    ['account', id] as const, () => api.getAccount(id) as Promise<ProfileDoc>, PROFILE_SWR_OPTIONS,
  );
  // Only "this profile isn't there for you" (deleted, or someone else's) leaves for the list; a server or network
  // failure stays here with Retry, so nothing typed elsewhere on the page is lost.
  const gone = error instanceof ApiError && (error.status === 404 || error.status === 403);
  useEffect(() => {
    if (!gone || !leaveOnLoadError(error, account)) return;
    notify.error("Couldn't open this profile. It may have been deleted, or it isn't yours.");
    navigate('/accounts', { replace: true });
  }, [gone, error, account, navigate]);
  // Each section's save merges back only the fields it owns (responses differ in shape and can arrive out of order).
  const savedInto: SaveInto = (doc, fields) => mutate((prev) => mergeOwned(prev, doc, fields), { revalidate: false });

  if (!account) {
    return (
      <div className="space-y-6">
        <PageHeader title="Profile" backTo="/accounts" />
        {error && !gone ? (
          <ErrorState title="Couldn't load this profile" error={error} onRetry={() => void mutate()} retrying={isValidating} />
        ) : (
          <>
            <p role="status" className="sr-only">Loading the profile…</p>
            <SkeletonText lines={1} className="max-w-sm" />
            <SkeletonCard className="h-40" />
          </>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <PageHeader title={account.name || 'Profile'} backTo="/accounts" />
        <SetupStrip account={account} />
      </div>

      <Tabs tabs={PROFILE_TABS} value={tab} onChange={setTab} ariaLabel="Profile sections">
        {tab === 'metrics' && <ProfileMetricsPanel accountId={id} />}
        {/* Prompts and the record editors stay mounted (hidden), so unsaved edits survive switching tabs. */}
        <div className="space-y-6" hidden={tab !== 'prompts'}>
          <p className="text-xs text-muted">
            This profile's tailoring prompts. Empty screening / cover-letter prompts fall back to your{' '}
            <Link to="/accounts/shared-prompts" className="link">Shared prompts</Link> (defaults for every profile).
          </p>
          <PromptsArea key={id} id={id} account={account} onSaved={(doc) => void savedInto(doc, PROMPT_FIELDS)} />
        </div>
        <div hidden={tab !== 'experience'}>
          <ExperienceEditor accountId={id} saved={account.experiences ?? EMPTY_LIST} onSaved={(experiences) => void savedInto({ experiences }, ['experiences'])} />
        </div>
        <div hidden={tab !== 'stories'}>
          <StoriesEditor accountId={id} saved={account.stories ?? EMPTY_LIST} onSaved={(stories) => void savedInto({ stories }, ['stories'])} />
        </div>
        <div className="space-y-6" hidden={tab !== 'profile'}>
          <Details id={id} account={account} onSaved={savedInto} />

          <ResumesSection accountId={id} initial={account.resumes} onSaved={(doc) => void savedInto(doc, RESUME_FIELDS)} />
        </div>
      </Tabs>
    </div>
  );
}

/** Country · region · fixed resumes · tailoring units under the title, an Archived chip, and warnings about units
 * Job Applies can't use well. Counts what is saved (what Job Applies uses), not unsaved edits. */
function SetupStrip({ account }: { account: ProfileDoc }) {
  const { parts, warnings, archived } = setupStrip(account, promptsOf(account));
  return (
    <div className="space-y-1 pl-1">
      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted">
        {archived && <span className="badge-neutral">Archived</span>}
        <span>{parts.join(' · ')}</span>
      </p>
      {warnings.map((w) => (
        <p key={w} className="flex items-center gap-1.5 text-xs text-amber-700 dark:text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
          {w}
        </p>
      ))}
    </div>
  );
}

/** Name, country and region on one row. The name saves on blur only when it changed; a blank one goes back to the
 * saved name. Country and region save as soon as they change: the pick shows at once, the control is disabled with
 * a spinner while it saves, and the saved value comes back if the save fails. */
function Details({ id, account, onSaved }: { id: string; account: ProfileDoc; onSaved: SaveInto }) {
  const savedName = account.name ?? '';
  const [name, setName] = useState(savedName);
  const [nameError, setNameError] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [pending, setPending] = useState<{ country?: string; region?: string }>({});
  const fieldSaving = useRef(new Set<'country' | 'region'>());
  // Renames can overlap (blur, edit, blur again): only the newest one's answer updates the page.
  const renameSeq = useRef(0);
  const countryBox = useRef<HTMLDivElement>(null);
  const regionBox = useRef<HTMLDivElement>(null);
  const country = (pending.country ?? account.country ?? '').toUpperCase();
  const region = pending.region ?? account.region ?? '';
  useEffect(() => setName(savedName), [id, savedName]);

  async function renameProfile() {
    const next = name.trim();
    if (!next) {
      setName(savedName);
      setNameError('A profile needs a name.');
      return;
    }
    if (next === savedName) {
      if (name !== next) setName(next);
      return;
    }
    const seq = ++renameSeq.current;
    setSavingName(true);
    try {
      const doc = (await api.updateAccount(id, { name: next })) as ProfileDoc;
      if (seq !== renameSeq.current) return; // a newer rename was sent: its answer decides
      await onSaved(doc, ['name']);
      notify.success('Profile renamed');
    } catch (err) {
      if (seq === renameSeq.current) notify.error(err, "Couldn't rename the profile");
    } finally {
      if (seq === renameSeq.current) setSavingName(false);
    }
  }

  async function saveField(field: 'country' | 'region', value: string, label: string, box: HTMLElement | null) {
    if (fieldSaving.current.has(field)) return;
    fieldSaving.current.add(field);
    setPending((p) => ({ ...p, [field]: value }));
    try {
      await onSaved((await api.updateAccount(id, { [field]: value || '' })) as ProfileDoc, [field]);
      notify.success(value ? `${label} updated` : `${label} cleared`);
    } catch (err) {
      notify.error(err, `Couldn't update the ${label.toLowerCase()}`);
    } finally {
      fieldSaving.current.delete(field);
      setPending(({ [field]: _done, ...rest }) => rest);
      requestAnimationFrame(() => refocus(box?.querySelector<HTMLElement>('input, select')));
    }
  }

  const savingCountry = pending.country !== undefined;
  const savingRegion = pending.region !== undefined;
  const status = savingRegion ? 'Saving region…' : savingCountry ? 'Saving country…' : savingName ? 'Saving the name…' : '';
  const busySpinner = <Spinner size="xs" className="ml-1.5 align-[-2px] text-sky-600 dark:text-sky-400" />;

  return (
    <section className="panel p-6" aria-label="Details">
      <p role="status" className="sr-only">{status}</p>
      <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_minmax(10rem,12rem)_minmax(8rem,10rem)] gap-4">
        <div>
          <label className="form-label mb-1 block" htmlFor="profile-name">
            Profile name{savingName && busySpinner}
          </label>
          <input
            id="profile-name"
            className="input w-full text-sm"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError('');
            }}
            onBlur={() => void renameProfile()}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? 'profile-name-error' : undefined}
            autoComplete="off"
            placeholder="e.g. AI Full-stack, Backend, QA Engineer"
          />
          {/* role="alert": the error appears after focus has moved on (on blur), so it is announced. */}
          {nameError && <p id="profile-name-error" role="alert" className="mt-1 text-xs text-red-700 dark:text-red-400">{nameError}</p>}
        </div>
        <div ref={countryBox}>
          <label className="form-label mb-1 block" htmlFor="profile-country">
            Country <span className="font-normal text-faint">(optional)</span>{savingCountry && busySpinner}
          </label>
          <CountrySelect
            id="profile-country"
            value={country}
            disabled={savingCountry}
            onChange={(v) => void saveField('country', v, 'Country', countryBox.current)}
          />
        </div>
        <div ref={regionBox}>
          <label className="form-label mb-1 block" htmlFor="profile-region">
            Region <span className="font-normal text-faint">(optional)</span>{savingRegion && busySpinner}
          </label>
          <Select
            id="profile-region"
            value={region}
            disabled={savingRegion}
            onChange={(v) => void saveField('region', v, 'Region', regionBox.current)}
            options={PROFILE_REGION_OPTIONS}
            className="text-sm"
          />
        </div>
      </div>
    </section>
  );
}

/** Everything prompt-related for one profile, edited together and saved by one Save: the tailoring units (Tailoring)
 * and the screening / cover-letter prompts. Unsaved edits are marked and guarded against reloading or closing the
 * tab (the app's router can't block in-app navigation). */
function PromptsArea({ id, account, onSaved }: { id: string; account: ProfileDoc; onSaved: (doc: ProfileDoc) => void }) {
  const saved = useMemo(() => promptsOf(account), [account]);
  const [draft, setDraft] = useState<PromptsState>(saved);
  const [saving, setSaving] = useState(false);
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

  useEffect(() => {
    if (!dirty.changed) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty.changed]);

  async function save() {
    if (saving) return;
    if (Object.keys(errors).length) {
      notify.info('Fix the unit names first');
      return;
    }
    setSaving(true);
    try {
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
      // Saved units get their real ids from the server; start again from what was stored.
      if (doc?.resumePrompts?.length) setDraft(promptsOf(doc));
      notify.success('Prompts saved');
    } catch (err) {
      notify.error(err, "Couldn't save the prompts");
    } finally {
      setSaving(false);
    }
  }

  const status = dirty.changed
    ? `Unsaved${dirty.dirtyUnitIds.length ? ` · ${dirty.dirtyUnitIds.length} unit${dirty.dirtyUnitIds.length === 1 ? '' : 's'}` : ''}`
    : 'Saved';
  const saveButton = (
    <div className="flex shrink-0 items-center gap-2">
      <span className="text-xs text-muted" role="status">{status}</span>
      <Button
        size="sm"
        onClick={() => void save()}
        disabled={!dirty.changed}
        busy={saving}
        busyLabel="Saving…"
        icon={<Save className="h-3.5 w-3.5" aria-hidden />}
      >
        Save
      </Button>
    </div>
  );

  return (
    <>
      {tailoringOpen ? (
        <section className="panel space-y-4 p-6" aria-labelledby="tailoring-title">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="tailoring-title" className="card-title">Tailoring</h2>
              <p className="text-xs text-muted">The unit whose roles fit the job: its draft rewritten by its prompt.</p>
            </div>
            {saveButton}
          </div>
          <ResumeUnitsEditor
            prompts={draft.prompts}
            defaultId={draft.defaultId}
            onChange={(prompts, defaultId) => setDraft((d) => ({ ...d, prompts, defaultId }))}
            dirtyIds={new Set(dirty.dirtyUnitIds)}
            errors={errors}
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
          <div className="flex justify-end">{saveButton}</div>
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
