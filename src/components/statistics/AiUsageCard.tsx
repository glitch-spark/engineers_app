import { Fragment, useMemo, useState } from 'react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import { formatUsd } from '../../lib/modelCost';
import MultiSelect from '../MultiSelect';
import Segmented from '../Segmented';
import { EmptyState, ErrorState } from '../states';
import { RefreshSpinner } from '../insights/loadParts';
import { aiUsageDates, aiUsageRange, viewerTimeZone } from '../../lib/aiUsagePeriod';
import { DETAIL_OF, groupRows, type GroupBy, type UsageGroup } from '../../lib/aiUsageBreakdown';
import { FilterField } from '../filters/FilterBar';
import { StatsFilterBar, statsList, useStatsFilters } from './statsFilters';

const FEATURE_LABELS: Record<string, string> = {
  resume: 'Resume',
  cover_letter: 'Cover letter',
  screening: 'Screening answers',
  job_extract: 'Job posting extraction',
  eval_resume: 'Eval: resume',
  eval_judge: 'Eval: judge',
  interview_extract: 'Interview: questions',
  interview_score: 'Interview: scoring',
  interview_analyze: 'Interview: analysis',
  analyze_chat: 'Analysis chat',
  ai_review: 'AI review',
  interview_chat: 'Interview chat',
  other: 'Other',
};
const featureLabel = (key: string) => FEATURE_LABELS[key] ?? key;
const modelLabel = (key: string) => key || 'Unknown model';
const PROVIDER_LABELS: Record<string, string> = { anthropic: 'Claude', openai: 'OpenAI' };
const providerLabel = (key: string) => PROVIDER_LABELS[key] ?? (key || 'Unknown provider');

const GROUPS: { value: GroupBy; label: string }[] = [
  { value: 'user', label: 'User' },
  { value: 'provider', label: 'Provider' },
  { value: 'feature', label: 'Feature' },
  { value: 'model', label: 'Model' },
];
const groupName = (by: GroupBy, g: UsageGroup) =>
  by === 'user' ? g.name : by === 'provider' ? providerLabel(g.key) : by === 'feature' ? featureLabel(g.key) : modelLabel(g.key);

// Provider colours: orange / blue differ in lightness too, so they read apart without hue.
const PROVIDERS = [
  // The amounts stay neutral text (an orange or red amount reads like an error); only the bars and pills carry the hue.
  { key: 'anthropic', bar: 'bg-orange-500', text: 'text-zinc-700 dark:text-zinc-300', pill: 'bg-orange-50 text-orange-800 dark:bg-orange-950/50 dark:text-orange-300' },
  { key: 'openai', bar: 'bg-blue-600', text: 'text-zinc-700 dark:text-zinc-300', pill: 'bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300' },
] as const;
const pillOf = (providers: string[]) =>
  providers.length === 1 ? PROVIDERS.find((p) => p.key === providers[0])?.pill ?? 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300'
    : 'bg-zinc-100 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300';

const count = new Intl.NumberFormat('en-US');
const usd = (v: number) => (v === 0 ? '$0.00' : formatUsd(v));
const pct = (part: number, whole: number) => (whole ? `${((part / whole) * 100).toFixed(1)}%` : '—');
const NUM = 'px-3 py-2 text-right tabular-nums';

