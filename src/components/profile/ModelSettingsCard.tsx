import { useId, useRef, useState, type FormEvent } from 'react';
import useSWR, { useSWRConfig } from 'swr';
import { TriangleAlert } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { PrefTask, TaskModelPrefs } from '../../api/endpoints';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { useMediaQuery } from '../../lib/useMediaQuery';
import { formatPricePerM, formatTokens, formatUsd, modelOptionLabel } from '../../lib/modelCost';
import {
  AUTO,
  PREF_TASKS,
  fallbackProblem,
  formFromServer,
  formIsDirty,
  modelsOf,
  pickForProvider,
  providerOf,
  toUpdate,
  type PrefsForm,
} from '../../lib/modelPrefs';
import Button from '../Button';
import Segmented from '../Segmented';
import Select from '../Select';
import { EmptyState, ErrorState } from '../states';
import { SkeletonText } from '../LoadingSpinner';

const TIER_LABEL = { budget: 'Budget', balanced: 'Balanced', premium: 'Premium' } as const;

type Which = 'default' | 'fallback';

const HEADING: Record<Which, string> = { default: 'Default model', fallback: 'Fallback model' };

/**
 * One choice (default or fallback) for one task: a provider control, then that provider's models with the estimated
 * cost of a run in each option's text. "Automatic" means nothing is saved and the server decides.
 */
