import { useState } from 'react';
import useSWR from 'swr';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import * as api from '../../api/endpoints';
import { useChartTheme } from '../../theme/useChartTheme';
import { useTheme } from '../../theme/ThemeProvider';
import ProfileStep from './ProfileStep';
import ScoreTrendChart from './ScoreTrendChart';
import Segmented from '../Segmented';
import { EmptyState, ErrorState } from '../states';
import DateRangeFilter, { type DateRangeValue } from '../filters/DateRangeFilter';
import { isoDay } from '../../lib/dateRange';
import { PANEL_URL_DEFAULTS, PROFILE_PRESETS, panelRequest, parsePanelValues } from '../../lib/profileFilters';
import { useUrlFilters } from '../../lib/useUrlFilters';
import { readView, writeView, fmtCount, fmtPerWeek, fmtRate, fmtScore, type MetricsView } from '../../lib/profileMetrics';
import { attentionLines } from '../../lib/profileAttention';
import type { ProfileDoc } from '../../lib/profileSetup';
import {
  AttentionList, Card, CompareLine, CompareTable, ROUND_LABELS, RoundsTable, big, sub, type Bench,
} from './ProfileMetricsParts';

/** Hues from the Interview rate charts' slots: bids in blue (bidder bids its lighter part); interviews total in
 * orange, self in green, caller in purple. Round types get hues of their own (teal, magenta, ochre, grey, violet), so
 * "Intro" never reads as "bids" or "Tech" as "interviews". */
const SERIES = {
  light: {
    bids: '#2a78d6', interviews: '#eb6834', self: '#1baf7a', caller: '#6250d6',
    intro: '#159a9c', tech: '#c2417a', hiring: '#a8740f', panel: '#6b7280', final: '#8b5cf6',
  },
  dark: {
    bids: '#3987e5', interviews: '#d95926', self: '#199e70', caller: '#9085e9',
    intro: '#2cb5b7', tech: '#d6609a', hiring: '#d19a2a', panel: '#a1a1aa', final: '#a78bfa',
  },
};
const FADED_OPACITY = 0.4;
const ROUND_KEYS = ['intro', 'tech', 'hiring', 'panel', 'final'] as const;
const MIN_BIDS = 30;

/** A day or a week's Monday (`2026-10-06`) as `Oct 6`; read as UTC so the date never shifts with the viewer's
 * timezone. */
