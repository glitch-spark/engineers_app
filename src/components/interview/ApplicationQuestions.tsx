import { useCallback, useEffect, useId, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, Copy, Download, MessageSquareText, PenLine, RefreshCw, Settings } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { ResumeJob, ScreeningPair } from '../../api/endpoints';
import Button from '../Button';
import ModelSelect from '../ModelSelect';
import type { ModelChoice } from '../../lib/useModelChoice';
import { useModelChoice } from '../../lib/useModelChoice';
import { formatDateTime } from '../../lib/dates';
import { notify } from '../../lib/notify';
import { saveCoverLetter } from '../../lib/coverLetterFile';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { numberQuestions, parseQuestions } from '../../lib/splitQuestions';

function shortModelName(model?: string | null): string {
  if (!model) return '';
  const slash = model.lastIndexOf('/');
  return slash >= 0 ? model.slice(slash + 1) : model;
}

export function LlmProviderBadge({
  provider,
  model,
  fallbackUsed,
}: {
  provider?: api.LlmProvider | null;
  model?: string | null;
  fallbackUsed?: boolean | null;
}) {
  if (!provider) {
    return <span className="text-xs text-faint">—</span>;
  }

  const short = shortModelName(model);
  const baseLabel = provider === 'free' ? 'Free' : provider === 'anthropic' ? 'Anthropic' : 'OpenAI';
  const providerLabel = provider !== 'free' && fallbackUsed ? `${baseLabel} (fallback)` : baseLabel;
  const badgeClass =
    provider === 'free'
      ? 'badge-info'
      : fallbackUsed
        ? 'badge-warning'
        : 'badge-neutral';

  return (
    <div className="flex flex-col items-start gap-0.5" title={model || providerLabel}>
      <span className={badgeClass}>{providerLabel}</span>
      {short && (
        <span className="max-w-[140px] truncate reveal-on-focus font-mono text-micro text-muted">
          {short}
        </span>
      )}
    </div>
  );
}

/** The three most-used actions (write the letter, copy it, answer the questions): the blue accent button, a larger target. */
const PRIMARY = 'min-h-[40px] px-4 shadow-sm';

/** Puts text on the clipboard; true when it worked (the caller then shows "Copied"). */
async function copy(text: string, done: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    notify.success(done);
    return true;
  } catch {
    notify.error(null, "Couldn't copy. Allow this site to use the clipboard, then try again.");
    return false;
  }
}

/** "Copied" for a moment after a successful copy: `flash()` starts it. One flag per button or block. */
function useCopied(ms = 1600): [boolean, () => void] {
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const flash = useCallback(() => {
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), ms);
  }, [ms]);
  return [copied, flash];
}

/**
 * Text that copies when pressed: click anywhere on it. A selection made inside it (dragging over part of the text)
 * is left alone, so part of it can still be copied by hand. The visually hidden button is the keyboard and
 * screen-reader way in ("Copy answer 2"); its click reaches the block's handler, so it copies once.
 */
