import { useEffect, useId, useMemo, useRef, useState } from 'react';
import useSWR from 'swr';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronDown, ChevronRight, FileCode2, FileDown } from 'lucide-react';
import ResumeTabs from '../components/ResumeTabs';
import PageHeader from '../components/PageHeader';
import ModelSelect from '../components/ModelSelect';
import Button from '../components/Button';
import { EmptyState, ErrorState } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import { useUnsavedGuard } from '../components/profiles/recordFields';
import { useModelChoice } from '../lib/useModelChoice';
import { useAsyncAction } from '../lib/useAsyncAction';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import type { AccountLookup, JobApplyPromptOption } from '../api/endpoints';
import { friendlyMessage, notify } from '../lib/notify';

const SELECTION_KEY = 'resume-gen-accountIds';
// The resume unit (template + prompt) picked per profile: accountId → unit id.
const UNITS_KEY = 'resume-gen-units';

function loadUnitChoice(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(UNITS_KEY) || '{}');
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** The unit a profile generates with: the one picked here, else its default, else its first (null: no units listed). */
function chosenUnit(a: AccountLookup, choice: Record<string, string>): JobApplyPromptOption | null {
  const units = a.units ?? [];
  return units.find((u) => u.id === choice[a._id])
    ?? units.find((u) => u.id === a.defaultPromptId)
    ?? units[0]
    ?? null;
}

/** A profile card's circle: the first letters of the first two words ("Matthew Beary" -> MB). */
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map((w) => w[0] ?? '').join('').toUpperCase() || '?';

/** Can generate at all: some unit has an HTML template (older backends: the profile template). */
function hasAnyTemplate(a: AccountLookup): boolean {
  return a.units?.length ? a.units.some((u) => u.hasTemplate) : !!a.hasTemplate;
}

/** Generates with the picked unit: that unit has a template. */
function readyToGenerate(a: AccountLookup, choice: Record<string, string>): boolean {
  return a.units?.length ? !!chosenUnit(a, choice)?.hasTemplate : !!a.hasTemplate;
}

