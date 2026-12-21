// One profile in the Profiles list: its next step and four numbers, with everything else behind the arrow.
import { useId, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ChevronRight } from 'lucide-react';
import type { CompareStats, ProfileMetricsRow, SetupUnit } from '../../api/endpoints';
import { countryFlag, countryName } from '../../lib/countries';
import { formatDate } from '../../lib/dates';
import { fmtCount, fmtPerWeek, fmtRate, fmtScore, tailoredText } from '../../lib/profileMetrics';
import {
  bidsBreakdown, fmtListRate, interviewsAppliedBy, interviewsBreakdown, passDetail, rowArrow, setupText, shortDay,
} from '../../lib/profileList';
import type { NextStep } from '../../lib/profileNextStep';
import ActionMenu, { type ActionItem } from '../ActionMenu';
import Button from '../Button';
import Spinner from '../Spinner';

export type ProfileListItem = {
  _id: string;
  name: string;
  createdAt?: string;
  country?: string | null;
  region?: string | null;
  ownerName?: string;
  showInGenerate?: boolean;
  archived?: boolean;
  /** Populated owner, or the raw id when the user no longer exists. */
  createdBy?: string | { _id: string };
  resumes?: unknown[] | null;
  resumePrompts?: unknown[] | null;
  setupUnits?: SetupUnit[];
  setupDefaultId?: string | null;
};

/** What a row's rate and score are judged against: all users over `from`…, labelled `since` when that isn't the range. */
export type Compared = { all: CompareStats; from: string; since: string | null };

type Props = {
  acc: ProfileListItem;
  /** Undefined while it loads or when it couldn't be loaded (`loading` tells which). */
  metrics: ProfileMetricsRow | undefined;
  loading: boolean;
  step: NextStep | null;
  compared: Compared | null;
  showOwner: boolean;
  /** The profiles that need work, for Previous / Next on the profile page. */
  queue: string[];
  open: boolean;
  onToggle: () => void;
  actions: ActionItem[];
  /** Archive or unarchive is being saved. */
  busy: boolean;
  onArchive: () => void;
  onUnarchive: () => void;
  generate: { checked: boolean; saving: boolean; onChange: (box: HTMLInputElement) => void };
  /** Shown under Who bid when the range is older than self bids per profile. */
  selfNote?: string;
};

/** Number cells: a labelled column on a phone, right-aligned with tabular figures from `md`. */
const NUM = 'whitespace-nowrap tabular-nums max-md:flex max-md:flex-col md:px-4 md:py-3 md:text-right';

function NumCell({ label, title, children }: { label: string; title?: string; children: ReactNode }) {
  return (
    <td className={NUM} title={title}>
      <span className="text-micro text-muted md:hidden">{label}</span>
      {children}
    </td>
  );
}

const Sub = ({ children }: { children: ReactNode }) => <div className="whitespace-normal text-micro text-muted">{children}</div>;

/** "▲ above avg 1.3%": the verdict in words and colour, only when there is enough to judge. */
function Versus({ kind, metrics, compared, average }: {
  kind: 'rate' | 'tailor'; metrics: ProfileMetricsRow; compared: Compared | null; average: string | null;
}) {
  if (!compared || !average) return null;
  const verdict = rowArrow(kind, metrics.compare, compared.all, compared.from);
  return (
    <Sub>
      {verdict && (
        <span
          title={verdict.title}
          className={verdict.dir === 'up' ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}
        >
          <span aria-hidden>{verdict.dir === 'up' ? '▲' : '▼'}</span> {verdict.dir === 'up' ? 'above' : 'below'}{' '}
        </span>
      )}
      avg {average}{compared.since && ` since ${shortDay(compared.since)}`}
    </Sub>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-strong">{children}</dd>
    </div>
  );
}