function CopyBlock({ text, label, done, className = '', children }: {
  text: string;
  /** What the hidden button names: "Copy <label>". */
  label: string;
  /** The toast. */
  done: string;
  className?: string;
  children: ReactNode;
}) {
  const block = useRef<HTMLDivElement>(null);
  const [copied, flash] = useCopied();
  async function press(e: ReactMouseEvent) {
    const sel = window.getSelection();
    const viaButton = !!(e.target as HTMLElement).closest('button');
    // Text selected inside (or across) this block: the click that ends a drag-select must not replace it with a copy.
    const selecting = !!sel && !sel.isCollapsed && sel.rangeCount > 0 && !!block.current && sel.getRangeAt(0).intersectsNode(block.current);
    if (selecting && !viaButton) return;
    if (await copy(text, done)) flash();
  }
  return (
    <div ref={block} onClick={(e) => void press(e)}
      className={`group relative cursor-pointer rounded-xl border p-3 text-sm leading-relaxed text-body transition-colors focus-within:ring-2 focus-within:ring-sky-600 dark:focus-within:ring-sky-400 ${
        copied
          ? 'border-emerald-500 bg-emerald-50 dark:border-emerald-600 dark:bg-emerald-950/30'
          : 'border-zinc-200 bg-zinc-50 hover:border-sky-400 hover:bg-sky-50/60 dark:border-zinc-800 dark:bg-zinc-900/60 dark:hover:border-sky-600 dark:hover:bg-sky-950/30'
      } ${className}`}>
      {children}
      <span aria-hidden className={`pointer-events-none absolute right-2 top-2 rounded-md px-1.5 py-0.5 text-micro font-semibold shadow-sm ${
        copied
          ? 'bg-emerald-600 text-white'
          : 'bg-white text-sky-700 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 dark:bg-zinc-900 dark:text-sky-300'
      }`}>
        {copied ? 'Copied ✓' : 'Click to copy'}
      </span>
      {/* For keyboard users: hidden until focused, then shown in the corner (not-sr-only drops the padding: put it back). */}
      <button type="button" aria-label={`Copy ${label}`}
        className="btn-outline btn-sm sr-only focus:not-sr-only focus:absolute focus:bottom-2 focus:right-2 focus:px-2 focus:py-1">
        Copy
      </button>
    </div>
  );
}

/**
 * A row of actions with the model they will use at its right: the name as plain text and a settings button that folds
 * the provider and model selects open and closed. Models are rarely switched, so the selects start closed every time;
 * the model itself is the last one picked (see `useModelChoice`), so it is picked once, not on every card.
 */
function ActionRow({ what, label, choice, disabled, children }: {
  /** "cover letter" / "answer": names the settings button. */
  what: string;
  /** The select's label ("Write with"). */
  label: string;
  choice: ModelChoice;
  disabled: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const name = (choice.options.find((o) => o.id === choice.value)?.label ?? '').replace(/^Claude /, '');
  const canPick = choice.loading || choice.options.length > 0;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <span className="ml-auto inline-flex items-center gap-1 text-sm text-muted">
          <span title={`${what} model`}>{name || (choice.loading ? '' : 'Default model')}</span>
          {canPick && (
            <button type="button" className={`btn-icon ${open ? 'bg-zinc-100 text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100' : ''}`}
              aria-label={`${what.charAt(0).toUpperCase()}${what.slice(1)} model settings`} aria-expanded={open} aria-controls={panelId} onClick={() => setOpen((v) => !v)}>
              <Settings size={16} aria-hidden />
            </button>
          )}
        </span>
      </div>
      {open && (
        <div id={panelId} className="rounded-xl border border-zinc-200 bg-zinc-50 p-3 dark:border-zinc-700 dark:bg-zinc-900/60">
          <ModelSelect label={label} choice={choice} disabled={disabled} />
        </div>
      )}
    </div>
  );
}

/** Decode leftover \\n / \\t escape sequences in plain answer text. */
function decodeAnswerEscapes(text: string): string {
  if (!text.includes('\\')) return text;
  return text.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\r/g, '\r');
}

/**
 * Normalize legacy/bad stores where one or more answers are still a stringified
 * {"answers":[...]} or {"answer":"..."} dump. Redistributes a full answers
 * array stuffed into pair 0 across all pairs when later answers are empty.
 */
function normalizeScreeningPairs(pairs: ScreeningPair[]): ScreeningPair[] {
  if (pairs.length === 0) return pairs;

  const extracted = tryExtractAnswersArray(pairs[0]?.answer || '');
  if (extracted && extracted.length > 0) {
    const restEmpty = pairs.slice(1).every((p) => !(p.answer || '').trim());
    const enough = extracted.length >= pairs.length;
    if (restEmpty || enough) {
      return pairs.map((p, i) => ({
        question: p.question,
        answer: unwrapScreeningAnswer(extracted[i] ?? '', i),
      }));
    }
  }

  return pairs.map((p, i) => ({
    question: p.question,
    answer: unwrapScreeningAnswer(p.answer, i),
  }));
}