function dayLabel(day: string): string {
  const d = new Date(`${day.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return day;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

const scoreText = (n: number) => fmtScore({ avg: n, n: 0 });

/** The profile page's Overview: what to do next, four cards and the bids per day or week. The rest is under "More
 * numbers": what stands out, interviews per day or week, rounds, how it compares with the owner's other profiles and
 * every owner's profiles, the interview score trend, and the days or weeks as a table. */
export default function ProfileMetricsPanel({ accountId, account }: { accountId: string; account: ProfileDoc }) {
  const chart = useChartTheme();
  const { theme } = useTheme();
  const c = SERIES[theme === 'dark' ? 'dark' : 'light'];
  // The range lives in the page's URL (range / from / to next to the page's own `tab`); the last 30 days until one is picked.
  const [urlValues, patchUrl] = useUrlFilters(PANEL_URL_DEFAULTS);
  const filters = parsePanelValues(urlValues);
  const today = isoDay(new Date());
  const rangeValue: DateRangeValue = { preset: filters.range, from: filters.from, to: filters.to };
  const [savedView, setSavedView] = useState<MetricsView>(readView);
  // All time opens on Week (a day per point is too many) until the user picks a view in this visit.
  const [pickedView, setPickedView] = useState(false);
  // Mounted once opened: a chart can't size itself while hidden.
  const [moreOpened, setMoreOpened] = useState(false);
  const view: MetricsView = filters.range === 'all_time' && !pickedView ? 'week' : savedView;
  // A partial or invalid Custom range asks for nothing; the date control says why.
  const params = panelRequest(filters, today);
  const key = params ? ([params.period, params.date ?? '', params.to ?? ''] as const) : null;
  const { data, error, isLoading, isValidating, mutate } = useSWR(
    key && params ? (['account-metric', accountId, ...key] as const) : null,
    () => api.getProfileMetric(accountId, params ?? { period: 'all' }),
  );
  // Every owner's profiles over the same period: its own request, so the profile's numbers never wait for it.
  const benchmark = useSWR(
    key && params ? (['metrics-benchmark', ...key] as const) : null,
    () => api.getMetricsBenchmark(params ?? { period: 'all' }),
  );

  const changeView = (v: MetricsView) => {
    setSavedView(v);
    setPickedView(true);
    writeView(v);
  };

  const m = data;
  const compare = m?.compare;
  const me = compare?.this ?? null;
  const yours = compare?.peers ?? null;
  const benchData = benchmark.data && benchmark.data.profiles > 0 ? benchmark.data : null;
  const bench: Bench = { loading: !benchmark.data && !benchmark.error && !!me, data: benchData };
  const all = bench.data;
  const lines = m ? attentionLines(m.rounds, compare, all) : [];

  const unit = view === 'day' ? 'day' : 'week';
  const points = (view === 'day'
    ? (m?.daily ?? []).map((d) => ({ date: d.day, ...d }))
    : (m?.weekly ?? []).map((w) => ({ date: w.week, ...w }))
  ).map((p) => {
    const bids = p.selfBids + p.bidderBids;
    const interviews = p.selfInterviews + p.callerInterviews;
    return { ...p, label: dayLabel(p.date), bids, interviews, rate: bids ? interviews / bids : null };
  });
  const byType = points.length > 0 && points.every((p) => p.intro != null);
  const axis = { stroke: chart.axis, tick: { fill: chart.axis, fontSize: 12 } };
  const tooltip = (
    <Tooltip
      cursor={{ fill: chart.grid, opacity: 0.5 }}
      contentStyle={{ background: chart.tooltipBg, borderColor: chart.tooltipBorder, color: chart.tooltipText, fontSize: 12 }}
      labelStyle={{ color: chart.tooltipText }}
      formatter={(value, name) => (name === 'Interview rate' && typeof value === 'number' ? fmtRate(value) : value)}
    />
  );
  const range = m ? `${m.label}${m.period === 'all' ? ` (since ${dayLabel(m.start)})` : ''}` : '';
  const comparedNote = m?.comparedFrom && m.comparedFrom > m.start
    ? `Compared from ${dayLabel(m.comparedFrom)}, when self bids started being recorded per profile`
    : null;
  // Cards' rates come from the compared window so a card and its comparison measure the same days. The row's own
  // (unclamped) rates are only a fallback for an older server without `compare`; with `compare` but no window (a
  // range before the launch day) there are no comparable rates.
  const older = compare === undefined;
  const passRate = older ? m?.passRate : me ? me.passRate : undefined; // undefined hides the line
  const perBid = older ? m?.interviewsPerBid ?? null : me?.interviewsPerBid ?? null;
  const fewBids = older ? !!m?.lowVolume : (me?.bids ?? 0) < MIN_BIDS;
  const tailor = older ? m?.tailorScore ?? null : me?.tailorScore ?? null;
  // A profile younger than a week in the window: its pace is shown but not judged against others.
  const judgeVolume = !!me && me.days >= 7;

  return (
    <div className="space-y-4">
      <ProfileStep id={accountId} account={account} />
      <section className="panel space-y-4 p-6" aria-labelledby="profile-metrics-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id="profile-metrics-title" className="card-title">Results</h2>
          <div className="flex flex-wrap items-end gap-3">
            <DateRangeFilter
              value={rangeValue}
              onChange={(v) => patchUrl({ range: v.preset, from: v.from, to: v.to })}
              presets={PROFILE_PRESETS}
              allowFuture={false}
              today={today}
            />
            <Segmented
              label="View"
              options={[{ value: 'day', label: 'Day' }, { value: 'week', label: 'Week' }]}
              value={view}
              onChange={changeView}
            />
          </div>
        </div>

        {!params ? null : error && !m ? (
          <ErrorState compact title="Couldn't load metrics" error={error} onRetry={() => void mutate()} retrying={isValidating} />
        ) : isLoading || !m ? (
          <div>
            <span role="status" className="sr-only">Loading metrics…</span>
            <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4" aria-hidden="true">
              {[0, 1, 2, 3].map((i) => <div key={i} className="skeleton h-24 w-full animate-pulse" />)}
            </div>
          </div>
        ) : (
          <>
            {(m.period === 'all' || comparedNote) && (
              <div className="text-xs text-muted">
                {m.period === 'all' && <p>{range}</p>}
                {comparedNote && <p>{comparedNote}</p>}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 lg:grid-cols-4">
              <Card title="Bids">
                {big(fmtCount(m.bids))}
                {sub(`${fmtCount(m.selfBids)} self · ${fmtCount(m.bidderBids)} bidder`)}
                {me && sub(`${fmtPerWeek(me.bidsPerWeek)} / week`)}
                <CompareLine mine={judgeVolume ? me?.bidsPerWeek : null} yours={yours?.bidsPerWeek} all={all?.bidsPerWeek} bench={bench}
                  fmt={(n) => `${fmtPerWeek(n)} /wk`} cueAgainst="yours" />
              </Card>

              <Card title="Interviews">
                {big(fmtCount(m.interviews))}
                {sub(`${fmtCount(m.selfInterviews)} self · ${fmtCount(m.callerInterviews)} caller`)}
                {passRate !== undefined && sub(passRate == null ? 'No decided rounds' : `${fmtRate(passRate)} pass`)}
                <CompareLine mine={passRate} yours={yours?.passRate} all={all?.passRate} bench={bench} fmt={fmtRate} />
              </Card>

              <Card title="Interview rate">
                {perBid == null ? <div className="text-lg text-muted" title={me || older ? 'No bids in this period' : 'Nothing to compare before Nov 5, when self bids started being recorded per profile'}>—</div> : (
                  <>
                    {big(fmtRate(perBid), fewBids)}
                    {fewBids && sub('Fewer than 30 bids — too few to rank')}
                  </>
                )}
                <CompareLine mine={perBid} yours={yours?.interviewsPerBid} all={all?.interviewsPerBid} bench={bench} fmt={fmtRate} />
              </Card>

              <Card title="Resume score">
                {tailor?.avg == null
                  ? <div className="text-lg text-muted" title="No scored resumes in this period">—</div>
                  : big(fmtScore(tailor))}
                {sub(`${fmtCount(m.tailoredResumes)} tailored`)}
                <CompareLine mine={tailor?.avg} yours={yours?.tailorScore.avg} all={all?.tailorScore.avg} bench={bench}
                  fmt={scoreText} />
              </Card>
            </div>

            {points.length === 0 ? (
              <EmptyState compact title="No days in this range yet" description="Pick a longer range to see bids and interviews over time." />
            ) : (
              <div>
                <h3 className="form-label mb-1">Bids per {unit}</h3>
                <div
                  className="h-[220px]"
                  role="img"
                  aria-label={`Self and bidder bids per ${unit}${view === 'week' ? ' with the interview rate' : ''}, ${range}. The table below lists every value.`}
                >
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
                      <CartesianGrid stroke={chart.grid} vertical={false} />
                      <XAxis dataKey="label" {...axis} minTickGap={12} />
                      <YAxis yAxisId="bids" allowDecimals={false} {...axis} width={40} />
                      {view === 'week' && (
                        <YAxis yAxisId="rate" orientation="right" {...axis} width={44}
                          tickFormatter={(v: number) => `${Math.round(v * 1000) / 10}%`} />
                      )}
                      {tooltip}
                      <Legend wrapperStyle={{ fontSize: 12, color: chart.axis }} />
                      <Bar yAxisId="bids" dataKey="selfBids" name="Self" stackId="bids" fill={c.bids} isAnimationActive={false} />
                      <Bar yAxisId="bids" dataKey="bidderBids" name="Bidder" stackId="bids" fill={c.bids}
                        fillOpacity={FADED_OPACITY} isAnimationActive={false} />
                      {view === 'week' && (
                        <Line yAxisId="rate" dataKey="rate" name="Interview rate" type="linear" stroke={c.interviews}
                          strokeWidth={2} dot={{ r: 3, fill: c.interviews }} connectNulls={false} isAnimationActive={false} />
                      )}
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}

            <details className="border-t border-zinc-200 pt-4 dark:border-zinc-800" onToggle={(e) => e.currentTarget.open && setMoreOpened(true)}>
              <summary className="cursor-pointer select-none text-sm font-medium text-strong">More numbers</summary>
              {moreOpened && (
                <div className="mt-4 space-y-4">
                  <AttentionList lines={lines} />
                  {points.length > 0 && (
                    <div>
                      <h3 className="form-label mb-1">Interviews per {unit}{byType ? ' by round type' : ''}</h3>
                      <div
                        className="h-[200px]"
                        role="img"
                        aria-label={`Interview rounds per ${unit}${byType ? ' by round type' : ' (total, self, caller)'}, ${range}. The table below lists every value.`}
                      >
                        <ResponsiveContainer width="100%" height="100%">
                          {byType ? (
                            <BarChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
                              <CartesianGrid stroke={chart.grid} vertical={false} />
                              <XAxis dataKey="label" {...axis} minTickGap={12} />
                              <YAxis allowDecimals={false} {...axis} width={40} />
                              {tooltip}
                              <Legend wrapperStyle={{ fontSize: 12, color: chart.axis }} />
                              {ROUND_KEYS.map((k) => (
                                <Bar key={k} dataKey={k} name={ROUND_LABELS[k]} stackId="rounds" fill={c[k]} isAnimationActive={false} />
                              ))}
                            </BarChart>
                          ) : (
                            <LineChart data={points} margin={{ top: 8, right: 4, bottom: 0, left: 4 }}>
                              <CartesianGrid stroke={chart.grid} vertical={false} />
                              <XAxis dataKey="label" {...axis} minTickGap={12} />
                              <YAxis allowDecimals={false} {...axis} width={40} />
                              {tooltip}
                              <Legend wrapperStyle={{ fontSize: 12, color: chart.axis }} />
                              <Line dataKey="interviews" name="Total" type="linear" stroke={c.interviews} strokeWidth={2}
                                dot={view === 'week' ? { r: 3, fill: c.interviews } : false} isAnimationActive={false} />
                              <Line dataKey="selfInterviews" name="Self" type="linear" stroke={c.self} strokeWidth={1.5}
                                dot={view === 'week' ? { r: 2.5, fill: c.self } : false} isAnimationActive={false} />
                              <Line dataKey="callerInterviews" name="Caller" type="linear" stroke={c.caller} strokeWidth={1.5}
                                strokeDasharray="4 3" dot={view === 'week' ? { r: 2.5, fill: c.caller } : false} isAnimationActive={false} />
                            </LineChart>
                          )}
                        </ResponsiveContainer>
                      </div>
                    </div>
                  )}
                  {m.rounds && <RoundsTable rounds={m.rounds} range={range} color={c.self} />}
                  {compare && <CompareTable compare={compare} bench={bench} range={range} />}
                  <ScoreTrendChart accountId={accountId} />
                  {points.length > 0 && (
                    <div>
                      <h3 className="form-label mb-1">{view === 'day' ? 'Day by day' : 'Week by week'}</h3>
                      <div className="table-wrap max-h-96 overflow-y-auto overscroll-contain">
                        <table className="min-w-full text-sm">
                          <thead className="table-head sticky top-0">
                            <tr>
                              <th className="px-4 py-2.5">{view === 'day' ? 'Day' : 'Week of'}</th>
                              <th className="px-4 py-2.5 text-right">Self bids</th>
                              <th className="px-4 py-2.5 text-right">Bidder bids</th>
                              <th className="px-4 py-2.5 text-right">Total bids</th>
                              <th className="px-4 py-2.5 text-right">Self interviews</th>
                              <th className="px-4 py-2.5 text-right">Caller interviews</th>
                              <th className="px-4 py-2.5 text-right">Interview rate</th>
                              {byType && ROUND_KEYS.map((k) => <th key={k} className="px-4 py-2.5 text-right">{ROUND_LABELS[k]}</th>)}
                            </tr>
                          </thead>
                          <tbody className="tabular-nums">
                            {points.toReversed().map((p) => (
                              <tr key={p.date} className="border-t border-zinc-100 dark:border-zinc-800">
                                <td className="px-4 py-2 whitespace-nowrap">{p.label}</td>
                                <td className="px-4 py-2 text-right">{p.selfBids}</td>
                                <td className="px-4 py-2 text-right">{p.bidderBids}</td>
                                <td className="px-4 py-2 text-right font-medium text-strong">{p.bids}</td>
                                <td className="px-4 py-2 text-right">{p.selfInterviews}</td>
                                <td className="px-4 py-2 text-right">{p.callerInterviews}</td>
                                <td className="px-4 py-2 text-right">{p.rate == null ? '' : fmtRate(p.rate)}</td>
                                {byType && ROUND_KEYS.map((k) => <td key={k} className="px-4 py-2 text-right">{p[k]}</td>)}
                              </tr>
                            ))}
                            <tr className="border-t border-zinc-200 font-medium text-strong dark:border-zinc-700">
                              <td className="px-4 py-2">Total</td>
                              <td className="px-4 py-2 text-right">{fmtCount(m.selfBids)}</td>
                              <td className="px-4 py-2 text-right">{fmtCount(m.bidderBids)}</td>
                              <td className="px-4 py-2 text-right">{fmtCount(m.bids)}</td>
                              <td className="px-4 py-2 text-right">{fmtCount(m.selfInterviews)}</td>
                              <td className="px-4 py-2 text-right">{fmtCount(m.callerInterviews)}</td>
                              <td className="px-4 py-2 text-right">{m.bids ? fmtRate(m.interviews / m.bids) : ''}</td>
                              {byType && ROUND_KEYS.map((k) => (
                                <td key={k} className="px-4 py-2 text-right">{fmtCount(points.reduce((n, p) => n + (p[k] ?? 0), 0))}</td>
                              ))}
                            </tr>
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </details>
          </>
        )}
      </section>
    </div>
  );
}