function ModelPick({
  taskLabel,
  which,
  t,
  value,
  avoid,
  problem,
  disabled,
  compact,
  onChange,
}: {
  taskLabel: string;
  which: Which;
  t: TaskModelPrefs;
  value: string | null;
  /** The model that can't be picked here (the default, when choosing the fallback). */
  avoid: string | null;
  problem: string | null;
  disabled: boolean;
  /** Narrow screen: option text without the tag, so the closed select keeps the price in view. */
  compact: boolean;
  onChange: (id: string | null) => void;
}) {
  const uid = useId();
  const headingId = `${uid}-heading`;
  const detailId = `${uid}-detail`;
  const problemId = `${uid}-problem`;
  const provider = providerOf(t.models, value);
  const options = modelsOf(t, provider);
  const selected = t.models.find((m) => m.id === value);
  const serverDefault = t.models.find((m) => m.id === t.serverDefaultId);

  const providerOptions = [{ value: AUTO, label: 'Automatic' }, ...t.providers.map((p) => ({ value: p.id, label: p.label }))];

  return (
    <div role="group" aria-labelledby={headingId} className="min-w-0 space-y-3">
      <p id={headingId} className="form-label">
        {HEADING[which]}
      </p>
      <Segmented
        size="sm"
        label={`${taskLabel} ${which} provider`}
        hideLabel
        value={provider}
        options={providerOptions}
        disabled={disabled}
        onChange={(next) => onChange(next === AUTO ? null : pickForProvider(t, next, which === 'fallback' ? avoid : null))}
      />
      {provider === AUTO ? (
        <p id={detailId} className="hint">
          {which === 'default'
            ? serverDefault
              ? `Uses ${serverDefault.label} (about ${formatUsd(serverDefault.estCostUsd)} a run) unless a page picks another model.`
              : 'The server picks the model.'
            : 'If the default model fails, the server tries its own default next, then OpenAI’s recommended model.'}
        </p>
      ) : (
        <>
          <Select
            id={`${uid}-select`}
            ariaLabel={`${taskLabel} ${which} model`}
            value={value ?? ''}
            onChange={(id) => onChange(id)}
            disabled={disabled}
            invalid={!!problem}
            ariaDescribedBy={[selected ? detailId : '', problem ? problemId : ''].filter(Boolean).join(' ') || undefined}
            options={options.map((m) => ({
              value: m.id,
              label: m.id === avoid ? `${modelOptionLabel(m, compact)} · already the default` : modelOptionLabel(m, compact),
              disabled: m.id === avoid,
            }))}
          />
          {selected && (
            <div id={detailId} className="space-y-0.5 text-xs text-zinc-600 dark:text-zinc-400">
              <p>{selected.bestFor}</p>
              <p className="tabular-nums">
                {[compact ? selected.tag : '', TIER_LABEL[selected.tier]].filter(Boolean).join(' · ')} · {formatPricePerM(selected.priceInPerM)} in ·{' '}
                {formatPricePerM(selected.priceOutPerM)} out per 1M tokens
              </p>
            </div>
          )}
        </>
      )}
      {problem && (
        <p id={problemId} role="alert" className="text-xs text-red-700 dark:text-red-400">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Account settings > Models: the default and fallback model for resumes, cover letters and Q&A answers. */
export default function ModelSettingsCard() {
  const titleId = useId();
  const title = useRef<HTMLHeadingElement>(null);
  // Below 30rem the closed select clips long option text: the tag moves from the option to the line beneath it.
  const compact = useMediaQuery('(max-width: 30rem)');
  const { mutate: mutateAll } = useSWRConfig();
  // An edit form: a refetch on focus would be a surprise under the person's hands.
  const { data, error, isValidating, mutate } = useSWR('profile-model-preferences', () => api.getModelPreferences(), {
    revalidateOnFocus: false,
    revalidateOnReconnect: false,
  });
  // Only what the person changed; null = the form shows what is saved.
  const [draft, setDraft] = useState<PrefsForm | null>(null);
  const [submitted, setSubmitted] = useState(false);

  const form = draft ?? (data ? formFromServer(data) : null);
  // Also true with no edits when a saved model can't be used any more: the form shows automatic, saving clears it.
  const dirty = !!(form && data && formIsDirty(form, data));

  function edit(task: PrefTask, which: Which, id: string | null) {
    if (!form) return;
    setDraft({ ...form, [task]: { ...form[task], [which]: id } });
  }

  const save = useAsyncAction(
    async () => {
      if (!form || !data) return undefined;
      const next = await api.updateModelPreferences(toUpdate(form, data));
      await mutate(next, { revalidate: false });
      setDraft(null);
      setSubmitted(false);
      // The model pickers on the Resume, Jobs and Interviews pages start on the new default.
      await mutateAll((key) => Array.isArray(key) && key[0] === 'resume-models');
      title.current?.focus(); // the button that was pressed is disabled now
      return next;
    },
    { success: 'Model settings saved', error: "Couldn't save your model settings" },
  );

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!form || !data) return;
    setSubmitted(true);
    const bad = PREF_TASKS.find(({ task }) => fallbackProblem(form[task]));
    if (bad) {
      // Validated on submit, not while choosing; the person lands on the first field to fix. (The only problem is a
      // fallback equal to the default, so that is the field; it is in the DOM already, aria-invalid is not yet.)
      document.querySelector<HTMLElement>(`[data-task="${bad.task}"] select[aria-label$="fallback model"]`)?.focus();
      return;
    }
    void save.run();
  }

  function discard() {
    setDraft(null);
    setSubmitted(false);
    title.current?.focus();
  }

  const nothingToPick = !!data && PREF_TASKS.every(({ task }) => data.tasks[task].models.length === 0);

  return (
    <section id="model-settings" aria-labelledby={titleId} className="card mt-4">
      <div className="mb-4">
        <h2 id={titleId} ref={title} tabIndex={-1} className="card-title outline-none">
          Model settings
        </h2>
        <p className="text-sm text-muted">
          Choose which AI model writes your resumes, cover letters and Q&amp;A answers. If the default model fails, the
          fallback model takes over. Prices are estimates for a typical run.
        </p>
      </div>

      {!data && error ? (
        <ErrorState
          compact
          title="Couldn't load your model settings"
          error={error}
          onRetry={() => void mutate()}
          retrying={isValidating}
        />
      ) : !data || !form ? (
        // Shaped like the settings below, so nothing moves when they arrive.
        <div>
          <p role="status" className="sr-only">
            Loading your model settings…
          </p>
          <div aria-hidden="true" className="space-y-8">
            {PREF_TASKS.map(({ task }) => (
              <div key={task} className="space-y-3">
                <SkeletonText lines={1} className="max-w-[8rem]" />
                <div className="grid gap-6 md:grid-cols-2">
                  <div className="skeleton h-24 animate-pulse" />
                  <div className="skeleton h-24 animate-pulse" />
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : nothingToPick ? (
        <EmptyState
          compact
          title="No models are available yet"
          description="No AI provider is connected on this server. Ask an admin to add one, then come back here."
        />
      ) : (
        <form onSubmit={onSubmit} noValidate aria-labelledby={titleId} className="space-y-8">
          {PREF_TASKS.map(({ task, label, what }) => {
            const t = data.tasks[task];
            const pick = form[task];
            const problem = submitted ? fallbackProblem(pick) : null;
            return (
              <fieldset key={task} data-task={task} className="min-w-0 space-y-3">
                <legend className="card-title">{label}</legend>
                <p className="hint">
                  {what}. A typical run is about {formatTokens(t.typicalRun.inputTokens)} tokens in and{' '}
                  {formatTokens(t.typicalRun.outputTokens)} out.
                </p>
                {(t.defaultUnavailable || t.fallbackUnavailable) && (
                  <p className="flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300">
                    <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
                    <span>
                      The {t.defaultUnavailable && t.fallbackUnavailable ? 'default and fallback models' : t.defaultUnavailable ? 'default model' : 'fallback model'}{' '}
                      you saved can’t be used any more. Choose another, or save to go back to automatic.
                    </span>
                  </p>
                )}
                {t.models.length === 0 ? (
                  <p className="hint">No models are available for this yet.</p>
                ) : (
                  <div className="grid gap-6 md:grid-cols-2">
                    <ModelPick
                      taskLabel={label}
                      which="default"
                      t={t}
                      value={pick.default}
                      avoid={null}
                      problem={null}
                      disabled={save.pending}
                      compact={compact}
                      onChange={(id) => edit(task, 'default', id)}
                    />
                    <ModelPick
                      taskLabel={label}
                      which="fallback"
                      t={t}
                      value={pick.fallback}
                      avoid={pick.default}
                      problem={problem}
                      disabled={save.pending}
                      compact={compact}
                      onChange={(id) => edit(task, 'fallback', id)}
                    />
                  </div>
                )}
              </fieldset>
            );
          })}

          <div className="flex flex-wrap items-center gap-3 border-t border-zinc-200/80 pt-5 dark:border-zinc-800">
            <Button type="submit" busy={save.pending} busyLabel="Saving…" disabled={!dirty}>
              Save changes
            </Button>
            <Button variant="outline" disabled={!draft || save.pending} onClick={discard}>
              Discard changes
            </Button>
            {draft && dirty && <span className="hint">You have unsaved changes.</span>}
          </div>
          <p className="hint">
            Prices are the providers’ list prices; a run costs more with a long job description or resume. A page that
            lets you pick a model for one run starts on your default.
          </p>
        </form>
      )}
    </section>
  );
}