/** AI spend for every user, grouped by user / provider / feature / model, with the Claude vs OpenAI split. */
export default function AiUsageCard() {
  const f = useStatsFilters('ai');
  const users = useMemo(() => statsList(f.values.users), [f.values.users]);
  const features = useMemo(() => statsList(f.values.features), [f.values.features]);
  const models = useMemo(() => statsList(f.values.models), [f.values.models]);
  const providers = useMemo(() => statsList(f.values.providers), [f.values.providers]);
  const [groupBy, setGroupBy] = useState<GroupBy>('user');
  const [open, setOpen] = useState<string | null>(null);

  const tz = viewerTimeZone();
  const customError = f.rangeError;
  const range = f.range ? aiUsageRange(aiUsageDates(f.value.preset, f.range, f.today)) : null;
  const filtered = users.length + features.length + models.length + providers.length > 0;

  const { data, error, isLoading, isValidating, mutate } = useSWR(
    range
      ? ['ai-usage', range.from, range.to, tz, users.join(','), features.join(','), models.join(','), providers.join(',')]
      : null,
    () =>
      api.getAiUsage({
        from: range!.from, to: range!.to, tz, userId: users, feature: features, model: models, provider: providers,
      }),
    { keepPreviousData: true },
  );

  // A filter change keeps the last report on screen (dimmed) until the next arrives: `isLoading` stays true for a new
  // key even while SWR hands back the kept data, so it can't decide between skeleton and data (that is `data`'s job).
  const refreshing = isLoading && !!data;
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const groups = useMemo(() => groupRows(rows, groupBy), [rows, groupBy]);
  const byProvider = useMemo(() => new Map(groupRows(rows, 'provider').map((g) => [g.key, g])), [rows]);
  const topSpender = useMemo(() => groupRows(rows, 'user').find((g) => g.key !== 'unattributed'), [rows]);

  const onlyProvider = providers.length === 1 ? providers[0] : null;
  const showPivot = groupBy !== 'provider' && !onlyProvider;
  const changeGroup = (by: GroupBy) => {
    setGroupBy(by);
    setOpen(null);
  };
  const totals = data?.totals;
  const largest = groups[0]?.costUsd ?? 0;
  const claudeTotal = byProvider.get('anthropic')?.costUsd ?? 0;
  const openaiTotal = byProvider.get('openai')?.costUsd ?? 0;
  const cols = showPivot ? 7 : 5;

  const selects = (
    <>
      <FilterField label="Users" htmlFor="ai-usage-users" width="w-56">
        <MultiSelect
          id="ai-usage-users"
          value={users}
          onChange={(v) => f.patch({ users: v.join(',') })}
          options={(data?.options.users ?? []).map((u) => ({ value: u.id, label: u.name }))}
          placeholder="All users"
        />
      </FilterField>
      <FilterField label="Features" htmlFor="ai-usage-features" width="w-56">
        <MultiSelect
          id="ai-usage-features"
          value={features}
          onChange={(v) => f.patch({ features: v.join(',') })}
          options={(data?.options.features ?? []).map((key) => ({ value: key, label: featureLabel(key) }))}
          placeholder="All features"
        />
      </FilterField>
      <FilterField label="Providers" htmlFor="ai-usage-providers" width="w-44">
        <MultiSelect
          id="ai-usage-providers"
          value={providers}
          onChange={(v) => f.patch({ providers: v.join(',') })}
          options={(data?.options.providers ?? []).map((p) => ({ value: p, label: providerLabel(p) }))}
          placeholder="All providers"
        />
      </FilterField>
      <FilterField label="Models" htmlFor="ai-usage-models" width="w-56">
        <MultiSelect
          id="ai-usage-models"
          value={models}
          onChange={(v) => f.patch({ models: v.join(',') })}
          options={(data?.options.models ?? []).map((m) => ({ value: m, label: modelLabel(m) }))}
          placeholder="All models"
        />
      </FilterField>
    </>
  );

  return (
    <div className="space-y-4">
      <StatsFilterBar f={f} before={selects}>
        {refreshing && <RefreshSpinner label="Loading AI usage…" className="mb-2.5" />}
      </StatsFilterBar>
      <section className="panel refresh-region p-4 space-y-4" aria-busy={refreshing || undefined}>
        <div>
          <h2 className="card-title">AI usage</h2>
          <p className="text-xs text-muted">Times in {tz}</p>
        </div>

        {customError ? (
          <p className="text-sm text-muted">{customError}</p>
        ) : error ? (
          // Any error, even with older data kept by SWR: that data belongs to the previous selection.
          <ErrorState compact title="Couldn't load AI usage" error={error} onRetry={() => void mutate()} retrying={isValidating} />
        ) : !data || !totals ? (
          // First load only: shaped like the tiles and the table.
          <div className="space-y-3" aria-busy="true">
            <span role="status" className="sr-only">Loading AI usage…</span>
            <div aria-hidden="true" className="skeleton h-16 w-full animate-pulse" />
            <div aria-hidden="true" className="skeleton h-[280px] w-full animate-pulse" />
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Tile label="Total cost" value={usd(totals.costUsd)}
                hint={`${count.format(totals.calls)} calls · ${totals.calls ? usd(totals.costUsd / totals.calls) : '—'} avg`} />
              {PROVIDERS.map((p) => {
                const g = byProvider.get(p.key);
                const dimmed = onlyProvider !== null && onlyProvider !== p.key;
                const share = totals.costUsd && g ? (g.costUsd / totals.costUsd) * 100 : 0;
                return (
                  <button
                    key={p.key}
                    type="button"
                    aria-pressed={onlyProvider === p.key}
                    onClick={() => f.patch({ providers: onlyProvider === p.key ? '' : p.key })}
                    className={`rounded-xl border px-3 py-2 text-left transition hover:border-zinc-400 dark:hover:border-zinc-600 ${
                      onlyProvider === p.key ? 'border-zinc-900 dark:border-zinc-100' : 'border-zinc-200 dark:border-zinc-800'
                    } ${dimmed ? 'opacity-50' : ''}`}
                  >
                    <span className="flex items-center gap-1.5 text-xs text-muted">
                      <span aria-hidden className={`h-2.5 w-2.5 rounded-sm ${p.bar}`} />
                      {providerLabel(p.key)}
                      {onlyProvider === p.key && ' · filtered'}
                    </span>
                    <span className="block text-lg font-semibold tabular-nums text-strong">{dimmed || !g ? '—' : usd(g.costUsd)}</span>
                    <span className="block text-xs text-muted">
                      {dimmed ? 'Filtered out' : !g ? 'No calls' : `${pct(g.costUsd, totals.costUsd)} of spend · ${count.format(g.calls)} calls`}
                    </span>
                    <span aria-hidden className="mt-1.5 block h-1.5 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
                      <span className={`block h-full ${p.bar}`} style={{ width: `${dimmed ? 0 : share}%` }} />
                    </span>
                  </button>
                );
              })}
              <Tile label="Top spender" value={topSpender?.name ?? '—'}
                hint={topSpender ? `${usd(topSpender.costUsd)} · ${pct(topSpender.costUsd, totals.costUsd)} of spend` : undefined} />
            </div>
            {(totals.estimatedCostUsd > 0 || totals.unpricedCalls > 0) && (
              <p className="text-xs text-muted">
                {totals.estimatedCostUsd > 0 &&
                  `${usd(totals.estimatedCostUsd)} of this is estimated: it was rebuilt from older records that stored one cost per job, not per step. `}
                {totals.unpricedCalls > 0 &&
                  `${count.format(totals.unpricedCalls)} calls used models without a known price and count as $0.`}
              </p>
            )}

            {rows.length === 0 ? (
              <EmptyState
                compact
                title={filtered ? 'No AI calls match these filters in this period.' : 'No AI calls in this period.'}
                action={filtered ? <button type="button" className="btn-outline btn-sm" onClick={f.clear}>Clear filters</button> : undefined}
              />
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="card-title">Spend by {groupBy}</h3>
                  <Segmented label="Group by" value={groupBy} options={GROUPS} onChange={changeGroup} />
                </div>
                <div className="table-wrap overflow-x-auto">
                  <table className="min-w-full text-sm">
                    <thead className="table-head">
                      <tr>
                        <th scope="col" className="px-3 py-2 text-left font-medium text-strong">
                          {GROUPS.find((g) => g.value === groupBy)!.label}
                        </th>
                        {showPivot && (
                          <>
                            <th scope="col" className={`${NUM} font-medium text-strong`}>Claude</th>
                            <th scope="col" className={`${NUM} font-medium text-strong`}>OpenAI</th>
                          </>
                        )}
                        <th scope="col" className={`${NUM} font-medium text-strong`}>Total</th>
                        <th scope="col" className="px-3 py-2 text-left font-medium text-strong normal-case">Share of spend</th>
                        <th scope="col" className={`${NUM} font-medium text-strong`}>Calls</th>
                        <th scope="col" className={`${NUM} font-medium text-strong`}>Avg / call</th>
                      </tr>
                    </thead>
                    <tbody className="row-divider">
                      {groups.map((g) => {
                        const isOpen = open === g.key;
                        return (
                          <Fragment key={g.key}>
                            <tr className={isOpen ? 'bg-zinc-50 dark:bg-zinc-900/40' : undefined}>
                              <td className="px-3 py-1">
                                <button
                                  type="button"
                                  aria-expanded={isOpen}
                                  onClick={() => setOpen(isOpen ? null : g.key)}
                                  className="flex min-h-[40px] items-center gap-2 text-left font-medium hover:underline"
                                >
                                  <span aria-hidden className={`inline-block w-3 text-muted transition-transform ${isOpen ? 'rotate-90' : ''}`}>›</span>
                                  <span className={g.key === 'unattributed' ? 'italic text-muted' : ''}>{groupName(groupBy, g)}</span>
                                </button>
                              </td>
                              {showPivot && (
                                <>
                                  <td className={`${NUM} ${PROVIDERS[0].text}`}>{usd(g.claude)}</td>
                                  <td className={`${NUM} ${PROVIDERS[1].text}`}>{usd(g.openai)}</td>
                                </>
                              )}
                              <td className={`${NUM} font-semibold`} title={g.estimated ? 'Includes an estimated split' : undefined}>
                                {usd(g.costUsd)}
                                {g.estimated && <span className="text-muted">*</span>}
                              </td>
                              <td className="px-3 py-2">
                                <div className="flex items-center gap-2">
                                  <div aria-hidden className="flex h-2 min-w-[96px] flex-1 overflow-hidden rounded bg-zinc-100 dark:bg-zinc-800">
                                    <div className={PROVIDERS[0].bar} style={{ width: `${largest ? (g.claude / largest) * 100 : 0}%` }} />
                                    <div className={PROVIDERS[1].bar} style={{ width: `${largest ? (g.openai / largest) * 100 : 0}%` }} />
                                  </div>
                                  <span className="w-12 text-right text-xs tabular-nums text-muted">{pct(g.costUsd, totals.costUsd)}</span>
                                </div>
                              </td>
                              <td className={NUM}>{count.format(g.calls)}</td>
                              <td className={`${NUM} text-muted`}>{g.calls ? usd(g.costUsd / g.calls) : '—'}</td>
                            </tr>
                            {isOpen && (
                              <tr>
                                <td colSpan={cols} className="bg-zinc-50 px-3 pb-3 pl-9 dark:bg-zinc-900/40">
                                  <Detail group={g} by={DETAIL_OF[groupBy]} />
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="border-t border-zinc-200 dark:border-zinc-800">
                      <tr className="font-semibold text-strong">
                        <th scope="row" className="px-3 py-2 pl-8 text-left">Total</th>
                        {showPivot && (
                          <>
                            <td className={`${NUM} ${PROVIDERS[0].text}`}>{usd(claudeTotal)}</td>
                            <td className={`${NUM} ${PROVIDERS[1].text}`}>{usd(openaiTotal)}</td>
                          </>
                        )}
                        <td className={NUM}>{usd(totals.costUsd)}</td>
                        <td className="px-3 py-2 text-xs font-medium text-muted">100%</td>
                        <td className={NUM}>{count.format(totals.calls)}</td>
                        <td className={`${NUM} text-muted`}>{totals.calls ? usd(totals.costUsd / totals.calls) : '—'}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                <p className="flex flex-wrap gap-4 text-xs text-muted">
                  {PROVIDERS.map((p) => (
                    <span key={p.key} className="flex items-center gap-1.5">
                      <span aria-hidden className={`h-2.5 w-2.5 rounded-sm ${p.bar}`} />
                      {providerLabel(p.key)}
                    </span>
                  ))}
                  <span>Click a row to see what it is made of · click a provider card to filter to it.</span>
                </p>
                {rows.some((r) => r.estimated) && (
                  <p className="text-xs text-muted">* Includes an estimated screening / cover-letter split.</p>
                )}
              </>
            )}
          </>
        )}
      </section>
    </div>
  );
}

/** One group's rows regrouped by the next dimension (a user's features; a provider's, feature's or model's users). */
function Detail({ group, by }: { group: UsageGroup; by: GroupBy }) {
  const parts = groupRows(group.rows, by);
  const label = GROUPS.find((g) => g.value === by)!.label;
  return (
    <table className="w-full text-xs">
      <caption className="py-2 text-left font-medium text-muted">By {label.toLowerCase()}</caption>
      <thead>
        <tr className="text-muted">
          <th scope="col" className="py-1 pr-3 text-left font-medium">{label}</th>
          <th scope="col" className="py-1 pr-3 text-left font-medium">Provider</th>
          <th scope="col" className="py-1 pr-3 text-left font-medium">Models</th>
          <th scope="col" className="py-1 pr-3 text-right font-medium">Calls</th>
          <th scope="col" className="py-1 pr-3 text-right font-medium">Cost</th>
          <th scope="col" className="py-1 text-right font-medium">% of row</th>
        </tr>
      </thead>
      <tbody className="row-divider">
        {parts.map((d) => (
          <tr key={d.key}>
            <td className={`py-1.5 pr-3 text-sm ${d.key === 'unattributed' ? 'italic text-muted' : ''}`}>{groupName(by, d)}</td>
            <td className="py-1.5 pr-3">
              <span className={`rounded-full px-2 py-0.5 font-semibold ${pillOf(d.providers)}`}>
                {d.providers.length > 1 ? 'Both' : providerLabel(d.providers[0])}
              </span>
            </td>
            <td className="py-1.5 pr-3 font-mono">{d.models.map(modelLabel).join(', ')}</td>
            <td className="py-1.5 pr-3 text-right tabular-nums">{count.format(d.calls)}</td>
            <td className="py-1.5 pr-3 text-right font-semibold tabular-nums">{usd(d.costUsd)}</td>
            <td className="py-1.5 text-right tabular-nums text-muted">{pct(d.costUsd, group.costUsd)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 px-3 py-2 dark:border-zinc-800">
      <p className="text-xs text-muted">{label}</p>
      <p className="text-lg font-semibold tabular-nums text-strong">{value}</p>
      {hint && <p className="text-xs text-muted">{hint}</p>}
    </div>
  );
}
