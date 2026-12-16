import { useRef, useState } from 'react';
import useSWR from 'swr';
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import Button from '../Button';
import Spinner from '../Spinner';
import { InlineError } from '../states';
import { useAsyncAction } from '../../lib/useAsyncAction';
import {
  DIMENSION_LABELS, DIMENSION_ORDER, TONE_BADGE, isPending, scoreTone,
} from '../../lib/evaluationView';
import type { EvaluationDelivery, EvaluationQuestionReview, RoundEvaluation } from '../../api/endpoints';

const TONE_LABEL = { good: 'Strong', ok: 'Mixed', weak: 'Needs work' } as const;

function List({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div>
      <h4 className="form-label">{title}</h4>
      <ul className="list-disc space-y-1 pl-5 text-sm text-body">
        {items.map((t, i) => <li key={i} className="whitespace-pre-wrap">{t}</li>)}
      </ul>
    </div>
  );
}

function QuestionReview({ q }: { q: EvaluationQuestionReview }) {
  const [open, setOpen] = useState(false);
  return (
    <li className="rounded-lg border border-zinc-200 dark:border-zinc-800">
      <button type="button" className="flex w-full items-start gap-2 px-3 py-2 text-left text-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} className="mt-0.5 shrink-0" aria-hidden /> : <ChevronRight size={14} className="mt-0.5 shrink-0" aria-hidden />}
        <span className="min-w-0 flex-1 font-medium text-strong">{q.ref ? `${q.ref}. ` : ''}{q.question}</span>
        {q.score != null && <span className={`badge ${TONE_BADGE[scoreTone(q.score)]}`}>{q.score}</span>}
      </button>
      {open && (
        <div className="space-y-2 border-t border-zinc-200 px-3 py-2 text-sm text-body dark:border-zinc-800">
          {q.whatHappened && <p className="whitespace-pre-wrap"><span className="font-medium text-strong">What happened: </span>{q.whatHappened}</p>}
          {q.said && <p className="whitespace-pre-wrap"><span className="font-medium text-strong">Said: </span>{q.said}</p>}
          {q.better && <p className="whitespace-pre-wrap"><span className="font-medium text-strong">Better: </span>{q.better}</p>}
          {!!q.missed?.length && (
            <div>
              <span className="font-medium text-strong">Missed</span>
              <ul className="list-disc pl-5">{q.missed.map((m, i) => <li key={i}>{m}</li>)}</ul>
            </div>
          )}
          {!!q.unverifiedQuotes?.length && <p className="text-xs text-muted">Unverified quotes: {q.unverifiedQuotes.join('; ')}</p>}
        </div>
      )}
    </li>
  );
}

function Delivery({ d }: { d: Partial<EvaluationDelivery> }) {
  if (d.candidateWords == null) return null;
  const n = (v: number | null | undefined, unit = '') => (v == null ? 'n/a' : `${v}${unit}`);
  const cells: [string, string][] = [
    ['Talk share', d.talkShare != null ? `${Math.round(d.talkShare * 100)}%` : 'n/a'],
    ['Answers', n(d.answers)],
    ['Median answer', n(d.medianAnswerWords, ' words')],
    ['Longest answer', n(d.longestAnswerWords, ' words')],
    ['Median delay', n(d.medianResponseSeconds, ' s')],
    ['Slow responses', n(d.slowResponses)],
    ['Fillers /100 words', n(d.fillerPer100Words)],
    ['Interruptions', n(d.interruptions)],
  ];
  return (
    <div>
      <h4 className="form-label">Delivery</h4>
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {cells.map(([k, v]) => (
          <div key={k} className="rounded-lg bg-zinc-50 px-2 py-1.5 dark:bg-zinc-900/60">
            <dt className="text-micro text-muted">{k}</dt>
            <dd className="text-sm font-medium tabular-nums text-strong">{v}</dd>
          </div>
        ))}
      </dl>
      {!!d.topFillers?.length && (
        <p className="mt-1 text-xs text-muted">Top fillers: {d.topFillers.map((f) => `${f.word} x${f.count}`).join(', ')}</p>
      )}
    </div>
  );
}

