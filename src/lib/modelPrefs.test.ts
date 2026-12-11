import { describe, expect, it } from 'vitest';
import type { ModelPrefs, PrefModelOption, PrefTask, TaskModelPrefs } from '../api/endpoints';
import {
  AUTO,
  fallbackProblem,
  formFromServer,
  formIsDirty,
  modelsOf,
  pickForProvider,
  providerOf,
  toUpdate,
} from './modelPrefs';

function model(id: string, over: Partial<PrefModelOption> = {}): PrefModelOption {
  const provider = id.startsWith('openai:') ? 'openai' : 'anthropic';
  return {
    id,
    label: id.split(':')[1],
    provider,
    tier: 'balanced',
    bestFor: 'x',
    estCostUsd: 0.05,
    isDefault: false,
    recommended: false,
    tag: '',
    priceInPerM: 2,
    priceOutPerM: 10,
    ...over,
  };
}

const MODELS = [
  model('anthropic:haiku', { recommended: true }),
  model('anthropic:sonnet'),
  model('anthropic:opus'),
  model('openai:luna', { recommended: true }),
  model('openai:mini'),
];

function task(name: PrefTask, over: Partial<TaskModelPrefs> = {}): TaskModelPrefs {
  return {
    task: name,
    default: null,
    fallback: null,
    defaultUnavailable: false,
    fallbackUnavailable: false,
    serverDefaultId: 'anthropic:haiku',
    defaultId: 'anthropic:haiku',
    typicalRun: { inputTokens: 6000, outputTokens: 5000 },
    providers: [
      { id: 'anthropic', label: 'Anthropic' },
      { id: 'openai', label: 'OpenAI' },
    ],
    models: MODELS,
    ...over,
  };
}

function prefs(over: Partial<Record<PrefTask, Partial<TaskModelPrefs>>> = {}): ModelPrefs {
  return {
    tasks: {
      resume: task('resume', over.resume),
      cover_letter: task('cover_letter', over.cover_letter),
      screening: task('screening', over.screening),
    },
  };
}

describe('formFromServer', () => {
  it('starts every task on what is saved, automatic where nothing is', () => {
    const form = formFromServer(prefs({ resume: { default: 'anthropic:opus', fallback: 'openai:luna' } }));
    expect(form.resume).toEqual({ default: 'anthropic:opus', fallback: 'openai:luna' });
    expect(form.cover_letter).toEqual({ default: null, fallback: null });
  });

  it('shows a saved model that can no longer run as automatic', () => {
    const form = formFromServer(prefs({ resume: { default: 'openai:gone', fallback: 'openai:luna', defaultUnavailable: true } }));
    expect(form.resume.default).toBeNull();
    expect(form.resume.fallback).toBe('openai:luna');
  });
});

describe('formIsDirty / toUpdate', () => {
  it('is clean right after loading', () => {
    const data = prefs({ resume: { default: 'anthropic:opus', fallback: null } });
    expect(formIsDirty(formFromServer(data), data)).toBe(false);
    expect(toUpdate(formFromServer(data), data)).toEqual({});
  });

  it('sends only the tasks that changed, each as a whole pair', () => {
    const data = prefs({ resume: { default: 'anthropic:opus', fallback: 'openai:luna' } });
    const form = formFromServer(data);
    form.resume = { ...form.resume, fallback: null };
    form.screening = { default: 'anthropic:sonnet', fallback: null };
    expect(formIsDirty(form, data)).toBe(true);
    expect(toUpdate(form, data)).toEqual({
      resume: { default: 'anthropic:opus', fallback: null },
      screening: { default: 'anthropic:sonnet', fallback: null },
    });
  });

  it('counts a saved model that can no longer run as a change, so saving clears it', () => {
    const data = prefs({ resume: { default: 'openai:gone', defaultUnavailable: true } });
    const form = formFromServer(data);
    expect(formIsDirty(form, data)).toBe(true);
    expect(toUpdate(form, data)).toEqual({ resume: { default: null, fallback: null } });
  });

  it('switching back to the saved pick is clean again', () => {
    const data = prefs({ resume: { default: 'anthropic:opus' } });
    const form = formFromServer(data);
    form.resume = { default: 'anthropic:sonnet', fallback: null };
    expect(formIsDirty(form, data)).toBe(true);
    form.resume = { default: 'anthropic:opus', fallback: null };
    expect(formIsDirty(form, data)).toBe(false);
  });
});

describe('providers and models', () => {
  const t = task('resume');

  it('reads a pick\'s provider; no pick is automatic', () => {
    expect(providerOf(t.models, 'openai:mini')).toBe('openai');
    expect(providerOf(t.models, null)).toBe(AUTO);
    expect(providerOf(t.models, 'openai:unknown')).toBe(AUTO);
  });

  it('lists one provider\'s models in the server\'s order', () => {
    expect(modelsOf(t, 'anthropic').map((m) => m.id)).toEqual(['anthropic:haiku', 'anthropic:sonnet', 'anthropic:opus']);
    expect(modelsOf(t, AUTO)).toEqual([]);
  });

  it('a provider switch lands on its recommended model', () => {
    expect(pickForProvider(t, 'openai', null)).toBe('openai:luna');
    expect(pickForProvider(t, 'anthropic', null)).toBe('anthropic:haiku');
  });

  it('a provider switch for the fallback skips the model already chosen as the default', () => {
    expect(pickForProvider(t, 'anthropic', 'anthropic:haiku')).toBe('anthropic:sonnet');
    expect(pickForProvider(t, 'openai', 'openai:luna')).toBe('openai:mini');
  });

  it('falls back to the first model when none is recommended, and to automatic when none is left', () => {
    const plain = task('resume', { models: [model('openai:a'), model('openai:b')] });
    expect(pickForProvider(plain, 'openai', null)).toBe('openai:a');
    const single = task('resume', { models: [model('openai:a', { recommended: true })] });
    expect(pickForProvider(single, 'openai', 'openai:a')).toBeNull();
    expect(pickForProvider(single, 'anthropic', null)).toBeNull();
  });
});

describe('fallbackProblem', () => {
  it('names the problem when the fallback is the default model', () => {
    expect(fallbackProblem({ default: 'anthropic:opus', fallback: 'anthropic:opus' })).toBe(
      'Pick a different model than the default.',
    );
  });

  it('is fine with two different models, or with either one automatic', () => {
    expect(fallbackProblem({ default: 'anthropic:opus', fallback: 'openai:luna' })).toBeNull();
    expect(fallbackProblem({ default: null, fallback: 'openai:luna' })).toBeNull();
    expect(fallbackProblem({ default: 'anthropic:opus', fallback: null })).toBeNull();
    expect(fallbackProblem({ default: null, fallback: null })).toBeNull();
  });
});
