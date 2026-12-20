import type { ReviewPlanInfo } from '../../api/endpoints';

const n = (x: number) => x.toLocaleString('en-US');
const CHIP = 'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium tabular-nums transition-colors duration-150 '
  + 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 dark:focus-visible:ring-sky-400';
const OFF = 'border-zinc-200 bg-white text-body hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800';
const ON = 'border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-700 dark:bg-sky-950/60 dark:text-sky-200';

/**
 * The day's hand-out at a glance, for everyone: one chip per reviewer with done / assigned, then the links nobody has.
 * A chip picks that person's list (the Assigned to filter); the current pick is pressed.
 */
export default function ReviewProgress({ plan, meId, current, onPick }: {
  plan: NonNullable<ReviewPlanInfo['plan']>;
  meId?: string;
  /** The Assigned to pick in effect: 'all', 'me', 'none' or a user id. */
  current: string;
  onPick: (assignee: string) => void;
}) {
  const isOn = (v: string) => current === v || (v === meId && current === 'me');
  const chip = (v: string, name: string, count: string, title: string) => (
    <button key={v} type="button" className={`${CHIP} ${isOn(v) ? ON : OFF}`} aria-pressed={isOn(v)} title={title}
      onClick={() => onPick(isOn(v) ? 'all' : v === meId ? 'me' : v)}>
      {name}<span className="text-muted">{count}</span>
    </button>
  );
  return (
    <div role="group" aria-label="Reviewers" className="flex flex-wrap items-center gap-1.5">
      <span className="mr-1 text-xs text-muted" aria-hidden>Reviewers</span>
      {plan.people.map((p) => chip(p.id, p.id === meId ? 'You' : p.name, `${n(p.done)}/${n(p.assigned)}`,
        `${p.name}: ${n(p.done)} reviewed of ${n(p.assigned)} · ${n(p.left)} left`))}
      {chip('none', 'Unassigned', n(plan.unassigned), `${n(plan.unassigned)} to review that nobody has`)}
    </div>
  );
}