/** If raw is (or contains) {"answers":[...]}, return the string list. */
function tryExtractAnswersArray(raw: string): string[] | null {
  const text = (raw || '').trim();
  if (!text) return null;

  const tryObj = (obj: unknown): string[] | null => {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return null;
    const ans = (obj as Record<string, unknown>).answers;
    if (!Array.isArray(ans) || ans.length === 0) return null;
    // Nested full payload stuffed into answers[0].
    if (ans.length === 1 && typeof ans[0] === 'string') {
      const nested = tryExtractAnswersArray(ans[0]);
      if (nested && nested.length > 1) return nested;
    }
    return ans.map((a) => {
      if (typeof a === 'string') return a;
      if (a && typeof a === 'object' && typeof (a as { answer?: unknown }).answer === 'string') {
        return (a as { answer: string }).answer;
      }
      return String(a ?? '');
    });
  };

  if (text.startsWith('{') && text.endsWith('}')) {
    try {
      const parsed = JSON.parse(text) as unknown;
      const fromObj = tryObj(parsed);
      if (fromObj) return fromObj;
      if (typeof parsed === 'string') return tryExtractAnswersArray(parsed);
    } catch {
      /* fall through */
    }
  }

  // Double-encoded JSON string: "\"{...}\""
  if (text.startsWith('"') && text.endsWith('"')) {
    try {
      const inner = JSON.parse(text) as unknown;
      if (typeof inner === 'string') return tryExtractAnswersArray(inner);
    } catch {
      /* fall through */
    }
  }

  return null;
}

