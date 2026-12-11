import useSWR from 'swr';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { useChartTheme } from '../../theme/useChartTheme';
import { useTheme } from '../../theme/ThemeProvider';
import { trendRows, WEAK_SCORE, type TrendRow } from '../../lib/scoreTrend';
import { ErrorState } from '../states';

/** Interview score of each evaluated round over time. Hidden when the viewer may not see the profile's trend (404). */
export default function ScoreTrendChart({ accountId }: { accountId: string }) {
  const chart = useChartTheme();
  const { theme } = useTheme();
  const color = theme === 'dark' ? '#3987e5' : '#2a78d6';
  const { data, error, isLoading, isValidating, mutate } = useSWR(['evaluation-trend', accountId], () => api.getEvaluationTrend(accountId), {
    shouldRetryOnError: false,
  });
  if (error instanceof ApiError && error.status === 404) return null;
  const rows = trendRows(data?.points ?? []);
  const axis = { stroke: chart.axis, tick: { fill: chart.axis, fontSize: 12 } };

  return (
    <div>
      <h3 className="form-label mb-1">Interview score trend</h3>
      {error && !data ? (
        <ErrorState compact title="Couldn't load the score trend" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      ) : isLoading ? (
        <div>
          <span role="status" className="sr-only">Loading the score trend…</span>
          <div className="skeleton h-[200px] w-full animate-pulse" aria-hidden="true" />
        </div>
      ) : rows.length === 0 ? (
        <p className="text-sm text-muted">No evaluated rounds yet</p>
      ) : (
        <div className="h-[200px]" role="img" aria-label={`Interview score per evaluated round, ${rows.length} rounds, scale 0 to 100.`}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={rows} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
              <CartesianGrid stroke={chart.grid} vertical={false} />
              <XAxis dataKey="label" {...axis} minTickGap={12} />
              <YAxis domain={[0, 100]} allowDecimals={false} {...axis} width={40} />
              <ReferenceLine y={WEAK_SCORE} stroke={chart.axis} strokeDasharray="4 3" />
              <Tooltip
                contentStyle={{ background: chart.tooltipBg, borderColor: chart.tooltipBorder, color: chart.tooltipText, fontSize: 12 }}
                labelStyle={{ color: chart.tooltipText }}
                content={({ active, payload }) => {
                  const r = active ? (payload?.[0]?.payload as TrendRow | undefined) : undefined;
                  if (!r) return null;
                  return (
                    <div className="rounded border px-2 py-1 text-xs"
                      style={{ background: chart.tooltipBg, borderColor: chart.tooltipBorder, color: chart.tooltipText }}>
                      <div className="font-medium">{r.company}</div>
                      <div>{r.stageLabel} · {r.label}</div>
                      <div>Score {r.score}</div>
                    </div>
                  );
                }}
              />
              <Line dataKey="score" name="Score" type="linear" stroke={color} strokeWidth={2} dot={{ r: 3, fill: color }}
                isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
}
