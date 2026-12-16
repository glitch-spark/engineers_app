import { useState } from 'react';
import useSWR from 'swr';
import { ChevronDown, ChevronRight } from 'lucide-react';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import type { LiveSessionReview as Session } from '../../api/endpoints';
import { InlineError } from '../states';

const ORIGIN_LABEL: Record<string, string> = {
  transcript: 'Detected', manual: 'Typed', clipboard: 'Clipboard', screen: 'Screen', followup: 'Follow-up',
};

function SessionView({ s, index }: { s: Session; index: number }) {
  const [open, setOpen] = useState(false);
  const lines = s.transcripts.toSorted((a, b) => a.startTs - b.startTs);
  return (
    <div className="rounded-lg border border-zinc-200 dark:border-zinc-800">
      <button type="button" className="flex w-full items-center gap-2 px-3 py-2 text-left text-sm" aria-expanded={open} onClick={() => setOpen(!open)}>
        {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
        <span className="font-medium text-strong">Session {index + 1}</span>
        <span className="text-xs text-muted">{s.status === 'live' ? 'In progress' : 'Ended'} · {s.questions.length} {s.questions.length === 1 ? 'question' : 'questions'}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-zinc-200 px-3 py-3 dark:border-zinc-800">
          <div>
            <h4 className="form-label">Questions and answers</h4>
            {s.questions.length === 0 ? <p className="text-sm text-muted">No questions stored.</p> : (
              <ul className="space-y-3">
                {s.questions.map((q) => {
                  const answers = s.suggestions.filter((a) => a.questionId === q.id);
                  return (
                    <li key={q.id} className="space-y-1.5">
                      <p className="whitespace-pre-wrap text-sm font-medium text-strong">
                        <span className="badge badge-neutral mr-1.5">{ORIGIN_LABEL[q.origin] ?? q.origin}</span>{q.text}
                      </p>
                      {answers.length === 0 ? <p className="text-xs text-muted">No generated answer stored.</p> : answers.map((a) => (
                        <div key={a.id} className="rounded-lg bg-zinc-50 p-2 dark:bg-zinc-900/60">
                          <div className="mb-1 flex items-center gap-2 text-xs text-muted">
                            <span>Suggested answer</span>
                            {a.pinned && <span className="badge badge-warning">Pinned</span>}
                          </div>
                          <p className="whitespace-pre-wrap text-sm text-body">{a.fullAnswer || '—'}</p>
                        </div>
                      ))}
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <div>
            <h4 className="form-label">Transcript</h4>
            {lines.length === 0 ? <p className="text-sm text-muted">No transcript stored.</p> : (
              <div className="space-y-1">
                {lines.map((l) => (
                  <p key={l.id} className="text-sm leading-relaxed">
                    <span className={l.speaker === 'interviewer'
                      ? 'font-semibold text-amber-800 dark:text-amber-300'
                      : 'font-semibold text-emerald-800 dark:text-emerald-300'}>
                      {l.speaker === 'interviewer' ? 'Interviewer' : 'Candidate'}:
                    </span>{' '}
                    <span className="whitespace-pre-wrap text-body">{l.text}{!l.isFinal && <span className="text-muted"> …</span>}</span>
                  </p>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/** Saved live sessions of a round (transcript, questions, suggested answers). Hidden when there are none. */
export default function LiveSessionReview({ interviewId, roundId }: { interviewId: string; roundId: string }) {
  const [open, setOpen] = useState(false);
  const { data, error, isValidating, mutate } = useSWR(
    ['round-live-sessions', interviewId, roundId] as const,
    () => api.getRoundLiveSessions(interviewId, roundId),
    {
      revalidateOnFocus: false,
      shouldRetryOnError: false,
      // A session still in progress keeps adding questions and transcript: refresh while one is live.
      refreshInterval: (latest) => (latest?.sessions?.some((s) => s.status === 'live') ? 10_000 : 0),
    },
  );
  if (error instanceof ApiError && error.status === 404) return null;
  if (error && !data) {
    // Not hidden as if there were none: a round may have a saved session that failed to load.
    return (
      <InlineError className="mt-2" title="Couldn't load the live sessions" error={error} onRetry={() => void mutate()} retrying={isValidating} />
    );
  }
  const sessions = data?.sessions ?? [];
  if (sessions.length === 0) return null;
  return (
    <section className="mt-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800" aria-label="Live session review">
      <h3 className="card-title">
        <button type="button" className="flex w-full items-center gap-2 text-left" aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? <ChevronDown size={14} aria-hidden /> : <ChevronRight size={14} aria-hidden />}
          <span>Live session</span>
          <span className="text-xs font-normal text-muted">{sessions.length} saved</span>
        </button>
      </h3>
      {open && <div className="mt-2 space-y-2">{sessions.map((s, i) => <SessionView key={s.id} s={s} index={i} />)}</div>}
    </section>
  );
}
