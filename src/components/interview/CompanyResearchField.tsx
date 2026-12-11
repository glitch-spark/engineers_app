import { useState } from 'react';
import { useSWRConfig } from 'swr';
import { Sparkles } from 'lucide-react';
import * as api from '../../api/endpoints';
import Button from '../Button';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { isHttpUrl } from '../../lib/roundDetails';
import type { ApplicationFormState } from '../../lib/interviewForm';

const INTERVIEW_KEYS = ['interviews-list', 'interview-rounds', 'caller-rounds-list', 'interview'];

/** Company website plus its AI summary. "Research company" reads the site (30-60 s) and saves URL and summary. */
export default function CompanyResearchField({
  app,
  onChange,
  disabled,
  idPrefix,
  interviewId,
  onResearched,
}: {
  app: ApplicationFormState;
  onChange: (patch: Partial<ApplicationFormState>) => void;
  disabled?: boolean;
  idPrefix: string;
  /** The saved interview (research is saved on it); without one the field is not offered. */
  interviewId: string;
  /** Called with the saved URL and summary so the parent's copy of the interview stays current. */
  onResearched?: (res: { companyUrl: string; companyResearch: string }) => void;
}) {
  const { mutate } = useSWRConfig();
  const id = (k: string) => `${idPrefix}-app-${k}`;
  const url = app.companyUrl.trim();
  // Said once the user has left the field, not after the first letter typed.
  const [left, setLeft] = useState(false);
  const urlBad = left && !!url && !isHttpUrl(url);
  const errorId = id('company-url-error');
  const hintId = id('company-url-hint');

  const { run, pending: running } = useAsyncAction(
    () => api.researchCompany(interviewId, url),
    {
      success: 'Company researched',
      error: 'Failed to research the company',
      onSuccess: (res) => {
        onChange({ companyUrl: res.companyUrl, companyResearch: res.companyResearch });
        onResearched?.(res);
        void mutate((key) => Array.isArray(key) && INTERVIEW_KEYS.includes(key[0]));
      },
    },
  );

  return (
    <div className="space-y-2">
      <div>
        <label htmlFor={id('company-url')} className="form-label mb-1 block">Company website</label>
        <div className="flex flex-wrap gap-2">
          <input id={id('company-url')} className="input min-w-0 flex-1 basis-48" type="url" value={app.companyUrl}
            disabled={disabled || running} placeholder="https://…" maxLength={512} inputMode="url" autoComplete="url" spellCheck={false}
            aria-invalid={urlBad || undefined} aria-describedby={urlBad ? `${errorId} ${hintId}` : hintId}
            onBlur={() => setLeft(true)}
            onChange={(e) => onChange({ companyUrl: e.target.value })} />
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => { if (isHttpUrl(url)) void run(); }}
            disabled={disabled || !isHttpUrl(url)} busy={running} busyLabel="Researching…" icon={<Sparkles size={13} aria-hidden />}>
            Research company
          </Button>
        </div>
        {urlBad && <p id={errorId} className="mt-1 text-xs text-red-700 dark:text-red-400">Must start with http:// or https://</p>}
        <p id={hintId} className="hint mt-1" role={running ? 'status' : undefined}>
          {running
            ? 'Reading the website — this can take up to a minute.'
            : 'Research company reads the public website and writes a summary (up to a minute).'}
        </p>
      </div>
      <div>
        <label htmlFor={id('company-research')} className="form-label mb-1 block">Company research</label>
        <textarea id={id('company-research')} className="input min-h-[96px] max-h-96 [field-sizing:content]" value={app.companyResearch}
          disabled={disabled || running} maxLength={30000} placeholder="Summary of the company (filled by Research company, editable)"
          onChange={(e) => onChange({ companyResearch: e.target.value })} />
      </div>
    </div>
  );
}
