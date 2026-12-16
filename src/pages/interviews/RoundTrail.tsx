import { Check, Circle, Clock, Minus, X, type LucideIcon } from 'lucide-react';
import type { InterviewStageEntry } from '../../api/endpoints';
import { STATUS_DOT, interviewStatusLabel, normalizeInterviewStatus, stageLabel } from '../../lib/stageBadge';
import { formatInZone } from '../../lib/interviewTimezone';

/** The status dot colours (one map for the whole area; it lives with the status badges). */
export { STATUS_DOT };

/** A glyph per status, so the trail doesn't rely on colour alone (the colour stays as a second cue). */
const STATUS_MARK: Record<string, { icon: LucideIcon; cls: string }> = {
  scheduled: { icon: Clock, cls: 'text-sky-700 dark:text-sky-400' },
  completed: { icon: Circle, cls: 'text-zinc-600 dark:text-zinc-400' },
  passed: { icon: Check, cls: 'text-emerald-700 dark:text-emerald-400' },
  rejected: { icon: X, cls: 'text-red-700 dark:text-red-400' },
  canceled: { icon: Minus, cls: 'text-zinc-500 dark:text-zinc-400' },
};
const NO_STATUS = { icon: Circle, cls: 'text-zinc-400 dark:text-zinc-500' };

function shortDate(iso: string | null | undefined, tz: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  return isNaN(d.getTime()) ? '' : formatInZone(d, tz, { month: 'short', day: 'numeric' });
}

/** One mark per round, oldest first: a status glyph in the status colour (the label names each round's status). */
export default function RoundTrail({ rounds, tz }: { rounds: InterviewStageEntry[]; tz: string }) {
  if (!rounds.length) return <span className="text-muted">—</span>;
  const label = rounds
    .map((r) => `${stageLabel(r.stage)} ${interviewStatusLabel(r.status).toLowerCase()} ${shortDate(r.scheduledAt, tz)}`.trim())
    .join(', ');
  return (
    <span className="inline-flex items-center gap-0.5" role="img" aria-label={`Rounds: ${label}`}>
      {rounds.map((r) => {
        const { icon: Icon, cls } = STATUS_MARK[normalizeInterviewStatus(r.status)] ?? NO_STATUS;
        return (
          <span key={r.id} title={`${stageLabel(r.stage)} · ${interviewStatusLabel(r.status)} · ${shortDate(r.scheduledAt, tz)}`}>
            <Icon size={12} strokeWidth={3} className={cls} aria-hidden />
          </span>
        );
      })}
    </span>
  );
}