function Ready({ ev }: { ev: RoundEvaluation }) {
  const dims = DIMENSION_ORDER.filter((k) => ev.scores[k] != null);
  return (
    <div className="space-y-4">
      {ev.score != null && (
        <div className="flex items-center gap-3">
          <span className="text-3xl font-semibold tabular-nums text-strong">{ev.score}</span>
          <span className={`badge ${TONE_BADGE[scoreTone(ev.score)]}`}>{TONE_LABEL[scoreTone(ev.score)]}</span>
        </div>
      )}
      {ev.summary && <p className="whitespace-pre-wrap text-sm text-body">{ev.summary}</p>}
      {ev.process.mismatch && ev.process.note && (
        <p className="banner-warning px-3 py-2 text-xs">
          Scheduled {ev.process.scheduled || 'round'} vs observed {ev.process.observed || 'round'}: {ev.process.note}
        </p>
      )}
      {dims.length > 0 && (
        <ul className="space-y-1.5">
          {dims.map((k) => (
            <li key={k} className="text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-strong">{DIMENSION_LABELS[k]}</span>
                <span className={`badge ${TONE_BADGE[scoreTone(ev.scores[k])]}`}>{ev.scores[k]}</span>
              </div>
              {ev.scoreNotes[k] && <p className="text-xs text-muted">{ev.scoreNotes[k]}</p>}
            </li>
          ))}
        </ul>
      )}
      <List title="Strengths" items={ev.strengths} />
      <List title="Weaknesses" items={ev.weaknesses} />
      {ev.improvements.length > 0 && (
        <div>
          <h4 className="form-label">Improvements</h4>
          <ul className="space-y-2 text-sm text-body">
            {ev.improvements.map((im, i) => (
              <li key={i}>
                <p className="font-medium text-strong">{im.point}</p>
                {im.why && <p className="whitespace-pre-wrap">{im.why}</p>}
              </li>
            ))}
          </ul>
        </div>
      )}
      {ev.questionReviews.length > 0 && (
        <div>
          <h4 className="form-label">Question reviews</h4>
          <ul className="space-y-1.5">{ev.questionReviews.map((q, i) => <QuestionReview key={`${q.ref ?? ''}${i}`} q={q} />)}</ul>
        </div>
      )}
      <Delivery d={ev.delivery} />
    </div>
  );
}

/** A round's AI evaluation. Renders nothing when the server hides it (404). */
export default function EvaluationCard({
  interviewId, roundId, canRegenerate, canEvaluate,
}: {
  interviewId: string;
  roundId: string;
  canRegenerate: boolean;
  /** The round has a transcript or is completed, so "Not evaluated yet" can offer Evaluate. */
  canEvaluate: boolean;
}) {
  const errored = useRef(false);
  const { data, error, isValidating, mutate } = useSWR(
    ['round-evaluation', interviewId, roundId] as const,
    () => api.getRoundEvaluation(interviewId, roundId),
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
      onError: () => { errored.current = true; },
      onSuccess: () => { errored.current = false; },
      refreshInterval: (latest) => (isPending(latest?.evaluation) && !errored.current ? 4000 : 0),
    },
  );
  // Starting it is one POST (then the card polls): busy and one request per click.
  const { run, pending: starting } = useAsyncAction(
    async () => {
      errored.current = false;
      const res = await api.regenerateEvaluation(interviewId, roundId);
      await mutate(res, { revalidate: false });
    },
    { error: 'Failed to start the evaluation' },
  );
  if (error instanceof ApiError && error.status === 404) return null;
  if (!data && !error) return null;
  const ev = data?.evaluation ?? null;
  const pending = isPending(ev);
  if (!ev && !error && !(canRegenerate && canEvaluate)) return null;

  const action = (label: string) => (
    <Button variant="outline" size="sm" disabled={pending} busy={starting} busyLabel="Starting…" icon={<RefreshCw size={13} aria-hidden />}
      onClick={() => void run()}>
      {label}
    </Button>
  );

  return (
    <section className="mt-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800" aria-label="Round evaluation">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="card-title">Evaluation</h3>
        {ev?.status === 'ready' && canRegenerate && action('Regenerate')}
      </div>
      {error && !ev && (
        <InlineError title="Couldn't load the evaluation" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      )}
      {!error && !ev && (
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm text-muted">Not evaluated yet</p>
          {canRegenerate && canEvaluate && action('Evaluate')}
        </div>
      )}
      {/* A failed check stops polling (no endless spinner): say so and let Retry pick it up again. */}
      {ev && pending && error && (
        <InlineError title="Couldn't check the evaluation's progress" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      )}
      {ev && pending && !error && (
        <p className="flex items-center gap-2 text-sm text-muted" role="status">
          <Spinner size="sm" className="text-sky-600 dark:text-sky-400" /> Evaluating…
        </p>
      )}
      {ev?.status === 'failed' && (
        <div className="flex items-center justify-between gap-2">
          <p className="break-words text-sm text-red-700 dark:text-red-400">{ev.errorMessage || 'The evaluation failed.'}</p>
          {canRegenerate && action('Retry')}
        </div>
      )}
      {ev?.status === 'ready' && <Ready ev={ev} />}
    </section>
  );
}
