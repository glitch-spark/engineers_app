import { Check, CheckCheck, CheckCircle2, FileSpreadsheet, Sparkles } from 'lucide-react';
import type { JobApplyApplicationCounts } from '../../api/endpoints';
import Button from '../Button';
import Spinner from '../Spinner';

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

type StepId = 'tailor' | 'export' | 'apply';
const STEP_LABEL: Record<StepId, string> = { tailor: 'Tailor', export: 'Export', apply: 'Apply' };

/**
 * What's left to do in a run, counted in applications (one job × one profile), as one "Next step" card. The steps run
 * Tailor → Export → Apply: tailoring first means one export covers every job (exporting first leaves out the ones
 * still waiting for a resume). The card's one filled button is the next step; the other steps stay reachable as
 * outline buttons beside it.
 */
export default function ApplyWorkflow({
  counts,
  profileFilter,
  busy,
  updating,
  tailorModel,
  onTailor,
  onExport,
  onMark,
}: {
  counts: JobApplyApplicationCounts;
  /** With a profile filter, Mark applied only covers that profile's applications. */
  profileFilter?: { accountId: string; name: string };
  /** Another run action is running: the buttons wait. */
  busy: boolean;
  /** The counts are being worked out again (the minimum score changed): the card says so until they're in. */
  updating?: boolean;
  /** Name of the model tailoring uses (picked in the tailor dialog); unknown until the model list loads. */
  tailorModel?: string;
  onTailor: () => void;
  onExport: () => void;
  /** Mark ready applications applied; without it the Apply step is hidden. */
  onMark?: () => void;
}) {
  const left = counts.byProfile.filter((p) => p.toGo > 0);
  const markReady = profileFilter
    ? counts.byProfile.find((p) => p.accountId === profileFilter.accountId)?.ready ?? 0
    : counts.ready;
  const toExport = counts.toExport ?? counts.toGo;
  // already in a sheet: still exportable, to another sheet
  const exportedReady = counts.exportedReady ?? 0;
  const { needsResume, tailoring } = counts;
  const canExport = toExport > 0 || exportedReady > 0;
  const canMark = !!onMark && markReady > 0;

  const steps: StepId[] = onMark ? ['tailor', 'export', 'apply'] : ['tailor', 'export'];
  const done: Record<StepId, boolean> = {
    tailor: needsResume === 0 && tailoring === 0,
    export: needsResume === 0 && tailoring === 0 && toExport === 0,
    apply: counts.toGo === 0,
  };
  const next: StepId | null = needsResume > 0 ? 'tailor' : tailoring > 0 ? null : toExport > 0 ? 'export' : canMark ? 'apply' : null;
  const current: StepId | undefined = next ?? (tailoring > 0 ? 'tailor' : undefined);

  const headline = updating
    ? 'Updating for the new minimum score…'
    : next === 'tailor'
      ? `Next: tailor ${plural(needsResume, 'resume')}`
      : tailoring > 0
        ? `Tailoring ${plural(tailoring, 'resume')}…`
        : next === 'export'
          ? `Next: export ${plural(toExport, 'application')}`
          : next === 'apply'
            ? `Next: apply to ${plural(markReady, 'application')}`
            : counts.applied && onMark
              ? `All ${plural(counts.applied, 'application')} applied`
              : counts.toGo > 0
                ? `All ${plural(counts.toGo, 'application')} are in your sheet`
                : 'Nothing to apply to';
  const detail = updating
    ? null
    : next === 'tailor'
      ? `${plural(needsResume, 'application')} ${needsResume === 1 ? 'needs' : 'need'} a tailored resume (none uploaded, or below the minimum score). Tailoring first means one export covers every job.`
      : tailoring > 0
        ? 'You can leave this page: tailoring keeps going. Export once it’s done, so the sheet has every job.'
        : next === 'export'
          ? 'Adds one row per application to your sheet, with its resume.'
          : next === 'apply'
            ? `Open each job, submit it, then mark it applied${profileFilter ? ` (${profileFilter.name} only)` : ''}.`
            : exportedReady > 0
              ? 'You can export them to another sheet.'
              : null;

  const action: Record<StepId, { label: string; icon: JSX.Element; onClick: () => void; enabled: boolean }> = {
    tailor: {
      label: needsResume > 0 ? `Tailor resumes (${needsResume})` : 'Tailor resumes',
      icon: <Sparkles className="h-4 w-4" aria-hidden />,
      onClick: onTailor,
      enabled: true,
    },
    export: {
      label: toExport > 0 ? `Export ${toExport} to sheet` : 'Export to another sheet',
      icon: <FileSpreadsheet className="h-4 w-4" aria-hidden />,
      onClick: onExport,
      enabled: canExport,
    },
    apply: {
      label: `Mark ${markReady} applied`,
      icon: <CheckCheck className="h-4 w-4" aria-hidden />,
      onClick: () => onMark?.(),
      enabled: canMark,
    },
  };
  const others = steps.filter((id) => id !== next && action[id].enabled);

  return (
    <section className="card-compact space-y-3" aria-labelledby="apply-next-title" aria-busy={updating || undefined}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 space-y-1">
          <h2 id="apply-next-title" className="flex items-center gap-2 text-base font-semibold text-strong">
            {updating || (tailoring > 0 && !next) ? (
              <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />
            ) : !next && counts.toGo === 0 ? (
              <CheckCircle2 className="h-4 w-4 text-emerald-700 dark:text-emerald-400" aria-hidden />
            ) : null}
            {headline}
          </h2>
          {detail && (
            <p className="text-sm text-muted">
              {detail}
              {next === 'tailor' && tailorModel && ` Model: ${tailorModel}.`}
            </p>
          )}
          <ol className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-1 text-sm text-muted" aria-label="Steps">
            {steps.map((id, i) => (
              <li key={id} className="inline-flex items-center gap-1.5">
                {done[id] && !updating ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden />
                    <span className="sr-only">Done:</span>
                  </>
                ) : null}
                {id === current ? (
                  <span aria-current="step" className="font-semibold text-strong">
                    {STEP_LABEL[id]}
                  </span>
                ) : (
                  <span>{STEP_LABEL[id]}</span>
                )}
                {i < steps.length - 1 && <span aria-hidden>→</span>}
              </li>
            ))}
          </ol>
          {left.length > 1 && (
            <ul className="flex flex-wrap gap-x-3 gap-y-1 pt-1 text-sm text-muted" aria-label="Applications to go per profile">
              {left.map((p) => (
                <li key={p.accountId}>
                  {p.name} <span className="font-semibold tabular-nums text-strong">{p.toGo}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {others.map((id) => (
            <Button key={id} variant="outline" size="sm" icon={action[id].icon} disabled={busy || updating} onClick={action[id].onClick}>
              {action[id].label}
            </Button>
          ))}
          {next && (
            <Button icon={action[next].icon} disabled={busy || updating} onClick={action[next].onClick}>
              {action[next].label}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}
