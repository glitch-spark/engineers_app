import { useEffect, useState } from 'react';
import * as api from '../../api/endpoints';
import ConfirmDialog from '../ConfirmDialog';
import ModelSelect from '../ModelSelect';
import Spinner from '../Spinner';
import { InlineError } from '../states';
import { friendlyMessage } from '../../lib/notify';
import { formatUsd } from '../../lib/modelCost';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { useModelChoice, type ModelChoice } from '../../lib/useModelChoice';

export type TailorResult = Awaited<ReturnType<typeof api.tailorAllJobApplies>>;
type Count = { state: 'loading' } | { state: 'error'; error: unknown } | { state: 'ok'; queued: number; skippedCap: number };

const pickedModel = (c: ModelChoice) => c.options.find((o) => o.id === c.value);
const s = (n: number) => (n === 1 ? '' : 's');

/**
 * Tailor resumes for a run's jobs (the ticked ones with `rowIds`, else every suggested job): pick profiles and models,
 * see the exact count (a dry run), then start. The count must load before Tailor can be pressed; a failed count says
 * so with Retry (never "Nothing to tailor"). The dialog stays open and busy while tailoring starts, and shows a failure.
 */
export default function TailorDialog({
  open,
  runId,
  profiles,
  rowIds,
  maxEmployees,
  needsResume,
  resumeModel,
  onClose,
  onStarted,
}: {
  open: boolean;
  runId: string;
  profiles: { accountId: string; name: string }[];
  /** The selected jobs, or null for every suggested job. */
  rowIds: string[] | null;
  maxEmployees?: number;
  /** Applications that need a tailored resume (in the title when tailoring every job). */
  needsResume?: number;
  resumeModel: ModelChoice;
  onClose: () => void;
  onStarted: (res: TailorResult) => void;
}) {
  // The cover letter's model is shared with the Resume page; the resume's is Job Applies' own (the page's pick).
  const coverLetterModel = useModelChoice('cover_letter');
  const [unticked, setUnticked] = useState<Set<string>>(new Set());
  const [coverLetter, setCoverLetter] = useState(false);
  const [count, setCount] = useState<Count>({ state: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // Every open starts with all profiles ticked and no old error (set while rendering, so the first count uses them).
  const [openedAt, setOpenedAt] = useState(open);
  if (openedAt !== open) {
    setOpenedAt(open);
    if (open) {
      setUnticked(new Set());
      setError(null);
    }
  }
  const accountIds = profiles.map((p) => p.accountId).filter((id) => !unticked.has(id));
  const accountKey = accountIds.join(',');
  const rowKey = rowIds?.join(',') ?? '';

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setCount({ state: 'loading' });
    api
      .tailorAllJobApplies(runId, { accountIds: accountKey ? accountKey.split(',') : [], ...(rowIds && { rowIds }), maxEmployees, dryRun: true })
      .then((res) => !cancelled && setCount({ state: 'ok', queued: res.queued, skippedCap: res.skippedCap }))
      .catch((err: unknown) => !cancelled && setCount({ state: 'error', error: err }));
    return () => {
      cancelled = true;
    };
    // rowIds is read through rowKey (a new array with the same ids is the same question)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, runId, accountKey, rowKey, maxEmployees, attempt]);

  const start = useAsyncAction(
    () =>
      api.tailorAllJobApplies(runId, {
        accountIds,
        ...(rowIds && { rowIds }),
        maxEmployees,
        resumeModel: resumeModel.value || undefined,
        coverLetter,
        coverLetterModel: coverLetter ? coverLetterModel.value || undefined : undefined,
      }),
    {
      error: false,
      onSuccess: (res) => {
        onClose();
        onStarted(res);
      },
      onError: (err) => setError(friendlyMessage(err, "Couldn't start tailoring. Try again.")),
    },
  );

  // Typical AI spend of one tailored resume (plus its cover letter when asked) with these models; null if unknown.
  const resumeCost = pickedModel(resumeModel)?.estCostUsd;
  const letterCost = coverLetter ? pickedModel(coverLetterModel)?.estCostUsd : 0;
  const perTailor = resumeCost == null || letterCost == null ? null : resumeCost + letterCost;
  const queued = count.state === 'ok' ? count.queued : 0;

  return (
    <ConfirmDialog
      open={open}
      tone="default"
      title={
        rowIds
          ? `Tailor resumes for ${rowIds.length} selected job${s(rowIds.length)}`
          : `Tailor resumes${needsResume ? ` (${needsResume})` : ''}`
      }
      body={
        <div className="space-y-4">
          <fieldset className="space-y-1.5" disabled={start.pending}>
            <legend className="form-label mb-1">For these profiles</legend>
            {profiles.map((p) => (
              <label key={p.accountId} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={!unticked.has(p.accountId)}
                  onChange={() =>
                    setUnticked((prev) => {
                      const next = new Set(prev);
                      if (next.has(p.accountId)) next.delete(p.accountId);
                      else next.add(p.accountId);
                      return next;
                    })
                  }
                />
                {p.name}
              </label>
            ))}
          </fieldset>
          <div>
            <ModelSelect label="Resume model" choice={resumeModel} disabled={start.pending} />
            <p className="hint mt-1">Each job uses the prompt selected in its Prompt column.</p>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={coverLetter} disabled={start.pending} onChange={(e) => setCoverLetter(e.target.checked)} />
            Also write a cover letter for each (doubles the AI calls)
          </label>
          {coverLetter && <ModelSelect label="Cover letter model" choice={coverLetterModel} disabled={start.pending} />}
          {count.state === 'loading' ? (
            <p role="status" className="flex items-center gap-1.5 text-sm text-muted">
              <Spinner size="xs" /> Counting…
            </p>
          ) : count.state === 'error' ? (
            <InlineError title="Couldn't count the resumes to tailor" error={count.error} onRetry={() => setAttempt((n) => n + 1)} />
          ) : queued > 0 ? (
            <p className="text-sm">
              <span className="font-semibold">{queued}</span> tailored resume{s(queued)} will be generated (one per job and profile,
              skipping ones that already have one)
              {count.skippedCap ? `; ${count.skippedCap} more are over today’s limit` : ''}.
              {perTailor != null && <span className="hint mt-1 block">About {formatUsd(perTailor * queued)} in AI costs.</span>}
            </p>
          ) : null}
        </div>
      }
      confirmLabel={queued ? `Tailor ${queued}` : 'Start tailoring'}
      busy={start.pending}
      error={error}
      disabledReason={
        count.state === 'loading'
          ? 'Tailor is available once the count is in.'
          : count.state === 'error'
            ? 'Retry the count first.'
            : !queued
              ? 'Nothing to tailor: these jobs already have tailored resumes for these profiles, aren’t open to them, or today’s limit is reached.'
              : undefined
      }
      onConfirm={() => {
        if (count.state === 'ok' && queued) {
          setError(null);
          void start.run();
        }
      }}
      onCancel={() => {
        if (!start.pending) onClose();
      }}
    />
  );
}
