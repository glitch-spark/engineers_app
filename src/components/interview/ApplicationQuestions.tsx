import { useId, useState } from 'react';
import { Loader2 } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { ResumeJob, ScreeningPair } from '../../api/endpoints';
import ModelSelect from '../ModelSelect';
import type { ModelChoice } from '../../lib/useModelChoice';
import { useModelChoice } from '../../lib/useModelChoice';
import { notify } from '../../lib/notify';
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
        <span className="max-w-[140px] truncate reveal-on-focus font-mono text-[11px] text-muted">
          {short}
        </span>
      )}
    </div>
  );
}

/** "Claude Opus 5.5 · change": the picked model as small text; "change" reveals the provider and model selects. */
function ModelPick({ label, what, choice, disabled }: { label: string; what: string; choice: ModelChoice; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  if (open) return <ModelSelect label={label} choice={choice} disabled={disabled} />;
  const name = choice.options.find((o) => o.id === choice.value)?.label ?? 'Default model';
  return (
    <p className="text-xs text-muted">
      {name} · <button type="button" className="link text-xs" aria-label={`Change ${what} model`} onClick={() => setOpen(true)}>change</button>
    </p>
  );
}

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    notify.success(done);
  } catch {
    notify.error('Failed to copy');
  }
}

function ScreeningPairsBlock({ pairs }: { pairs: ScreeningPair[] }) {
  return (
    <ol aria-label="Answers" className="space-y-2">
      {pairs.map((p, i) => (
        <li key={i} className="panel p-3 space-y-1">
          <p className="text-sm font-medium text-strong whitespace-pre-wrap">{p.question}</p>
          <p className="text-sm text-body whitespace-pre-wrap leading-relaxed">{p.answer}</p>
          <button type="button" className="link text-xs font-semibold" aria-label={`Copy answer ${i + 1}`} onClick={() => void copy(p.answer, 'Answer copied')}>
            Copy
          </button>
        </li>
      ))}
    </ol>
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

/** Cover letter for one tailored resume: written only when its button is pressed. */
export function CoverLetterSection({ job, onChanged, compact = false }: { job: ResumeJob; onChanged: () => void; compact?: boolean }) {
  const titleId = useId();
  const [coverLetterOpen, setCoverLetterOpen] = useState(false);
  const [coverLetterCopied, setCoverLetterCopied] = useState(false);
  const coverLetterModel = useModelChoice('cover_letter');
  const [regenerating, setRegenerating] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const coverLetterHistory = job.coverLetterHistory ?? [];

  async function copyCoverLetter() {
    const content = job.coverLetterText || '';
    if (!content) return;
    try {
      await navigator.clipboard.writeText(content);
      setCoverLetterCopied(true);
      notify.success('Cover letter copied');
      window.setTimeout(() => setCoverLetterCopied(false), 1200);
    } catch {
      notify.error('Failed to copy');
    }
  }

  async function copyText(content: string) {
    try {
      await navigator.clipboard.writeText(content);
      notify.success('Cover letter copied');
    } catch {
      notify.error('Failed to copy');
    }
  }

  async function regenerateCover() {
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

  return (
    <>
    {(job.coverLetterText || job.status === 'completed') && (
      <section className="space-y-2">
        {job.coverLetterText && compact ? (
        <>
          <pre className="max-h-64 overflow-y-auto whitespace-pre-wrap rounded-xl border border-zinc-200 bg-zinc-50 p-3 text-sm leading-relaxed text-strong dark:border-zinc-800 dark:bg-zinc-900/80">{job.coverLetterText}</pre>
          <button type="button" className="btn-outline btn-sm" onClick={() => void copyCoverLetter()}>{coverLetterCopied ? 'Copied!' : 'Copy cover letter'}</button>
        </>
        ) : job.coverLetterText ? (
        <>
        <button
          type="button"
          onClick={() => setCoverLetterOpen((v) => !v)}
          className="link-inline text-xs text-muted hover:text-sky-600 dark:hover:text-sky-400"
          aria-expanded={coverLetterOpen}
          aria-controls={`${titleId}-cover`}
        >
          <span aria-hidden>{coverLetterOpen ? '▾' : '▸'}</span> Cover letter
        </button>
        <button
          type="button"
          onClick={copyCoverLetter}
          className={
            'panel w-full text-left px-3 py-2.5 cursor-pointer transition-colors ' +
            'hover:bg-zinc-50 dark:hover:bg-zinc-800/60 ' +
            'focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400 ' +
            (coverLetterCopied ? 'ring-1 ring-green-400/60 dark:ring-green-600/50' : '')
          }
          title="Click to copy cover letter"
        >
          <p className="text-sm text-body">
            {coverLetterCopied ? 'Copied!' : 'Click to copy cover letter'}
          </p>
        </button>
        {coverLetterOpen && (
          <pre id={`${titleId}-cover`} className="text-sm text-strong bg-zinc-50 dark:bg-zinc-900/80 border border-zinc-200 dark:border-zinc-800 rounded-xl p-3 whitespace-pre-wrap max-h-48 overflow-y-auto leading-relaxed">
            {job.coverLetterText}
          </pre>
        )}
        </>
        ) : (
          <p className="text-xs text-faint italic">No cover letter yet.</p>
        )}

        {job.coverLetterLlmProvider && (
          <div className="flex items-center gap-2">
            <span className="text-[11px] text-muted">Written by:</span>
            <LlmProviderBadge
              provider={job.coverLetterLlmProvider}
              model={job.coverLetterLlmModel}
              fallbackUsed={job.coverLetterLlmFallbackUsed}
            />
          </div>
        )}
        {job.coverLetterLlmFallbackReason && (
          <p className="text-[11px] text-amber-800 dark:text-amber-300 leading-snug">
            <span className="font-medium">Cover letter fallback:</span> {job.coverLetterLlmFallbackReason}
          </p>
        )}

        {compact
          ? <ModelPick label={job.coverLetterText ? 'Regenerate with' : 'Write with'} what="cover letter" choice={coverLetterModel} disabled={regenerating} />
          : <ModelSelect label={job.coverLetterText ? 'Regenerate with' : 'Write with'} choice={coverLetterModel} disabled={regenerating} />}
        <button type="button" className={compact && !job.coverLetterText ? 'btn-success' : 'btn'} onClick={regenerateCover} disabled={regenerating}>
          {regenerating ? (
            <><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Writing...</>
          ) : job.coverLetterText ? (
            'Regenerate cover letter'
          ) : (
            'Write cover letter'
          )}
        </button>

        {coverLetterHistory.length > 0 && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={() => setHistoryOpen((v) => !v)}
              className="link-inline text-xs text-muted hover:text-sky-600 dark:hover:text-sky-400"
              aria-expanded={historyOpen}
              aria-controls={`${titleId}-cover-history`}
            >
              <span aria-hidden>{historyOpen ? '▾' : '▸'}</span> Previous versions ({coverLetterHistory.length})
            </button>
            {historyOpen && (
              <ul id={`${titleId}-cover-history`} className="space-y-2">
                {coverLetterHistory.map((v, i) => (
                  <li key={`${v.createdAt}-${i}`} className="panel p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span className="font-mono truncate" title={v.model}>{v.model || v.provider}</span>
                      <span className="whitespace-nowrap">{new Date(v.createdAt).toLocaleString()}</span>
                    </div>
                    <pre className="text-xs text-strong whitespace-pre-wrap max-h-40 overflow-y-auto leading-relaxed">{v.text}</pre>
                    <button type="button" className="link-inline text-xs" onClick={() => copyText(v.text)}>
                      Copy
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>
    )}
    </>
  );
}

/** The saved screening answers of one tailored resume, each under its question. */
export function AnswersSection({ job }: { job: ResumeJob }) {
  const pairs = normalizeScreeningPairs(job.screeningPairs || []);
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h3 className="card-title">Answers ({pairs.length})</h3>
        {pairs.length > 0 && (
          <button type="button" className="link text-xs font-semibold"
            onClick={() => void copy(pairs.map((p) => `${p.question}\n${p.answer}`).join('\n\n'), 'All answers copied')}>
            Copy all answers
          </button>
        )}
      </div>
      {pairs.length > 0 ? (
        <ScreeningPairsBlock pairs={pairs} />
      ) : (
        <p className="text-xs text-faint italic">No questions asked yet. Add them below.</p>
      )}
    </section>
  );
}

const MAX_QUESTIONS = 10; // per request (the ask endpoint's limit)

/**
 * Paste an application's questions all at once: they're split (numbered, bulleted or one per line) and listed to
 * check, then answered in one request when "Answer N questions" is pressed.
 */
export function AskForm({ job, onChanged, compact = false }: { job: ResumeJob; onChanged: () => void; compact?: boolean }) {
  const titleId = useId();
  const [text, setText] = useState('');
  const [asking, setAsking] = useState(false);
  const screeningModel = useModelChoice('screening');
  const { questions, ignored } = parseQuestions(text);
  const n = questions.length;
  const s = n === 1 ? '' : 's';

  async function ask() {
    setAsking(true);
    try {
      // '' (model list unavailable) is omitted so the server picks its default.
      await api.askResumeJobScreening(job._id, questions, screeningModel.value || undefined);
      setText('');
      notify.success(`Answered ${n} question${s}`);
      onChanged();
    } catch (err) {
      notify.error(err, 'Failed to get answers');
    } finally {
      setAsking(false);
    }
  }

  return (
    <div className="space-y-2">
      <label htmlFor={`${titleId}-ask`} className="block text-xs font-medium text-muted">Paste the questions</label>
      <textarea
        id={`${titleId}-ask`}
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={4}
        placeholder="Paste all the questions at once — one per line, numbered, bulleted, or copied straight from the application form."
        className="input w-full text-sm"
      />
      <p className="text-xs text-muted">
        {n ? `${n} question${s} found — check them below, remove any that aren’t questions.` : 'Tip: paste several questions at once; we split them for you.'}
      </p>
      {n > 0 && (
        <ol aria-label="Questions found" className="space-y-1.5">
          {questions.map((q, i) => (
            <li key={i} className="flex items-start gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-2 py-1.5 text-[13px] dark:border-zinc-700 dark:bg-zinc-900/60">
              <span className="shrink-0 font-semibold text-muted">{i + 1}.</span>
              <span className="flex-1 text-body">{q}</span>
              <button type="button" className="shrink-0 px-0.5 text-base leading-none text-muted hover:text-strong" aria-label={`Remove question ${i + 1}`}
                onClick={() => setText(numberQuestions(questions.filter((_, j) => j !== i)))}>×</button>
            </li>
          ))}
        </ol>
      )}
      {ignored.length > 0 && <p className="text-xs text-muted">Ignored answer choices: {ignored.join(', ')}. To keep one as a question, number it (e.g. 3. Gender).</p>}
      {n > MAX_QUESTIONS && <p className="text-xs text-amber-700 dark:text-amber-400">Up to {MAX_QUESTIONS} questions at a time: remove some, or answer them in two goes.</p>}
      {compact
        ? <ModelPick label="Answer with" what="answer" choice={screeningModel} disabled={asking} />
        : <ModelSelect label="Answer with" choice={screeningModel} disabled={asking} />}
      <div className="flex justify-end">
        <button type="button" className="btn-success" onClick={() => void ask()} disabled={asking || n === 0 || n > MAX_QUESTIONS}>
          {asking ? <><Loader2 className="w-4 h-4 animate-spin" aria-hidden /> Answering...</> : n ? `Answer ${n} question${s}` : 'Answer questions'}
        </button>
      </div>
    </div>
  );
}

/** Cover letter, answers and the question box for one tailored resume. Nothing is requested until a button is pressed. */
export default function ApplicationQuestions({ job, onChanged }: { job: ResumeJob; onChanged: () => void }) {
  return (
    <div className="space-y-4">
      <CoverLetterSection job={job} onChanged={onChanged} />
      <AnswersSection job={job} />
      <AskForm job={job} onChanged={onChanged} />
    </div>
  );
}
