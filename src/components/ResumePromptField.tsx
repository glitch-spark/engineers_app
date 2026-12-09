import { useId, useState } from 'react';
import useSWR from 'swr';
import { Loader2, FileDown } from 'lucide-react';
import * as api from '../api/endpoints';
import { notify } from '../lib/notify';

/** Screening and cover-letter prompts; resume prompts use the backend's RESUME_PROMPT_MAX_CHARS. */
const DEFAULT_MAX = 30000;

/**
 * Editable prompt field for resume or screening prompts. Empty = inherit
 * (account inherits user-level; user-level empty = no content guidance is
 * added to the LLM call).
 *
 * `defaultSource`:
 *   - 'none' (default, Shared prompts page): no Load button.
 *   - 'global' (profile page): Load button fetches the user-level global
 *     prompt for this field.
 */
export default function ResumePromptField({
  value,
  onChange,
  label,
  hint,
  kind = 'resume',
  inCard = false,
  defaultSource = 'none',
}: {
  value: string;
  onChange: (v: string) => void;
  label: string;
  hint: string;
  kind?: 'resume' | 'screening' | 'coverLetter';
  /** Inside a card: a bold header like the card's siblings, and the text box fills the card's height. */
  inCard?: boolean;
  defaultSource?: 'none' | 'global';
}) {
  const [loadingDefault, setLoadingDefault] = useState(false);
  // Resume prompts: the deployment's limit (GET /resume/limits), shared by every field; 30,000 until it loads.
  const { data: limits } = useSWR(kind === 'resume' ? 'resume-limits' : null, api.getResumeLimits, {
    revalidateOnFocus: false,
  });
  const MAX = (kind === 'resume' && limits?.promptMaxChars) || DEFAULT_MAX;
  // Self-labelling so every caller (Shared prompts, AccountEdit) gets a linked label + hint.
  const id = useId();

  async function loadDefault() {
    if (value.trim() && !window.confirm('Replace the current text with your global prompt?')) {
      return;
    }
    setLoadingDefault(true);
    try {
      const { user } = await api.getProfile();
      const text = (kind === 'screening' ? user.screeningPromptBody
        : kind === 'coverLetter' ? user.coverLetterPromptBody
        : user.resumePromptBody) || '';
      if (!text.trim()) {
        notify.warn('No global prompt set yet — add one under Profiles › Shared prompts first.');
        return;
      }
      onChange(text.slice(0, MAX));
    } catch (err) {
      notify.error(err, 'Failed to load global prompt');
    } finally {
      setLoadingDefault(false);
    }
  }

  return (
    <div className={inCard ? 'flex h-full flex-col' : undefined}>
      <div className={`flex items-center justify-between ${inCard ? 'mb-3' : 'mb-1'}`}>
        <label
          htmlFor={id}
          className={inCard ? 'block text-sm font-semibold text-zinc-900 dark:text-zinc-50' : 'block text-xs font-medium text-muted'}
        >
          {label}
        </label>
        <div className="flex items-center gap-2">
          <span id={`${id}-count`} className="text-[11px] text-faint">
            {value.length.toLocaleString()}/{MAX.toLocaleString()}<span className="sr-only"> characters used</span>
          </span>
          {defaultSource === 'global' && (
            <button
              type="button"
              onClick={loadDefault}
              disabled={loadingDefault}
              className="link-inline text-[11px] disabled:opacity-50"
            >
              {loadingDefault ? <Loader2 size={11} className="animate-spin" aria-hidden /> : <FileDown size={11} aria-hidden />}
              Load global
            </button>
          )}
        </div>
      </div>
      <textarea
        id={id}
        aria-describedby={`${id}-hint ${id}-count`}
        className={`input w-full text-sm ${inCard ? 'min-h-[18rem] flex-1 resize-none' : ''}`}
        rows={12}
        value={value}
        maxLength={MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder="Leave empty to inherit."
      />
      <p id={`${id}-hint`} className="text-xs text-faint mt-1">
        {hint}<span className="sr-only"> Leave empty to inherit.</span>
      </p>
    </div>
  );
}