/** Unwrap legacy/bad stores where the answer is a stringified object. */
function unwrapScreeningAnswer(raw: string, index = 0): string {
  const text = (raw || '').trim();
  if (!text) return '';

  const fromAnswers = tryExtractAnswersArray(text);
  if (fromAnswers && fromAnswers.length > 0) {
    const picked = fromAnswers[Math.min(index, fromAnswers.length - 1)] ?? '';
    // Avoid infinite recursion when the element is still a wrapper.
    if (picked !== text && (picked.startsWith('{') || picked.startsWith('"'))) {
      return unwrapScreeningAnswer(picked, index);
    }
    return decodeAnswerEscapes(picked);
  }

  if (!(text.startsWith('{') && text.endsWith('}'))) {
    return decodeAnswerEscapes(text);
  }

  try {
    const parsed = JSON.parse(text) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && typeof parsed.answer === 'string') {
      return decodeAnswerEscapes(parsed.answer);
    }
  } catch {
    /* continue — often Python-style single-quoted dicts */
  }

  const keyMatch = text.match(/['"]answer['"]\s*:\s*/);
  if (!keyMatch || keyMatch.index == null) return decodeAnswerEscapes(text);
  const rest = text.slice(keyMatch.index + keyMatch[0].length);
  const quote = rest[0];
  if (quote !== "'" && quote !== '"') return decodeAnswerEscapes(text);

  let i = 1;
  let out = '';
  while (i < rest.length) {
    const ch = rest[i];
    if (ch === '\\' && i + 1 < rest.length) {
      const next = rest[i + 1];
      out += next === 'n' ? '\n' : next === 't' ? '\t' : next === 'r' ? '\r' : next;
      i += 2;
      continue;
    }
    if (ch === quote) {
      const after = rest.slice(i + 1).trimStart();
      if (after.startsWith(',') || after.startsWith('}')) return out;
    }
    out += ch;
    i += 1;
  }
  return decodeAnswerEscapes(text);
}

/**
 * Cover letter for one tailored resume, written only when its button is pressed. Before: one big "Write cover letter".
 * After: "Copy cover letter" (and Regenerate) over a folded letter: people copy it without reading it again, so the text
 * opens only on request, and clicking the opened text copies it too.
 */
export function CoverLetterSection({ job, onChanged, showProvider = false }: {
  job: ResumeJob; onChanged: () => void;
  /** "Written by <provider badge>" under the opened letter (the Generated page). */
  showProvider?: boolean;
}) {
  const titleId = useId();
  const coverLetterModel = useModelChoice('cover_letter');
  const [regenerating, setRegenerating] = useState(false);
  const [open, setOpen] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [copied, flash] = useCopied();
  const coverLetterHistory = job.coverLetterHistory ?? [];
  const text = job.coverLetterText || '';
  // Saved next to the resume (<folder>/<Profile>/<Company>/Cover letter.*). A browser download shows in the browser's
  // own downloads and a cancelled folder picker meant "never mind": neither gets a toast.
  const saveAs = async (format: 'txt' | 'pdf') => {
    const r = await saveCoverLetter(job, text, format);
    if (r.mode === 'folder') notify.success(`Saved to ${r.path}`);
  };
  const txt = useAsyncAction(() => saveAs('txt'), { error: "Couldn't save the cover letter" });
  const pdf = useAsyncAction(() => saveAs('pdf'), { error: "Couldn't save the cover letter" });
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;

  async function write() {
    setRegenerating(true);
    try {
      // '' (model list unavailable) is omitted so the server picks its default.
      await api.regenerateCoverLetter(job._id, { model: coverLetterModel.value || undefined });
      notify.success('Cover letter written');
      onChanged();
    } catch (err) {
      notify.error(err, 'Cover letter generation failed');
      // A request that timed out client-side may still have saved on the server: refresh so it shows.
      onChanged();
    } finally {
      setRegenerating(false);
    }
  }

  if (!text && job.status !== 'completed') return null;
  const letterId = `${titleId}-letter`;
  return (
    <section className="space-y-2">
      <ActionRow what="cover letter" label={text ? 'Regenerate with' : 'Write with'} choice={coverLetterModel} disabled={regenerating}>
        {text ? (
          <>
            {/* Not while a new letter is being written: it would copy the old one. */}
            <Button variant="accent" className={PRIMARY} disabled={regenerating} icon={copied ? <Check className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
              onClick={() => void copy(text, 'Cover letter copied').then((ok) => { if (ok) flash(); })}>
              {copied ? 'Copied' : 'Copy cover letter'}
            </Button>
            <Button variant="outline" size="sm" busy={regenerating} busyLabel="Writing…" icon={<RefreshCw className="h-3.5 w-3.5" aria-hidden />} onClick={() => void write()}>
              Regenerate
            </Button>
            {/* Not while a new letter is being written: they would save the old one. */}
            <Button variant="outline" size="sm" disabled={regenerating} busy={txt.pending} busyLabel="Saving .txt…" icon={<Download className="h-3.5 w-3.5" aria-hidden />} onClick={() => void txt.run()}>
              Download .txt
            </Button>
            <Button variant="outline" size="sm" disabled={regenerating} busy={pdf.pending} busyLabel="Saving .pdf…" icon={<Download className="h-3.5 w-3.5" aria-hidden />} onClick={() => void pdf.run()}>
              Download .pdf
            </Button>
          </>
        ) : (
          <Button variant="accent" className={PRIMARY} busy={regenerating} busyLabel="Writing…" icon={<PenLine className="h-4 w-4" aria-hidden />} onClick={() => void write()}>
            Write cover letter
          </Button>
        )}
      </ActionRow>
      {job.coverLetterLlmFallbackReason && (
        <p className="text-sm text-amber-800 dark:text-amber-300">Written by a fallback model: {job.coverLetterLlmFallbackReason}</p>
      )}
      {text && (
        <>
          <button type="button" className="inline-flex items-center gap-1 rounded-md py-0.5 text-sm font-medium text-muted hover:text-strong"
            aria-expanded={open} aria-controls={letterId} onClick={() => setOpen((v) => !v)}>
            {open ? <ChevronDown className="h-4 w-4" aria-hidden /> : <ChevronRight className="h-4 w-4" aria-hidden />}
            {open ? 'Hide' : 'Show'} cover letter <span className="font-normal">· {words} {words === 1 ? 'word' : 'words'}</span>
          </button>
          {open && (
            <div id={letterId} className="space-y-2">
              <CopyBlock text={text} label="cover letter" done="Cover letter copied">
                <pre className="whitespace-pre-wrap font-sans">{text}</pre>
              </CopyBlock>
              {showProvider && job.coverLetterLlmProvider && (
                <div className="flex items-center gap-2">
                  <span className="text-sm text-muted">Written by</span>
                  <LlmProviderBadge provider={job.coverLetterLlmProvider} model={job.coverLetterLlmModel} fallbackUsed={job.coverLetterLlmFallbackUsed} />
                </div>
              )}
              {coverLetterHistory.length > 0 && (
                <div className="space-y-2">
                  <button type="button" onClick={() => setHistoryOpen((v) => !v)} className="link text-sm" aria-expanded={historyOpen} aria-controls={`${titleId}-cover-history`}>
                    {historyOpen ? 'Hide' : 'Show'} previous versions ({coverLetterHistory.length})
                  </button>
                  {historyOpen && (
                    <ul id={`${titleId}-cover-history`} className="space-y-2">
                      {coverLetterHistory.map((v, i) => (
                        <li key={`${v.createdAt}-${i}`}>
                          <CopyBlock text={v.text} label={`previous version ${i + 1}`} done="Cover letter copied">
                            <div className="mb-1.5 flex items-center justify-between gap-2 pr-24 text-sm text-muted">
                              <span className="truncate" title={v.model}>{v.model || v.provider}</span>
                              <span className="whitespace-nowrap">{formatDateTime(v.createdAt)}</span>
                            </div>
                            <pre className="whitespace-pre-wrap break-words font-sans text-sm leading-relaxed">{v.text}</pre>
                          </CopyBlock>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </section>
  );
}

/** Question and answer blocks, as "Copy all answers" copies them. */
export const answersText = (pairs: ScreeningPair[]) => normalizeScreeningPairs(pairs).map((p) => `${p.question}\n${p.answer}`).join('\n\n');

/**
 * The saved screening answers of one tailored resume, each under its question; nothing until there are answers.
 * Pressing an answer's block copies that answer (not its question). `headingLevel` fits the "Answers" heading under
 * the surrounding ones (the job panel's cards use h4/h5).
 */
export function AnswersSection({ job, headingLevel = 3 }: { job: ResumeJob; headingLevel?: 3 | 4 | 5 | 6 }) {
  const pairs = normalizeScreeningPairs(job.screeningPairs || []);
  if (!pairs.length) return null;
  const Heading = `h${headingLevel}` as const;
  return (
    <section className="space-y-2">
      <div className="flex items-baseline justify-between gap-2">
        <Heading className="text-sm font-semibold text-strong">Answers ({pairs.length})</Heading>
        <button type="button" className="link text-sm"
          onClick={() => void copy(answersText(pairs), 'All answers copied')}>
          Copy all answers
        </button>
      </div>
      <p className="text-sm text-muted">Click an answer to copy it.</p>
      <ol aria-label="Answers" className="space-y-2">
        {pairs.map((p, i) => (
          <li key={i}>
            <CopyBlock text={p.answer} label={`answer ${i + 1}`} done="Answer copied" className="space-y-1">
              <p className="whitespace-pre-wrap break-words text-sm font-semibold text-strong">{p.question}</p>
              <p className="whitespace-pre-wrap break-words text-sm leading-relaxed text-body">{p.answer}</p>
            </CopyBlock>
          </li>
        ))}
      </ol>
    </section>
  );
}

const MAX_QUESTIONS = 10; // per request (the ask endpoint's limit)

/**
 * Paste an application's questions all at once: they're split (numbered, bulleted or one per line) and listed to
 * check, then answered in one request when "Answer N questions" is pressed.
 */
export function AskForm({ job, onChanged, onDirty }: {
  job: ResumeJob; onChanged: () => void;
  /** Pasted questions not sent yet (the page's unsaved-changes guard). */
  onDirty?: (dirty: boolean) => void;
}) {
  const titleId = useId();
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const screeningModel = useModelChoice('screening');
  const { questions, ignored } = parseQuestions(text);
  // Questions being answered are already on the server, which saves the answers to this resume even if the panel
  // closes or the person goes to another page, so only questions not sent yet count as unsaved work.
  const unsent = !!text.trim() && !asking;
  useEffect(() => { onDirty?.(unsent); }, [unsent, onDirty]);
  useEffect(() => () => onDirty?.(false), [onDirty]);
  const n = questions.length;
  const s = n === 1 ? '' : 's';

  async function ask() {
    if (asking) return;
    setAsking(true);
    // The person may have left by the time this settles, so the messages say which job they belong to.
    const forJob = job.companyName ? ` for ${job.companyName}` : '';
    try {
      // '' (model list unavailable) is omitted so the server picks its default.
      await api.askResumeJobScreening(job._id, questions, screeningModel.value || undefined);
      setText('');
      notify.success(`Answered ${n} question${s}${forJob}`);
      onChanged();
    } catch (err) {
      notify.error(err, `Failed to get answers${forJob}`);
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor={`${titleId}-ask`} className="sr-only">Paste the questions</label>
      {/* Read-only while answering: the box is cleared when the answers arrive, so text typed meanwhile would be lost.
          Grows with what is pasted (field-sizing), between 3 rows and 40% of the window. */}
      <textarea
        id={`${titleId}-ask`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        readOnly={asking}
        rows={3}
        placeholder="Paste the application's questions: one per line, numbered or bulleted. We split them for you."
        className="input w-full text-sm [field-sizing:content] min-h-[4.5rem] max-h-[40dvh]"
      />
      {n > 0 && (
        <ol aria-label="Questions found" className="space-y-1">
          {questions.map((q, i) => (
            <li key={i} className="flex items-start gap-2 text-sm">
              <span className="shrink-0 text-muted">{i + 1}.</span>
              <span className="min-w-0 flex-1 break-words text-body">{q}</span>
              <button type="button" className="shrink-0 px-0.5 leading-none text-muted hover:text-strong disabled:cursor-not-allowed disabled:opacity-50" aria-label={`Remove question ${i + 1}`}
                disabled={asking} onClick={() => setText(numberQuestions(questions.filter((_, j) => j !== i)))}>×</button>
            </li>
          ))}
        </ol>
      )}
      {ignored.length > 0 && <p className="text-sm text-muted">Ignored answer choices: {ignored.join(', ')}. To keep one as a question, number it (e.g. 3. Gender).</p>}
      {n > MAX_QUESTIONS && <p className="text-sm text-amber-700 dark:text-amber-300">Up to {MAX_QUESTIONS} questions at a time: remove some, or answer them in two goes.</p>}
      <ActionRow what="answer" label="Answer with" choice={screeningModel} disabled={asking}>
        <Button variant="accent" className={PRIMARY} busy={asking} busyLabel="Answering…" icon={<MessageSquareText className="h-4 w-4" aria-hidden />}
          onClick={() => void ask()} disabled={n === 0 || n > MAX_QUESTIONS}>
          {n ? `Answer ${n} question${s}` : 'Answer questions'}
        </Button>
      </ActionRow>
    </div>
  );
}

/**
 * Cover letter, the question box and the answers for one tailored resume. Nothing is requested until a button is
 * pressed. The question box and its button come first: they stay put as answers pile up below them.
 */
export default function ApplicationQuestions({ job, onChanged }: { job: ResumeJob; onChanged: () => void }) {
  return (
    <div className="space-y-4">
      <h3 className="text-sm font-semibold text-strong">Cover letter</h3>
      <CoverLetterSection job={job} onChanged={onChanged} />
      <h3 className="text-sm font-semibold text-strong">Application questions</h3>
      <AskForm job={job} onChanged={onChanged} />
      <AnswersSection job={job} />
    </div>
  );
}
