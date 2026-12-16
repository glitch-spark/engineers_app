import { useEffect, useMemo, useState } from 'react';
import useSWR from 'swr';
import Select from '../Select';
import * as api from '../../api/endpoints';
import { formatProfileLabel } from '../../lib/countries';
import { archivedLabel, pickerProfiles } from '../../lib/profileArchive';
import { NO_MATCH_REASONS, SELF, defaultAppliedBy, type ApplicationFormState } from '../../lib/interviewForm';
import type { InterviewAppliedBy, InterviewResumeLink, NoMatchReason } from '../../api/endpoints';
import CompanyMatchField from './CompanyMatchField';
import LinkedResumeCard from './LinkedResumeCard';
import CompanyResearchField from './CompanyResearchField';
import { InlineError } from '../states';
import { FieldError, describedBy } from './FieldError';

const POSITION_SUGGESTIONS = ['Backend', 'Frontend', 'Fullstack', 'AI / ML', 'Mobile', 'DevOps', 'Data', 'QA', 'Other'];

type ProfileRow = { _id: string; name?: string; country?: string | null; region?: string | null; archived?: boolean };

/**
 * Profile, company, position and job link — shared by every round. Company searches the profile's resumes and links
 * the one the interview came from (or records why none was found).
 */
export default function ApplicationFields({
  app,
  onChange,
  disabled,
  idPrefix,
  savedLink,
  interviewId,
  onResearched,
  savedAppliedBy,
  autoAppliedBy,
  errors,
}: {
  app: ApplicationFormState;
  onChange: (patch: Partial<ApplicationFormState>) => void;
  disabled?: boolean;
  idPrefix: string;
  /** Editing: the interview's current link, shown while `app.link` is `keep`. */
  savedLink?: InterviewResumeLink | null;
  interviewId?: string;
  onResearched?: (res: { companyUrl: string; companyResearch: string }) => void;
  /** Editing: who applied as saved (its bidder stays listed after being archived or moved). */
  savedAppliedBy?: InterviewAppliedBy | null;
  /** New interview: fill "Applied by" with the profile's default until the user picks. */
  autoAppliedBy?: boolean;
  /** Validation messages after a submit attempt, keyed `app-<field>` (the field's id without the prefix). */
  errors?: Record<string, string>;
}) {
  const link = app.link;
  const matchId = link.mode === 'match' ? link.matchId : '';
  const { data: preview, error: previewError } = useSWR(
    matchId && app.accountId ? ['resume-match', app.accountId, matchId] : null,
    () => api.getResumeMatch(app.accountId, matchId),
  );
  const toSearch = () => onChange({ link: { mode: 'search' } });
  // Owner-scoped: staff get their own profiles, admins get all. Archived
  // profiles are left out, except the one this interview already uses.
  const { data, error: profilesError, isValidating: profilesLoading, mutate: reloadProfiles } = useSWR(
    ['accounts-own', 'all'],
    () => api.listAccounts({ limit: 1000, status: 'all' }),
  );
  const [initialAccountId] = useState(app.accountId);
  const rows = useMemo(() => (data?.accounts as ProfileRow[] | undefined) || [], [data]);
  const options = useMemo(() => {
    return pickerProfiles(rows, initialAccountId).map((a) => ({
      value: a._id,
      label: archivedLabel(formatProfileLabel(a.name, a.country, a._id, a.region), a.archived),
    }));
  }, [rows, initialAccountId]);
  const { data: appliedOptions, error: appliedError } = useSWR(
    app.accountId ? ['applied-by-options', app.accountId] : null,
    () => api.getAppliedByOptions(app.accountId),
  );
  const bidders = appliedOptions?.bidders;
  // A new interview starts on the profile's default (its only bidder, else Self) until the user picks.
  useEffect(() => {
    if (!autoAppliedBy || app.appliedByTouched || !bidders) return;
    const next = defaultAppliedBy(bidders);
    if (next !== app.appliedBy) onChange({ appliedBy: next });
  }, [autoAppliedBy, app.appliedByTouched, app.appliedBy, bidders, onChange]);
  const appliedByOptions = useMemo(() => {
    const list = bidders ?? [];
    const out = [
      { value: SELF, label: 'Self (the profile owner applied)' },
      ...list.filter((b) => b.onProfile).map((b) => ({ value: b.id, label: `${b.name} (bidder on this profile)` })),
      ...list.filter((b) => !b.onProfile).map((b) => ({ value: b.id, label: `${b.name} (bidder on another profile)` })),
    ];
    const saved = savedAppliedBy?.kind === 'bidder' ? savedAppliedBy : null;
    if (saved?.bidderId && !list.some((b) => b.id === saved.bidderId)) {
      out.push({ value: saved.bidderId, label: `${saved.bidderName || 'Bidder'} (archived or moved)` });
    }
    return out;
  }, [bidders, savedAppliedBy]);
  const id = (k: string) => `${idPrefix}-app-${k}`;
  const req = <span className="text-red-700 dark:text-red-400" aria-hidden> *</span>;
  const err = (k: string) => errors?.[`app-${k}`];
  const errId = (k: string) => (err(k) ? `${id(k)}-error` : undefined);

  return (
    <fieldset className="space-y-3">
      <legend className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">Application</legend>
      <div>
        <label htmlFor={id('profile')} className="form-label mb-1 block">Profile{req}</label>
        <Select
          id={id('profile')}
          value={app.accountId}
          // A linked resume belongs to the old profile: search again (a no-match reason still holds).
          onChange={(v) => onChange({
            accountId: v,
            link: link.mode === 'none' ? link : { mode: 'search' },
            // Not picked by hand: the new profile's default replaces it once its bidders load.
            ...(app.appliedByTouched ? {} : { appliedBy: '' }),
          })}
          options={[{
            value: '',
            label: data ? 'Select profile…' : profilesError ? "Couldn't load profiles" : 'Loading profiles…',
          }, ...options]}
          disabled={disabled}
          required
          invalid={!!err('profile')}
          ariaDescribedBy={errId('profile')}
        />
        <FieldError id={`${id('profile')}-error`} message={err('profile')} />
        {profilesError && !data && (
          <InlineError
            className="mt-2"
            title="Couldn't load profiles"
            error={profilesError}
            onRetry={() => void reloadProfiles()}
            retrying={profilesLoading}
          />
        )}
      </div>
      <div>
        <label htmlFor={id('applied-by')} className="form-label mb-1 block">
          Applied by{autoAppliedBy && req}
        </label>
        <Select
          id={id('applied-by')}
          value={app.appliedBy}
          onChange={(v) => onChange({ appliedBy: v, appliedByTouched: true })}
          options={[
            {
              value: '',
              label: !app.accountId ? 'Pick a profile first'
                : !bidders && !appliedError ? 'Loading…'
                  : autoAppliedBy ? 'Who applied for this job?' : 'Not set',
            },
            ...(app.accountId ? appliedByOptions : []),
          ]}
          disabled={disabled || !app.accountId}
          required={!!autoAppliedBy}
          invalid={!!err('applied-by')}
          ariaDescribedBy={describedBy(errId('applied-by'), id('applied-by-hint'))}
        />
        <FieldError id={`${id('applied-by')}-error`} message={err('applied-by')} />
        <p id={id('applied-by-hint')} className="hint mt-1">
          {appliedError
            ? "Couldn't load the bidders: you can still pick Self."
            : 'Self, or the bidder who applied. Interviews count for that bidder on Bidders → Performance.'}
        </p>
      </div>
      <div>
        <label htmlFor={id('company')} className="form-label mb-1 block">Company{req}</label>
        {link.mode === 'search' ? (
          <CompanyMatchField
            id={id('company')}
            accountId={app.accountId}
            value={app.companyName}
            disabled={disabled}
            invalid={!!err('company')}
            describedBy={errId('company')}
            onChange={(companyName) => onChange({ companyName })}
            onPick={(m) => onChange({
              companyName: m.company,
              jobUrl: app.jobUrl.trim() ? app.jobUrl : m.jobUrl || '',
              link: { mode: 'match', matchId: m.matchId },
            })}
          />
        ) : (
          <input
            id={id('company')}
            className={`input ${link.mode === 'none' ? 'cursor-not-allowed bg-zinc-100 text-muted dark:bg-zinc-900' : ''}`}
            value={app.companyName}
            disabled={disabled}
            // No company found: the name typed while searching is kept as is (untick to change it).
            readOnly={link.mode === 'none'}
            aria-required
            aria-invalid={!!err('company') || undefined}
            aria-describedby={errId('company')}
            onChange={(e) => onChange({ companyName: e.target.value })}
          />
        )}
        <FieldError id={`${id('company')}-error`} message={err('company')} />
      </div>
      {link.mode === 'match' && (
        <LinkedResumeCard
          link={preview}
          accountId={app.accountId}
          loading={!preview && !previewError}
          error={!!previewError}
          onChange={toSearch}
        />
      )}
      {link.mode === 'keep' && savedLink && (
        <LinkedResumeCard link={savedLink} accountId={app.accountId} interviewId={interviewId} onChange={toSearch} />
      )}
      {(link.mode === 'search' || link.mode === 'none') && (
        <label
          className={`flex items-center gap-2 text-sm ${!app.companyName.trim() && link.mode === 'search' ? 'text-muted' : ''}`}
          title={!app.companyName.trim() && link.mode === 'search' ? 'Type the company name first' : undefined}
        >
          <input
            type="checkbox"
            checked={link.mode === 'none'}
            disabled={disabled || (link.mode === 'search' && !app.companyName.trim())}
            onChange={(e) => onChange({
              link: e.target.checked ? { mode: 'none', reason: '', note: '' } : { mode: 'search' },
            })}
          />
          No company found: keep the name typed above
        </label>
      )}
      {link.mode === 'none' && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor={id('reason')} className="form-label mb-1 block">Reason{req}</label>
            <Select
              id={id('reason')}
              value={link.reason}
              onChange={(v) => onChange({ link: { ...link, reason: v as NoMatchReason | '' } })}
              options={[{ value: '', label: 'Why no company was found…' }, ...NO_MATCH_REASONS]}
              disabled={disabled}
              required
              invalid={!!err('reason')}
              ariaDescribedBy={errId('reason')}
            />
            <FieldError id={`${id('reason')}-error`} message={err('reason')} />
          </div>
          <div>
            <label htmlFor={id('reason-note')} className="form-label mb-1 block">
              Note{link.reason === 'other' && req}
            </label>
            <input
              id={id('reason-note')}
              className="input"
              value={link.note}
              disabled={disabled}
              aria-required={link.reason === 'other'}
              aria-invalid={!!err('reason-note') || undefined}
              aria-describedby={errId('reason-note')}
              placeholder={link.reason === 'other' ? 'What happened?' : 'Optional'}
              onChange={(e) => onChange({ link: { ...link, note: e.target.value } })}
            />
            <FieldError id={`${id('reason-note')}-error`} message={err('reason-note')} />
          </div>
        </div>
      )}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={id('position')} className="form-label mb-1 block">Position</label>
          <input
            id={id('position')}
            className="input"
            value={app.appliedPosition}
            disabled={disabled}
            list={id('positions')}
            placeholder="e.g. Backend"
            onChange={(e) => onChange({ appliedPosition: e.target.value })}
          />
          <datalist id={id('positions')}>
            {POSITION_SUGGESTIONS.map((p) => <option key={p} value={p} />)}
          </datalist>
        </div>
        <div>
          <label htmlFor={id('job')} className="form-label mb-1 block">Job URL</label>
          <input
            id={id('job')}
            className="input"
            type="url"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            value={app.jobUrl}
            disabled={disabled}
            placeholder="https://…"
            onChange={(e) => onChange({ jobUrl: e.target.value })}
          />
        </div>
      </div>
      {interviewId && (
        <CompanyResearchField app={app} onChange={onChange} disabled={disabled} idPrefix={idPrefix} interviewId={interviewId} onResearched={onResearched} />
      )}
    </fieldset>
  );
}
