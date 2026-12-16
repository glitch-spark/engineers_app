import { TrendingUp, TrendingDown, Minus } from 'lucide-react';
import { ResponsiveContainer, LineChart, Line, Tooltip } from 'recharts';
import { useChartTheme } from '../theme/useChartTheme';
import { useTheme } from '../theme/ThemeProvider';
import { seriesColors } from '../components/statistics/rateShared';

/** Shared rendering helpers for the Leaderboard page (rank table, champion cards, your numbers). */

export function fmtConversion(v: number): string {
  return `${(v * 100).toFixed(1)}%`;
}

/** Change vs the previous period. Counts: whole percent (`25` = +25 %), `'new'` when there was nothing before (a
 *  0 → 7 jump is not "+100 %"), null when both are 0. Rates (`rate`, fractions like 0.05): the gap in percentage
 *  points with one decimal (5.0 % → 6.6 % is `1.6`, not a relative +32 %). */
export function deltaPct(cur: number, prev: number, rate = false): number | 'new' | null {
  if (rate) {
    if (prev === 0 && cur === 0) return null;
    if (prev === 0) return 'new';
    return Math.round((cur - prev) * 1000) / 10;
  }
  if (prev === 0) return cur > 0 ? 'new' : null;
  return Math.round(((cur - prev) / prev) * 100);
}

/** `rate`: the values are fractions and the change is said in points ("+1.0 pt"). */
export function Delta({ cur, prev, large = false, rate = false }: { cur: number; prev: number; large?: boolean; rate?: boolean }) {
  const d = deltaPct(cur, prev, rate);
  const cls = large ? 'text-sm' : 'text-xs';
  if (d === null) {
    return (
      <span className={`${cls} text-faint`}>
        <span aria-hidden>—</span>
        <span className="sr-only">no change vs previous period</span>
      </span>
    );
  }
  if (d === 'new') {
    return (
      <span className={`${cls} font-medium text-sky-700 dark:text-sky-300`}>
        new<span className="sr-only">: nothing in the previous period</span>
      </span>
    );
  }
  const Icon = d > 0 ? TrendingUp : d < 0 ? TrendingDown : Minus;
  const color = d > 0 ? 'text-emerald-700 dark:text-emerald-400' : d < 0 ? 'text-red-700 dark:text-red-400' : 'text-faint';
  const direction = d > 0 ? 'up' : d < 0 ? 'down' : 'unchanged';
  const sz = large ? 12 : 10;
  const sign = d > 0 ? '+' : d < 0 ? '−' : '±';
  return (
    <span className={`inline-flex items-center gap-0.5 ${cls} ${color}`}>
      <Icon size={sz} aria-hidden />
      <span className="sr-only">{direction} </span>
      {rate ? `${sign}${Math.abs(d).toFixed(1)} pt` : `${Math.abs(d)}%`}
      <span className="sr-only"> vs previous period</span>
    </span>
  );
}

export function RankChip({ rank, large = false }: { rank?: number | null; large?: boolean }) {
  if (!rank) return null;
  const cls = rank === 1 ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
    : rank === 2 ? 'bg-zinc-200 text-zinc-700 dark:bg-zinc-700 dark:text-zinc-200'
    : rank === 3 ? 'bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300'
    : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-400';
  const size = large ? 'px-2 py-0.5 text-xs' : 'px-1.5 py-0.5 text-micro';
  return (
    <span className={`inline-block rounded ${size} font-semibold ${cls}`}>
      <span className="sr-only">Rank </span>#{rank}
    </span>
  );
}

export function TargetCell({ value, target }: { value: number; target: number }) {
  if (target <= 0) {
    return (
      <span className="text-faint">
        <span aria-hidden>—</span>
        <span className="sr-only">no target</span>
      </span>
    );
  }
  const pct = Math.round((value / target) * 100);
  // Met: green. On the way (60–99 %): plain text. Behind (under 60 %): amber.
  const color = pct >= 100 ? 'text-emerald-700 dark:text-emerald-400' : pct >= 60 ? 'text-body' : 'text-amber-700 dark:text-amber-300';
  return (
    <span className={`text-xs font-medium ${color}`}>
      {pct}%<span className="sr-only"> of target</span>
    </span>
  );
}

/** Sparkline series: Bids and Interviews in the Statistics series colours (validated for light and dark). */
function useTrendColors() {
  const { theme } = useTheme();
  const c = seriesColors(theme === 'dark');
  return { bids: c.me, interviews: c.team };
}

/** What the sparkline's two lines are, said once (e.g. in the Trend column's header). */
export function TrendLegend() {
  const c = useTrendColors();
  return (
    <span className="inline-flex items-center gap-2 normal-case tracking-normal" aria-hidden>
      <span className="inline-flex items-center gap-1"><span className="h-0.5 w-3 rounded" style={{ background: c.bids }} />bids</span>
      <span className="inline-flex items-center gap-1"><span className="h-0.5 w-3 rounded" style={{ background: c.interviews }} />interviews</span>
    </span>
  );
}

export function MiniTrend({
  data, height = 32, width,
}: {
  data: { label: string; bids: number; interviews: number }[];
  height?: number;
  width?: number | string;
}) {
  const chart = useChartTheme();
  const c = useTrendColors();
  if (!data.length) return null;
  // The sparkline is visual only; this label gives screen readers the same numbers (WCAG 1.1.1).
  const summary =
    `${data.length}-week trend. ` +
    `Bids: ${data.map((p) => `${p.label} ${p.bids}`).join(', ')}. ` +
    `Interviews: ${data.map((p) => `${p.label} ${p.interviews}`).join(', ')}.`;
  return (
    <div role="img" aria-label={summary} style={{ width: width ?? 96, height }}>
      <ResponsiveContainer>
        <LineChart data={data}>
          <Tooltip
            contentStyle={{
              fontSize: 11,
              padding: '4px 8px',
              backgroundColor: chart.tooltipBg,
              borderColor: chart.tooltipBorder,
              color: chart.tooltipText,
              borderRadius: 6,
            }}
            formatter={(v: number, name: string) => [`${v}`, name]}
            labelFormatter={(l) => l}
          />
          <Line type="monotone" dataKey="bids" name="Bids" stroke={c.bids} strokeWidth={1.5} dot={false} />
          <Line type="monotone" dataKey="interviews" name="Interviews" stroke={c.interviews} strokeWidth={1.5} dot={false} />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
