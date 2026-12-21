import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import useSWR from 'swr';
import { AlertTriangle, Save } from 'lucide-react';
import * as api from '../api/endpoints';
import { ApiError } from '../api/client';
import { notify } from '../lib/notify';
import { useAsyncAction } from '../lib/useAsyncAction';
import ResumesSection from '../components/ResumesSection';
import CountrySelect from '../components/CountrySelect';
import Select from '../components/Select';
import Button from '../components/Button';
import { ErrorState } from '../components/states';
import { SkeletonCard, SkeletonText } from '../components/LoadingSpinner';
import PageHeader from '../components/PageHeader';
import ProfileMetricsPanel from '../components/profiles/ProfileMetricsPanel';
import ExperienceEditor from '../components/profiles/ExperienceEditor';
import StoriesEditor from '../components/profiles/StoriesEditor';
import ProfileDetails, { ArchiveOrDelete, type SaveInto } from '../components/profiles/ProfileDetails';
import ProfilePrompts from '../components/profiles/ProfilePrompts';
import { ProfileSaveProvider } from '../components/profiles/ProfileSave';
import Tabs from '../components/Tabs';
import { PROFILE_REGION_OPTIONS } from '../lib/countries';
import {
  PROFILE_SWR_OPTIONS, PROMPT_FIELDS, RESUME_FIELDS, leaveOnLoadError, mergeOwned, promptsOf, setupStrip, type ProfileDoc,
} from '../lib/profileSetup';

const PROFILE_TABS = [
  { key: 'overview', label: 'Overview' },
  { key: 'resumes', label: 'Resumes and prompts' },
  { key: 'details', label: 'Details' },
];
/** Tabs that were merged: links to them still open the right one. */
const OLD_TABS: Record<string, string> = { prompts: 'resumes', profile: 'details', experience: 'details', stories: 'details' };
const tabOf = (raw: string) => PROFILE_TABS.find((t) => t.key === (OLD_TABS[raw] ?? raw))?.key ?? 'overview';
const EMPTY_LIST: never[] = [];

type AccShape = ProfileDoc;

export default function AccountEditPage() {
  const { id } = useParams<{ id?: string }>();
  const isNew = !id || id === 'new';
  if (isNew) return <NewProfile />;
  // Keyed: the next profile starts from its own saved values, never from this one's edits.
  return (
    <>
      <QueueNav id={id} />
      <EditProfile key={id} id={id} />
    </>
  );
}

/** Where this profile is among those that need work, when the visit came from the list (it passes them along). */
function QueueNav({ id }: { id: string }) {
  const { state } = useLocation();
  // Kept for the visit: a filter on the page rewrites the URL without the state.
  const last = useRef<unknown>(null);
  if (state?.queue) last.current = state.queue;
  const queue = last.current;
  const at = Array.isArray(queue) ? queue.indexOf(id) : -1;
  if (!Array.isArray(queue) || at < 0 || queue.length < 2) return null;
  // A link at the end of the queue stays, switched off, so the keyboard focus isn't lost with it.
  const step = (label: string, to?: string) => (
    <Link
      to={`/accounts/${to ?? id}`}
      state={{ queue }}
      aria-disabled={!to || undefined}
      onClick={(e) => !to && e.preventDefault()}
      className={`btn-outline btn-sm ${to ? '' : 'cursor-not-allowed opacity-50'}`}
    >
      {label}
    </Link>
  );
  return (
    <nav aria-label="Profiles that need work" className="mb-3 flex flex-wrap items-center justify-end gap-2">
      <span className="text-xs tabular-nums text-muted">{at + 1} of {queue.length} that need work</span>
      {step('Previous', queue[at - 1])}
      {step('Next', queue[at + 1])}
    </nav>
  );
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
        if (typeof created?._id === 'string') navigate(`/accounts/${created._id}?tab=resumes`, { replace: true });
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

/** An existing profile: its name as the title, what it has set up, then its three tabs under one save bar. The profile
 * is loaded once here and handed to the sections; a section's save puts the server's copy back (`onSaved`). */
function EditProfile({ id }: { id: string }) {
  const navigate = useNavigate();
  // The open tab lives in the URL (?tab=resumes&unit=<id>), so a link or a reload lands on it.
  const [params, setParams] = useSearchParams();
  const { state } = useLocation();
  const tab = tabOf(params.get('tab') ?? '');
  const setTab = (key: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (key !== 'overview') next.set('tab', key);
      else next.delete('tab');
      next.delete('unit');
      return next;
    }, { replace: true, state });

  // A link inside a tab that opens another one leaves with it: the newly opened tab takes the focus.
  const tabsRef = useRef<HTMLDivElement>(null);
  const shownTab = useRef(tab);
  useEffect(() => {
    if (shownTab.current === tab) return;
    shownTab.current = tab;
    if (document.activeElement === document.body) tabsRef.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.focus();
  }, [tab]);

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

      <div ref={tabsRef}>
        <ProfileSaveProvider>
          <Tabs tabs={PROFILE_TABS} value={tab} onChange={setTab} ariaLabel="Profile sections">
            {tab === 'overview' && <ProfileMetricsPanel accountId={id} account={account} />}
            {/* The editors stay mounted (hidden), so unsaved edits survive switching tabs. */}
            <div className="space-y-6" hidden={tab !== 'resumes'}>
              <p className="text-xs text-muted">
                This profile's tailoring prompts. Empty screening / cover-letter prompts fall back to your{' '}
                <Link to="/accounts/shared-prompts" className="link">Shared prompts</Link> (defaults for every profile).
              </p>
              <ProfilePrompts id={id} account={account} unitId={params.get('unit') ?? undefined} onSaved={(doc) => void savedInto(doc, PROMPT_FIELDS)}>
                <ResumesSection accountId={id} initial={account.resumes} onSaved={(doc) => void savedInto(doc, RESUME_FIELDS)} />
              </ProfilePrompts>
            </div>
            <div className="space-y-6" hidden={tab !== 'details'}>
              <ProfileDetails id={id} account={account} onSaved={savedInto} />
              <ExperienceEditor accountId={id} saved={account.experiences ?? EMPTY_LIST} onSaved={(experiences) => void savedInto({ experiences }, ['experiences'])} />
              <StoriesEditor accountId={id} saved={account.stories ?? EMPTY_LIST} onSaved={(stories) => void savedInto({ stories }, ['stories'])} />
              <ArchiveOrDelete id={id} name={account.name ?? ''} archived={!!account.archived} />
            </div>
          </Tabs>
        </ProfileSaveProvider>
      </div>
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