export default function ProfileRow({
  acc, metrics: m, loading, step, compared, showOwner, queue, open, onToggle, actions, busy, onArchive, onUnarchive, generate, selfNote,
}: Props) {
  const detailsId = useId();
  const setup = setupText(acc);
  const linkState = { queue };
  const place = [acc.region === 'Latam' ? 'LATAM' : acc.region, showOwner ? acc.ownerName : null].filter(Boolean).join(' · ');
  // A profile without a full day of history has nothing to average yet.
  const shown = m && m.spanWeeks > 0 ? m : undefined;

  const numbers = (() => {
    const labels = ['Bids', 'Interviews', 'Interview rate', 'Resume score'];
    if (!shown) {
      return labels.map((label) => (
        <NumCell key={label} label={label}>
          {loading && !acc.archived
            ? <span className="skeleton inline-block h-4 w-10 animate-pulse" aria-hidden />
            : <span className="text-muted">—</span>}
        </NumCell>
      ));
    }
    const { all } = compared ?? {};
    const tailored = !!shown.tailorScore?.n;
    const score = tailored ? shown.tailorScore : shown.matchScore?.n ? shown.matchScore : null;
    return [
      <NumCell key="bids" label={labels[0]} title={`${fmtPerWeek(shown.bidsPerWeek)} per week on average`}>{fmtCount(shown.bids)}</NumCell>,
      <NumCell key="interviews" label={labels[1]} title={`${fmtPerWeek(shown.interviewsPerWeek)} per week on average`}>{fmtCount(shown.interviews)}</NumCell>,
      <NumCell key="rate" label={labels[2]} title={`${fmtCount(shown.interviews)} interviews from ${fmtCount(shown.bids)} bids`}>
        <span className={shown.lowVolume || shown.interviewsPerBid == null ? 'text-muted' : ''}>{fmtRate(shown.interviewsPerBid)}</span>
        {shown.interviewsPerBid == null ? <Sub>no bids</Sub>
          : shown.lowVolume ? <Sub>too few bids</Sub>
            : <Versus kind="rate" metrics={shown} compared={compared} average={all?.interviewsPerBid == null ? null : fmtListRate(all.interviewsPerBid)} />}
      </NumCell>,
      <NumCell
        key="score"
        label={labels[3]}
        title={score ? `Average of ${fmtCount(score.n)} ${tailored ? 'scored tailored resumes' : 'applies with an uploaded resume'}` : undefined}
      >
        <span className={score ? '' : 'text-muted'}>{fmtScore(score)}</span>
        {!score ? <Sub>no scored resumes</Sub>
          : !tailored ? <Sub>uploaded resumes</Sub>
            : <Versus kind="tailor" metrics={shown} compared={compared} average={all?.tailorScore.avg == null ? null : fmtScore(all.tailorScore)} />}
      </NumCell>,
    ];
  })();

  const nextStep = (() => {
    if (acc.archived) {
      return (
        <Button variant="outline" size="sm" busy={busy} busyLabel="Unarchiving…" onClick={onUnarchive} aria-label={`Unarchive ${acc.name}`}>
          Unarchive
        </Button>
      );
    }
    if (!step) {
      return loading
        ? <span className="skeleton inline-block h-4 w-40 animate-pulse" aria-hidden />
        : <span className="text-muted" title="Couldn't work out the next step">—</span>;
    }
    if (step.kind === 'ok') return <span className="badge-success">{step.title}</span>;
    return (
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="min-w-0 flex-1 basis-48">
          <div className={step.action ? 'font-medium text-strong' : ''}>{step.title}</div>
          <div className="text-xs text-muted">{step.why}</div>
        </div>
        {step.action && (step.action.to ? (
          <Link to={step.action.to} state={linkState} className="btn-outline btn-sm shrink-0" aria-label={`${step.action.label} for ${acc.name}`}>
            {step.action.label}
          </Link>
        ) : (
          <Button variant="outline" size="sm" busy={busy} busyLabel="Archiving…" onClick={onArchive} aria-label={`Archive ${acc.name}`}>
            {step.action.label}
          </Button>
        ))}
      </div>
    );
  })();

  return (
    <>
      <tr className={`table-row transition-colors max-md:relative max-md:grid max-md:grid-cols-4 max-md:gap-x-3 max-md:gap-y-3 max-md:p-4 ${acc.archived ? 'text-muted' : ''}`}>
        <td className="max-md:col-span-4 max-md:pr-10 md:min-w-[12rem] md:py-3 md:pl-2 md:pr-4">
          <div className="flex items-start gap-1">
            <button
              type="button"
              className="btn-icon shrink-0"
              aria-expanded={open}
              aria-controls={open ? detailsId : undefined}
              aria-label={`More about ${acc.name}`}
              title={open ? 'Show less' : 'Show more'}
              onClick={onToggle}
            >
              <ChevronRight className={`h-4 w-4 transition-transform motion-reduce:transition-none ${open ? 'rotate-90' : ''}`} aria-hidden />
            </button>
            <div className="min-w-0">
              <Link to={`/accounts/${acc._id}`} state={linkState} className="break-words font-medium text-strong hover:underline">{acc.name}</Link>
              <div className="text-xs text-muted">
                {acc.country && <span role="img" aria-label={countryName(acc.country)} title={countryName(acc.country)}>{countryFlag(acc.country)} </span>}
                {place}
              </div>
            </div>
          </div>
        </td>
        <td className="max-md:col-span-4 md:min-w-[20rem] md:px-4 md:py-3">{nextStep}</td>
        {numbers}
        <td className="max-md:absolute max-md:right-3 max-md:top-3 md:px-4 md:py-3">
          <ActionMenu label={`Actions for ${acc.name}`} items={actions} />
        </td>
      </tr>
      {open && (
        <tr id={detailsId} className="border-t-0 max-md:block">
          <td colSpan={7} className="px-4 pb-4 max-md:block md:pl-12">
            <dl className="grid gap-x-6 gap-y-3 rounded-lg bg-zinc-50 p-4 text-sm dark:bg-zinc-900 sm:grid-cols-2 lg:grid-cols-4">
              {shown && (
                <>
                  <Fact label="Who bid">
                    {bidsBreakdown(shown) ?? 'No bids'}
                    {selfNote && <Sub>{selfNote}</Sub>}
                  </Fact>
                  <Fact label="Who took the interviews">
                    {interviewsBreakdown(shown) ?? 'No interviews'}
                    {interviewsAppliedBy(shown) && <Sub>Applied by: {interviewsAppliedBy(shown)}</Sub>}
                  </Fact>
                  <Fact label="Rounds passed">{passDetail(shown.rounds, shown.interviews) ?? 'No interviews'}</Fact>
                  <Fact label="First and last bid">
                    {shown.firstApply ? `${formatDate(shown.firstApply.slice(0, 10))} – ${formatDate((shown.lastApply ?? shown.firstApply).slice(0, 10))}` : 'No bids yet'}
                  </Fact>
                  <Fact label="Tailoring">{tailoredText(shown.tailoredResumes) ?? '—'}</Fact>
                </>
              )}
              <Fact label="Setup">
                {setup.text === '—' ? 'Nothing set up' : setup.text}
                {setup.warnings.map((w) => (
                  <div key={w} className="flex items-start gap-1 text-xs text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />{w}
                  </div>
                ))}
              </Fact>
              <Fact label="In Generate">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    className="h-4 w-4 disabled:cursor-progress"
                    checked={generate.checked}
                    disabled={generate.saving}
                    aria-busy={generate.saving || undefined}
                    aria-label={`Show ${acc.name} in Resume Generator`}
                    onChange={(e) => generate.onChange(e.currentTarget)}
                  />
                  Show in the picker
                  {generate.saving && <Spinner size="xs" className="text-sky-600 dark:text-sky-400" />}
                </label>
              </Fact>
            </dl>
          </td>
        </tr>
      )}
    </>
  );
}
