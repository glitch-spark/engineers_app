import type { EvaluationTrendPoint } from '../api/endpoints';
import { stageLabel } from './stageBadge';

/** Scores below this read as weak in a round evaluation. */
export const WEAK_SCORE = 55;

export type TrendRow = {
  key: string;
  /** Epoch ms of the round's date, for sorting. */
  at: number;
  /** `Oct 6`, read as UTC so it never shifts with the viewer's timezone. */
  label: string;
  company: string;
  stageLabel: string;
  score: number;
};

/** Chart rows for evaluated rounds, oldest first; rounds without a date are left out. */
export function trendRows(points: EvaluationTrendPoint[]): TrendRow[] {
  const rows: TrendRow[] = [];
  for (const p of points) {
    const at = p.scheduledAt ? new Date(p.scheduledAt).getTime() : NaN;
    if (Number.isNaN(at)) continue;
    rows.push({
      key: `${p.interviewId}:${p.roundId}`,
      at,
      label: new Date(at).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }),
      company: p.companyName,
      stageLabel: stageLabel(p.stage),
      score: p.score,
    });
  }
  return rows.sort((a, b) => a.at - b.at);
}
