import { useId } from 'react';
import useSWR from 'swr';
import { FileDown } from 'lucide-react';
import * as api from '../api/endpoints';
import { notify } from '../lib/notify';
import { useAsyncAction } from '../lib/useAsyncAction';
import Spinner from './Spinner';
import { useConfirmDialog } from './useConfirmDialog';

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
  // Resume prompts: the deployment's limit (GET /resume/limits), shared by every field; 30,000 until it loads.
  const { data: limits } = useSWR(kind === 'resume' ? 'resume-limits' : null, api.getResumeLimits, {
    revalidateOnFocus: false,
  });
  const MAX = (kind === 'resume' && limits?.promptMaxChars) || DEFAULT_MAX;
  // Self-labelling so every caller (Shared prompts, AccountEdit) gets a linked label + hint.
  const id = useId();
  const [confirm, confirmDialog] = useConfirmDialog();
  // A profile's empty box falls back to the global prompt; at the global level (Shared prompts) there is nothing above it.
  const emptyNote = defaultSource === 'global' ? 'Leave empty to inherit.' : 'Leave empty to use no custom prompt.';

  // Ask first, then run: a question inside the action would keep the button disabled and lose focus on close.
  async function onLoad() {
    if (
      value.trim() &&
      !(await confirm({
        title: 'Replace the text with your global prompt?',
        body: 'What is in this box now is replaced. Nothing is saved until you save the page.',
        confirmLabel: 'Replace',
        tone: 'default',
      }))
    ) {
      return;
    }
    void loadDefault();
  }

  const { run: loadDefault, pending: loadingDefault } = useAsyncAction(
    async () => {
      const { user } = await api.getProfile();
      const text = (kind === 'screening' ? user.screeningPromptBody
        : kind === 'coverLetter' ? user.coverLetterPromptBody
        : user.resumePromptBody) || '';
      if (!text.trim()) {
        notify.warn('No global prompt set yet — add one under Profiles › Shared prompts first.');
        return;
      }
      onChange(text.slice(0, MAX));
    },
    { error: "Couldn't load the global prompt" },
  );

  return (
    <div className={inCard ? 'flex h-full flex-col' : undefined}>
      <div className={`flex items-center justify-between gap-2 ${inCard ? 'mb-3' : 'mb-1'}`}>
        <label htmlFor={id} className={inCard ? 'card-title' : 'form-label'}>
          {label}
        </label>
        <div className="flex items-center gap-2">
          <span id={`${id}-count`} className="text-xs tabular-nums text-muted">
            {value.length.toLocaleString()}/{MAX.toLocaleString()}<span className="sr-only"> characters used</span>
          </span>
          {defaultSource === 'global' && (
            <button
              type="button"
              onClick={() => void onLoad()}
              disabled={loadingDefault}
              aria-busy={loadingDefault || undefined}
              className="link-inline text-xs disabled:cursor-progress disabled:opacity-60"
            >
              {loadingDefault ? <Spinner size="xs" /> : <FileDown className="h-3 w-3" aria-hidden />}
              {loadingDefault ? 'Loading…' : 'Load global'}
            </button>
          )}
        </div>
      </div>
      {/* Outside a card the box grows with the prompt (where field-sizing is supported), up to most of the screen. */}
      <textarea
        id={id}
        aria-describedby={`${id}-hint ${id}-count`}
        className={`input w-full text-sm ${inCard ? 'min-h-[18rem] flex-1 resize-none' : 'min-h-[12rem] [field-sizing:content] max-h-[70dvh]'}`}
        rows={12}
        value={value}
        maxLength={MAX}
        onChange={(e) => onChange(e.target.value)}
        placeholder={emptyNote}
      />
      <p id={`${id}-hint`} className="mt-1 text-xs text-muted">
        {hint}<span className="sr-only"> {emptyNote}</span>
      </p>
      {confirmDialog}
    </div>
  );
}