function loadInitialSelection(): string[] {
  try {
    const raw = localStorage.getItem(SELECTION_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Placeholder rows shaped like the profile list, so the form below doesn't jump when the profiles arrive. */
function ProfileListSkeleton() {
  return (
    <div aria-hidden="true">
      <div className="mb-2 h-4 w-40 animate-pulse skeleton" />
      <ul className="row-divider overflow-hidden rounded-lg border border-zinc-200 dark:border-zinc-800">
        {['w-40', 'w-32', 'w-48'].map((w) => (
          <li key={w} className="flex items-center gap-3 px-3 py-2">
            <span className="h-4 w-4 animate-pulse skeleton" />
            <span className={`h-4 animate-pulse skeleton ${w}`} />
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function ResumeGeneratorPage() {
  const { user } = useAuth();

  const { data: accountsData, error: accountsError, isLoading: accountsLoading, mutate: reloadAccounts } = useSWR(
    'resume-accounts-lookup',
    () => api.lookupAccounts()
  );

  const ownedAccounts = useMemo(() => {
    const all = accountsData?.accounts ?? [];
    return all.filter((a) => a.createdBy && user?.id && a.createdBy === user.id);
  }, [accountsData, user?.id]);

  const accounts = useMemo(
    () => ownedAccounts.filter((a) => a.showInGenerate !== false && !a.archived),
    [ownedAccounts],
  );

  const [accountIds, setAccountIds] = useState<string[]>(loadInitialSelection);
  const [unitChoice, setUnitChoice] = useState<Record<string, string>>(loadUnitChoice);
  useEffect(() => {
    try { localStorage.setItem(UNITS_KEY, JSON.stringify(unitChoice)); } catch { /* ignore */ }
  }, [unitChoice]);

  // Drop stale ids (deleted profiles) once the lookup loads.
  useEffect(() => {
    if (!accountsData) return;
    const valid = new Set(accounts.map((a) => a._id));
    setAccountIds((prev) => prev.filter((id) => valid.has(id)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountsData]);

  // Persist selection so re-submits don't require re-picking (storage may be blocked: then it just isn't kept).
  useEffect(() => {
    try { localStorage.setItem(SELECTION_KEY, JSON.stringify(accountIds)); } catch { /* ignore */ }
  }, [accountIds]);

  function toggle(id: string) {
    setAccountIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
    setErrors((e) => (e.profiles ? { ...e, profiles: undefined } : e));
  }

  const selectableIds = useMemo(
    () => accounts.filter((a) => readyToGenerate(a, unitChoice)).map((a) => a._id),
    [accounts, unitChoice],
  );
  const allSelected = selectableIds.length > 0 && selectableIds.every((id) => accountIds.includes(id));

  function toggleAll() {
    if (allSelected) {
      setAccountIds([]);
    } else {
      setAccountIds(selectableIds);
    }
  }

  // Used both to warn and to determine the global-prompt fallback state. Until it is known (or when it failed to
  // load) nothing is flagged: a false "No prompt" is worse than none.
  const { data: profile } = useSWR('me-profile-for-resume', () => api.getProfile());
  const globalPromptSet = !!(profile?.user.resumePromptBody || '').trim();
  const promptKnown = !!profile;

  const [company, setCompany] = useState('');
  const [jobUrl, setJobUrl] = useState('');
  const [jobDescription, setJobDescription] = useState('');

  const [errors, setErrors] = useState<{ profiles?: string; company?: string; jd?: string }>({});
  /** Why the last Generate couldn't queue some profiles (one line per profile). */
  const [queueFailures, setQueueFailures] = useState<string[]>([]);
  const fid = useId();
  const [generateCoverLetter, setGenerateCoverLetter] = useState(false);
  const [coverLetterHook, setCoverLetterHook] = useState('');
  // A pasted job description not queued yet: leaving the page or closing the tab asks first.
  useUnsavedGuard(!!jobDescription.trim());
  const resumeModel = useModelChoice('resume');
  const coverLetterModel = useModelChoice('cover_letter');
  // Collapsed by default after picking — long list eats vertical space.
  const [profilesOpen, setProfilesOpen] = useState<boolean>(() => {
    try { return localStorage.getItem('resume-gen-profiles-open') !== '0'; } catch { return true; }
  });
  useEffect(() => {
    try { localStorage.setItem('resume-gen-profiles-open', profilesOpen ? '1' : '0'); } catch { /* ignore */ }
  }, [profilesOpen]);

  const [confirm, confirmDialog] = useConfirmDialog();
  const nameOf = (id: string) => accounts.find((a) => a._id === id)?.name || id;

  // Validate and check for duplicates (busy), then ask (not busy, so the Generate button can take focus back when the
  // question closes), then queue (busy again).
  const [checking, setChecking] = useState(false);
  const generating = useRef(false);
  const generateBtn = useRef<HTMLButtonElement>(null);
  async function generate() {
    if (generating.current) return;
    generating.current = true;
    try {
      setChecking(true);
      let prepared: Awaited<ReturnType<typeof prepareGenerate>>;
      try {
        prepared = await prepareGenerate();
      } finally {
        setChecking(false);
      }
      if (!prepared) return;
      if (prepared.ask && !(await prepared.ask())) return;
      await queue(prepared.eligible, prepared.trimmedCompany);
    } finally {
      generating.current = false;
    }
  }

  async function prepareGenerate() {
    try {
      const eligible = accountIds.filter((id) => {
        const a = accounts.find((x) => x._id === id);
        return !!a && readyToGenerate(a, unitChoice);
      });
      if (eligible.length === 0) {
        setErrors({ profiles: 'Pick at least one profile whose Template-Prompt has an HTML template.' });
        setProfilesOpen(true);
        return null;
      }
      if (!company.trim() || !jobDescription.trim()) {
        setErrors({
          company: company.trim() ? undefined : 'Company is required.',
          jd: jobDescription.trim() ? undefined : 'Job description is required.',
        });
        document.getElementById(company.trim() ? `${fid}-jd` : `${fid}-company`)?.focus();
        return null;
      }
      setErrors({});
      setQueueFailures([]);
      // Ticked, but the picked Template-Prompt has no HTML template: say so rather than skip silently.
      const skipped = accounts.filter((a) => accountIds.includes(a._id) && hasAnyTemplate(a) && !readyToGenerate(a, unitChoice));
      if (skipped.length) {
        notify.warn(`Skipped ${skipped.map((a) => a.name).join(', ')}: the picked Template-Prompt has no HTML template`);
      }

      const trimmedCompany = company.trim();
      const lcCompany = trimmedCompany.toLowerCase();

      // Per-profile soft duplicate check (a failed check doesn't block generating). All conflicts go in one question.
      const dupChecks = await Promise.all(
        eligible.map(async (id) => {
          try {
            const { jobs } = await api.listResumeJobs({ accountId: id, limit: 100 });
            const n = jobs.filter((j) => j.companyName.toLowerCase() === lcCompany).length;
            return n === 0 ? null : { id, name: nameOf(id), count: n };
          } catch {
            return null;
          }
        }),
      );
      const dups = dupChecks.filter((d): d is { id: string; name: string; count: number } => !!d);
      const ask = dups.length === 0 ? null : () => confirm({
          title: `Queue another resume for ${trimmedCompany}?`,
          body: (
            <>
              <p>You already generated resumes for this company:</p>
              <ul className="mt-2 list-disc space-y-0.5 pl-5">
                {dups.map((d) => (
                  <li key={d.id}>
                    {d.name}: {plural(d.count, 'resume')}
                  </li>
                ))}
              </ul>
            </>
          ),
          confirmLabel: 'Queue anyway',
          tone: 'default',
          fallbackFocus: generateBtn,
        });
      return { eligible, trimmedCompany, ask };
    } catch (err) {
      notify.error(err, "Couldn't queue the resumes");
      return null;
    }
  }

  const { run: queue, pending: queueing } = useAsyncAction(
    async (eligible: string[], trimmedCompany: string) => {
      const results = await Promise.allSettled(
        eligible.map((id) =>
          api.enqueueResumeJob({
            accountId: id,
            // The Template-Prompt picked for this profile (its default unless changed).
            promptId: (() => { const a = accounts.find((x) => x._id === id); return a ? chosenUnit(a, unitChoice)?.id : undefined; })(),
            company: trimmedCompany,
            jobDescription,
            jobUrl: jobUrl.trim() || undefined,
            generateCoverLetter,
            // '' (model list unavailable) is omitted so the server picks its default.
            resumeModel: resumeModel.value || undefined,
            coverLetterModel: generateCoverLetter ? coverLetterModel.value || undefined : undefined,
            coverLetterHook: generateCoverLetter ? coverLetterHook.trim() || undefined : undefined,
          }),
        ),
      );
      const failedIds = eligible.filter((_, i) => results[i].status === 'rejected');
      const ok = eligible.length - failedIds.length;

      if (failedIds.length === 0) {
        notify.success(`${plural(ok, 'resume')} queued — track ${ok === 1 ? 'it' : 'them'} in Generated resumes`);
        // Clear company + JD; keep profile selection so the user can immediately queue another batch.
        setCompany('');
        setJobUrl('');
        setJobDescription('');
        return;
      }
      // Keep the form (the pasted job description included) and only the profiles that failed, so trying again
      // queues just those; say why each one failed.
      setAccountIds(failedIds);
      setQueueFailures(
        eligible.flatMap((id, i) => {
          const r = results[i];
          return r.status === 'rejected' ? [`${nameOf(id)}: ${friendlyMessage(r.reason, "it couldn't be queued.")}`] : [];
        }),
      );
      if (ok === 0) notify.error(`Couldn't queue ${plural(failedIds.length, 'resume')}. Your job description is kept; try again.`);
      else notify.warn(`${ok} queued, ${failedIds.length} failed. The failed profiles are still ticked; try again.`);
    },
    { error: "Couldn't queue the resumes" },
  );

  // For the warning banner: do any eligible-selected profiles have neither a
  // per-profile prompt nor a user-level global prompt? If so, warn.
  const missingPromptCount = useMemo(() => {
    if (!promptKnown || globalPromptSet) return 0;
    return accountIds.filter((id) => {
      const a = accounts.find((x) => x._id === id);
      return a && readyToGenerate(a, unitChoice) && !a.hasPrompt;
    }).length;
  }, [accountIds, accounts, globalPromptSet, promptKnown, unitChoice]);

  return (
    <div className="space-y-6">
      <PageHeader title="Tailor resume" />
      <ResumeTabs />

      <div className="panel p-4">
        {accountsData ? (
          ownedAccounts.length === 0 ? (
            <EmptyState
              compact
              title="No profiles yet"
              description="Create a profile with an HTML template to start generating resumes."
              action={<Link to="/accounts/new" className="btn btn-sm">New profile</Link>}
            />
          ) : accounts.length === 0 ? (
            <EmptyState
              compact
              title="No profiles are enabled for generation"
              description={<>Turn on <span className="font-medium">Generate</span> for the profiles you want to use here.</>}
              action={<Link to="/accounts" className="btn-outline btn-sm">Open Profiles</Link>}
            />
          ) : (
          <div>
            <div className="mb-2 flex items-center justify-between">
              <button
                type="button"
                id={`${fid}-profiles-label`}
                onClick={() => setProfilesOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-body hover:text-zinc-900 dark:hover:text-zinc-50"
                aria-expanded={profilesOpen}
                aria-controls={`${fid}-profiles`}
              >
                {profilesOpen ? <ChevronDown className="h-3.5 w-3.5 text-muted" aria-hidden /> : <ChevronRight className="h-3.5 w-3.5 text-muted" aria-hidden />}
                Profiles <span className="text-red-700 dark:text-red-400" aria-hidden>*</span><span className="sr-only">(required)</span>
                <span className="ml-2 font-normal text-muted">
                  ({accountIds.length} selected)
                </span>
              </button>
              {profilesOpen && selectableIds.length > 0 && (
                <button
                  type="button"
                  onClick={toggleAll}
                  className="link text-xs"
                >
                  {allSelected ? 'Clear all' : 'Select all'}
                </button>
              )}
            </div>
            <div
              id={`${fid}-profiles`}
              role="group"
              hidden={!profilesOpen}
              aria-labelledby={`${fid}-profiles-label`}
              aria-describedby={errors.profiles ? `${fid}-profiles-error` : undefined}
            >
            {/* One card per profile, every card the same size (auto-rows-fr): the name in full, the prompt and template
                on one line each, cut with "…" (full text on hover, and on keyboard focus via reveal-on-focus).
                The card is a choice (Modern Web Guidance: card): a real checkbox whose label is stretched over the card;
                the prompt picker and the upload link sit above that layer so using them doesn't toggle the card. */}
            <ul className="grid auto-rows-fr grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
              {accounts.map((a) => {
                const checked = accountIds.includes(a._id);
                const disabled = !hasAnyTemplate(a);
                const promptMissing = promptKnown && !a.hasPrompt && !globalPromptSet;
                const units = a.units ?? [];
                const unit = chosenUnit(a, unitChoice);
                const promptName = unit?.name ?? (a.hasPrompt ? 'Profile prompt' : 'Shared prompt');
                const templateName = unit ? (unit.hasTemplate === false ? null : unit.templateName || 'HTML template') : a.hasTemplate ? 'HTML template' : null;
                return (
                  <li key={a._id} className={`reveal-scope relative flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 transition-colors duration-150 ${
                    disabled ? 'border-zinc-200 bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900/40'
                      : checked ? 'border-sky-500 bg-sky-50 dark:border-sky-400 dark:bg-sky-950/40'
                        : 'border-zinc-200 bg-white hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:hover:border-zinc-700 dark:hover:bg-zinc-800/60'}`}>
                    <div className="flex items-start gap-2.5">
                      <span aria-hidden className={`flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                        checked ? 'bg-sky-600 text-white dark:bg-sky-500 dark:text-zinc-950' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}${disabled ? ' opacity-60' : ''}`}>
                        {initials(a.name)}
                      </span>
                      <label htmlFor={`acc-${a._id}`}
                        className={`min-w-0 flex-1 pt-1.5 text-sm font-semibold leading-tight text-strong [overflow-wrap:anywhere] ${disabled ? 'opacity-60' : 'cursor-pointer after:absolute after:inset-0 after:rounded-xl'}`}>
                        {a.name}
                      </label>
                      <input id={`acc-${a._id}`} type="checkbox" checked={checked} disabled={disabled} onChange={() => toggle(a._id)}
                        className={`relative z-10 m-0 mt-2 h-4 w-4 flex-shrink-0${disabled ? ' opacity-60' : ''}`} />
                    </div>
                    {checked && units.length > 1 && unit ? (
                      <select aria-label={`Template-Prompt for ${a.name}`} className="input relative z-10 w-full py-1 text-xs" value={unit.id}
                        onChange={(e) => setUnitChoice((c) => ({ ...c, [a._id]: e.target.value }))}>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.name}{u.id === a.defaultPromptId ? ' (default)' : ''}{u.hasTemplate ? '' : ' — no HTML template'}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="reveal-on-focus truncate text-xs text-muted" title={`Template-Prompt: ${promptName}`}>{promptName}</span>
                    )}
                    {disabled ? (
                      <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                        <AlertTriangle size={12} aria-hidden /> No template ·{' '}
                        <Link to={`/accounts/${a._id}`} className="relative z-10 underline">Upload</Link>
                      </span>
                    ) : templateName ? (
                      <span className="flex min-w-0 items-center gap-1 text-xs text-muted">
                        <FileCode2 className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" aria-hidden />
                        <span className="reveal-on-focus truncate" title={templateName}>{templateName}</span>
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-amber-700 dark:text-amber-300">No HTML template for this prompt</span>
                    )}
                    {!disabled && checked && promptMissing && (
                      <span className="flex items-center gap-1 text-xs text-amber-700 dark:text-amber-300">
                        <AlertTriangle size={12} aria-hidden /> No prompt
                        <span className="sr-only">: this profile has no resume prompt and you have no shared prompt</span>
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            </div>
            {errors.profiles && (
              <p id={`${fid}-profiles-error`} role="alert" className="mt-2 text-xs text-red-700 dark:text-red-400">{errors.profiles}</p>
            )}
          </div>
          )
        ) : accountsError ? (
          <ErrorState
            compact
            title="Couldn't load your profiles"
            error={accountsError}
            onRetry={() => void reloadAccounts()}
            retrying={accountsLoading}
          />
        ) : (
          <div role="status">
            <span className="sr-only">Loading profiles…</span>
            <ProfileListSkeleton />
          </div>
        )}
        {missingPromptCount > 0 && (
          <div className="banner-warning mt-3 flex items-start gap-2 p-3 text-sm">
            <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" aria-hidden />
            <div>
              {missingPromptCount} selected profile{missingPromptCount === 1 ? '' : 's'} have no
              resume prompt, and you don't have a <Link to="/accounts/shared-prompts" className="font-medium underline">shared prompts</Link> set
              either — the LLM will run with structural rules only, which usually hurts output quality.
            </div>
          </div>
        )}
      </div>

      {/* noValidate: the inline messages below are the one validation (they name the field and focus it). */}
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          void generate();
        }}
        className="panel space-y-5 p-6"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor={`${fid}-company`} className="form-label mb-1 block">
              Company<span className="ml-1 text-red-700 dark:text-red-400" aria-hidden>*</span>
            </label>
            <input
              id={`${fid}-company`}
              aria-invalid={!!errors.company}
              aria-describedby={errors.company ? `${fid}-company-error` : undefined}
              type="text"
              value={company}
              onChange={(e) => { setCompany(e.target.value); setErrors((er) => ({ ...er, company: undefined })); }}
              placeholder="Acme Corp"
              className="input focus-ring w-full text-sm"
              required
            />
            {errors.company && (
              <p id={`${fid}-company-error`} className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.company}</p>
            )}
          </div>
          <div>
            <label htmlFor={`${fid}-url`} className="form-label mb-1 block">
              Job posting URL <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id={`${fid}-url`}
              type="url"
              value={jobUrl}
              onChange={(e) => setJobUrl(e.target.value)}
              placeholder="https://acme.com/jobs/123"
              className="input focus-ring w-full text-sm"
            />
          </div>
        </div>

        <div>
          <label htmlFor={`${fid}-jd`} className="form-label mb-1 block">
            Job description<span className="ml-1 text-red-700 dark:text-red-400" aria-hidden>*</span>
          </label>
          <textarea
            id={`${fid}-jd`}
            aria-invalid={!!errors.jd}
            aria-describedby={`${errors.jd ? `${fid}-jd-error ` : ''}${fid}-jd-count`}
            value={jobDescription}
            onChange={(e) => { setJobDescription(e.target.value); setErrors((er) => ({ ...er, jd: undefined })); }}
            placeholder="Paste the full job description here…"
            rows={10}
            className="input focus-ring min-h-[14rem] w-full text-sm [field-sizing:content] max-h-[70dvh]"
            required
          />
          {errors.jd && (
            <p id={`${fid}-jd-error`} className="mt-1 text-xs text-red-700 dark:text-red-400">{errors.jd}</p>
          )}
          <p id={`${fid}-jd-count`} className="mt-1 text-xs text-muted">{jobDescription.length.toLocaleString()} characters</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <ModelSelect label="Resume model" choice={resumeModel} labelClassName="form-label mb-1 block" />
          {generateCoverLetter && <ModelSelect label="Cover letter model" choice={coverLetterModel} labelClassName="form-label mb-1 block" />}
        </div>

        {generateCoverLetter && (
          <div>
            <label htmlFor={`${fid}-hook`} className="form-label mb-1 block">
              Cover letter hook <span className="font-normal text-muted">(optional)</span>
            </label>
            <input
              id={`${fid}-hook`}
              type="text"
              value={coverLetterHook}
              onChange={(e) => setCoverLetterHook(e.target.value)}
              maxLength={500}
              placeholder="e.g. I mentored three interns on a Kafka stack like yours"
              aria-describedby={`${fid}-hook-hint`}
              className="input focus-ring w-full text-sm"
            />
            <p id={`${fid}-hook-hint`} className="mt-1 text-xs text-muted">One true line the letter should work in naturally.</p>
          </div>
        )}

        {queueFailures.length > 0 && (
          <div role="alert" className="alert-error space-y-1">
            <p className="font-medium">Some resumes weren't queued:</p>
            <ul className="list-disc space-y-0.5 pl-5 [overflow-wrap:anywhere]">
              {queueFailures.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-body">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={generateCoverLetter}
              onChange={(e) => setGenerateCoverLetter(e.target.checked)}
            />
            Also generate a cover letter
          </label>
          <Button
            ref={generateBtn}
            type="submit"
            icon={<FileDown className="h-4 w-4" aria-hidden />}
            // Enabled with nothing ticked, so a click says what is missing; only no usable profile at all disables it.
            disabled={!accountsData || accounts.length === 0}
            busy={checking || queueing}
            busyLabel="Queueing…"
          >
            Generate{accountIds.length > 0 && ` (${accountIds.length})`}
          </Button>
        </div>
      </form>
      {confirmDialog}
    </div>
  );
}
