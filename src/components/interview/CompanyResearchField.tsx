import { useState } from 'react';
import { useSWRConfig } from 'swr';
import { Loader2, Sparkles } from 'lucide-react';
import * as api from '../../api/endpoints';
import { notify } from '../../lib/notify';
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
  const [running, setRunning] = useState(false);
  const id = (k: string) => `${idPrefix}-app-${k}`;
  const url = app.companyUrl.trim();
  const urlBad = !!url && !isHttpUrl(url);

  const run = async () => {
    if (running || !isHttpUrl(url)) return;
    setRunning(true);
    try {
      const res = await api.researchCompany(interviewId, url);
      onChange({ companyUrl: res.companyUrl, companyResearch: res.companyResearch });
      onResearched?.(res);
      void mutate((key) => Array.isArray(key) && INTERVIEW_KEYS.includes(key[0]));
      notify.success('Company researched');
    } catch (err) {
      notify.error(err, 'Failed to research the company');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-2">
      <div>
        <label htmlFor={id('company-url')} className="block text-sm font-medium mb-1">Company website</label>
        <div className="flex gap-2">
          <input id={id('company-url')} className="input min-w-0 flex-1" type="url" value={app.companyUrl}
            disabled={disabled || running} placeholder="https://…" maxLength={512} aria-invalid={urlBad || undefined}
            onChange={(e) => onChange({ companyUrl: e.target.value })} />
          <button type="button" className="btn-outline btn-sm shrink-0" onClick={() => void run()}
            disabled={disabled || running || !isHttpUrl(url)}
            title={isHttpUrl(url) ? 'Reads the public website and writes a summary (up to a minute)' : 'Enter an http(s) website first'}>
            {running ? <Loader2 size={13} className="animate-spin" aria-hidden /> : <Sparkles size={13} aria-hidden />}
            {running ? 'Researching…' : 'Research company'}
          </button>
        </div>
        {urlBad && <p className="mt-1 text-xs text-red-700 dark:text-red-400">Must start with http:// or https://</p>}
        {running && <p role="status" className="mt-1 text-xs text-muted">Reading the website — this can take up to a minute.</p>}
      </div>
      <div>
        <label htmlFor={id('company-research')} className="block text-sm font-medium mb-1">Company research</label>
        <textarea id={id('company-research')} className="input min-h-[96px]" value={app.companyResearch}
          disabled={disabled || running} maxLength={30000} placeholder="Summary of the company (filled by Research company, editable)"
          onChange={(e) => onChange({ companyResearch: e.target.value })} />
      </div>
    </div>
  );
}
