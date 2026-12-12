// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import useSWR, { SWRConfig } from 'swr';
import type { ModelPrefs, PrefModelOption, PrefTask, TaskModelPrefs } from '../../api/endpoints';

const api = vi.hoisted(() => ({
  getModelPreferences: vi.fn(),
  updateModelPreferences: vi.fn(),
  listResumeModels: vi.fn(),
}));
vi.mock('../../api/endpoints', () => api);

import ModelSettingsCard from './ModelSettingsCard';

const HAIKU = 'anthropic:claude-haiku-5-5';
const SONNET = 'anthropic:claude-sonnet-5-5';
const LUNA = 'openai:gpt-6-luna';

function model(id: string, label: string, over: Partial<PrefModelOption>): PrefModelOption {
  return {
    id,
    label,
    provider: id.startsWith('openai') ? 'openai' : 'anthropic',
    tier: 'balanced',
    bestFor: `${label} is good at things`,
    estCostUsd: 0.062,
    isDefault: false,
    recommended: false,
    tag: '',
    priceInPerM: 2,
    priceOutPerM: 10,
    ...over,
  };
}

const MODELS: PrefModelOption[] = [
  model(HAIKU, 'Haiku 5.5', { tier: 'budget', recommended: true, tag: 'Cheapest', estCostUsd: 0.0031, priceInPerM: 0.1, priceOutPerM: 0.5 }),
  model(SONNET, 'Sonnet 5.5', { tag: 'Best value' }),
  model(LUNA, 'GPT-6 Luna', { tier: 'budget', recommended: true, tag: 'Cheapest', estCostUsd: 0.0031, priceInPerM: 0.1, priceOutPerM: 0.5 }),
];

function task(name: PrefTask, over: Partial<TaskModelPrefs> = {}): TaskModelPrefs {
  return {
    task: name,
    default: null,
    fallback: null,
    defaultUnavailable: false,
    fallbackUnavailable: false,
    serverDefaultId: HAIKU,
    defaultId: HAIKU,
    typicalRun: name === 'cover_letter' ? { inputTokens: 21000, outputTokens: 1700 } : { inputTokens: 6000, outputTokens: 5000 },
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
    tasks: { resume: task('resume', over.resume), cover_letter: task('cover_letter', over.cover_letter), screening: task('screening', over.screening) },
  };
}

function renderCard(extra?: React.ReactNode) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <ModelSettingsCard />
      {extra}
    </SWRConfig>,
  );
}

const fieldset = (name: string) => screen.getByRole('group', { name });
const pickGroup = (name: string, which: 'Default model' | 'Fallback model') => within(fieldset(name)).getByRole('group', { name: which });
const select = (name: string) => screen.getByRole('combobox', { name }) as HTMLSelectElement;
const save = () => screen.getByRole('button', { name: /Save changes|Saving…/ });

async function ready() {
  await screen.findByRole('group', { name: 'Resume' });
}

beforeEach(() => {
  api.getModelPreferences.mockResolvedValue(prefs());
  api.updateModelPreferences.mockImplementation(async () => prefs());
  api.listResumeModels.mockResolvedValue({ models: [] });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('Model settings card', () => {
  it('announces loading, then lists the three tasks with each choice on automatic', async () => {
    renderCard();
    expect(screen.getByRole('status').textContent).toContain('Loading your model settings');
    await ready();
    expect(['Resume', 'Cover letter', 'Q&A answers'].every((n) => !!fieldset(n))).toBe(true);
    // Nothing saved: both choices are automatic, and the text says what that means.
    const resumeDefault = pickGroup('Resume', 'Default model');
    expect(within(resumeDefault).getByRole('radio', { name: 'Automatic' }).getAttribute('aria-checked')).toBe('true');
    expect(resumeDefault.textContent).toContain('Uses Haiku 5.5 (about $0.003 a run)');
    expect(pickGroup('Resume', 'Fallback model').textContent).toContain('the server tries its own default next');
    // What a run is priced on.
    expect(fieldset('Cover letter').textContent).toContain('about 21,000 tokens in and 1,700 out');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect((save() as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows each model with its estimated cost in the dropdown and its list price beneath', async () => {
    renderCard();
    await ready();
    fireEvent.click(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'Anthropic' }));
    const dropdown = select('Resume default model');
    expect(dropdown.value).toBe(HAIKU); // the provider's recommended model
    expect([...dropdown.options].map((o) => o.textContent)).toEqual([
      'Haiku 5.5 · Cheapest · ~$0.003/run',
      'Sonnet 5.5 · Best value · ~$0.06/run',
    ]);
    expect(pickGroup('Resume', 'Default model').textContent).toContain('Budget · $0.10 in · $0.50 out per 1M tokens');
    fireEvent.change(dropdown, { target: { value: SONNET } });
    expect(pickGroup('Resume', 'Default model').textContent).toContain('Balanced · $2 in · $10 out per 1M tokens');
  });

  it('on a narrow screen the option text drops the tag, so the closed select keeps the price, and the line beneath carries it', async () => {
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: true, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    }));
    try {
      renderCard();
      await ready();
      fireEvent.click(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'Anthropic' }));
      expect([...select('Resume default model').options].map((o) => o.textContent)).toEqual([
        'Haiku 5.5 · ~$0.003/run',
        'Sonnet 5.5 · ~$0.06/run',
      ]);
      expect(pickGroup('Resume', 'Default model').textContent).toContain('Cheapest · Budget · $0.10 in · $0.50 out per 1M tokens');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('saves only what changed, with a busy button that cannot be pressed twice', async () => {
    let finish!: (v: ModelPrefs) => void;
    api.updateModelPreferences.mockReturnValue(new Promise<ModelPrefs>((r) => (finish = r)));
    renderCard();
    await ready();
    fireEvent.click(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'Anthropic' }));
    fireEvent.change(select('Resume default model'), { target: { value: SONNET } });
    fireEvent.click(within(pickGroup('Resume', 'Fallback model')).getByRole('radio', { name: 'OpenAI' }));
    expect(screen.getByText('You have unsaved changes.')).toBeTruthy();

    fireEvent.click(save());
    fireEvent.click(save());
    await waitFor(() => expect(save().getAttribute('aria-busy')).toBe('true'));
    expect(save().textContent).toContain('Saving…');
    expect(api.updateModelPreferences).toHaveBeenCalledTimes(1);
    expect(api.updateModelPreferences).toHaveBeenCalledWith({ resume: { default: SONNET, fallback: LUNA } });
    // Choices are locked while the request runs.
    expect(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'Anthropic' }).hasAttribute('disabled')).toBe(true);

    await act(async () => {
      finish(prefs({ resume: { default: SONNET, fallback: LUNA, defaultId: SONNET } }));
    });
    await waitFor(() => expect(screen.queryByText('You have unsaved changes.')).toBeNull());
    expect(select('Resume default model').value).toBe(SONNET);
    expect((save() as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement?.textContent).toBe('Model settings'); // focus did not fall off the disabled button
  });

  it('refreshes the model pickers elsewhere so they start on the new default', async () => {
    function Picker() {
      useSWR(['resume-models', 'resume'], () => api.listResumeModels());
      return null;
    }
    renderCard(<Picker />);
    await ready();
    await waitFor(() => expect(api.listResumeModels).toHaveBeenCalledTimes(1));
    fireEvent.click(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'OpenAI' }));
    fireEvent.click(save());
    await waitFor(() => expect(api.listResumeModels).toHaveBeenCalledTimes(2));
  });

  it('keeps the default out of the fallback list', async () => {
    renderCard();
    await ready();
    fireEvent.click(within(pickGroup('Cover letter', 'Default model')).getByRole('radio', { name: 'Anthropic' }));
    fireEvent.click(within(pickGroup('Cover letter', 'Fallback model')).getByRole('radio', { name: 'Anthropic' }));
    const fallback = select('Cover letter fallback model');
    expect(fallback.value).toBe(SONNET); // the recommended Haiku is the default, so the next one is offered
    const taken = [...fallback.options].find((o) => o.value === HAIKU)!;
    expect(taken.disabled).toBe(true);
    expect(taken.textContent).toContain('already the default');
  });

  it('explains a fallback equal to the default on submit, without a request', async () => {
    renderCard();
    await ready();
    fireEvent.click(within(pickGroup('Resume', 'Fallback model')).getByRole('radio', { name: 'Anthropic' }));
    expect(select('Resume fallback model').value).toBe(HAIKU);
    fireEvent.click(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'Anthropic' }));
    expect(select('Resume default model').value).toBe(HAIKU); // now the same model twice
    expect(screen.queryByRole('alert')).toBeNull(); // nothing is flagged while choosing
    fireEvent.click(save());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Pick a different model than the default.');
    const field = select('Resume fallback model');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(field.getAttribute('aria-describedby')).toContain(alert.id);
    expect(document.activeElement).toBe(field);
    expect(api.updateModelPreferences).not.toHaveBeenCalled();
    // Fixing it clears the error.
    fireEvent.change(select('Resume default model'), { target: { value: SONNET } });
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('discards edits back to what is saved', async () => {
    api.getModelPreferences.mockResolvedValue(prefs({ resume: { default: SONNET } }));
    renderCard();
    await ready();
    expect(select('Resume default model').value).toBe(SONNET);
    fireEvent.click(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'Automatic' }));
    expect(screen.queryByRole('combobox', { name: 'Resume default model' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
    expect(select('Resume default model').value).toBe(SONNET);
    expect(api.updateModelPreferences).not.toHaveBeenCalled();
  });

  it('says so when a saved model can no longer be used, and saving goes back to automatic', async () => {
    api.getModelPreferences.mockResolvedValue(prefs({ resume: { default: 'openai:retired', defaultUnavailable: true } }));
    renderCard();
    await ready();
    expect(fieldset('Resume').textContent).toContain('The default model you saved can’t be used any more');
    expect(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'Automatic' }).getAttribute('aria-checked')).toBe('true');
    expect((save() as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(save());
    await waitFor(() => expect(api.updateModelPreferences).toHaveBeenCalledWith({ resume: { default: null, fallback: null } }));
  });

  it('a failed save keeps the edits and says it could not save', async () => {
    api.updateModelPreferences.mockRejectedValue(new Error('boom'));
    renderCard();
    await ready();
    fireEvent.click(within(pickGroup('Resume', 'Default model')).getByRole('radio', { name: 'OpenAI' }));
    fireEvent.click(save());
    await waitFor(() => expect(api.updateModelPreferences).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(save().getAttribute('aria-busy')).toBeNull());
    expect(select('Resume default model').value).toBe(LUNA);
    expect(screen.getByText('You have unsaved changes.')).toBeTruthy();
  });

  it('a failed load shows Retry, never the empty state', async () => {
    api.getModelPreferences.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(prefs());
    renderCard();
    expect(await screen.findByText("Couldn't load your model settings")).toBeTruthy();
    expect(screen.queryByText('No models are available yet')).toBeNull();
    expect(screen.queryByRole('group', { name: 'Resume' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await ready();
  });

  it('says so when the server offers no model at all', async () => {
    api.getModelPreferences.mockResolvedValue(
      prefs({ resume: { models: [], providers: [] }, cover_letter: { models: [], providers: [] }, screening: { models: [], providers: [] } }),
    );
    renderCard();
    expect(await screen.findByText('No models are available yet')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
  });

  it('hides the provider choice a server does not have', async () => {
    api.getModelPreferences.mockResolvedValue(
      prefs({ resume: { providers: [{ id: 'anthropic', label: 'Anthropic' }], models: MODELS.filter((m) => m.provider === 'anthropic') } }),
    );
    renderCard();
    await ready();
    const radios = within(pickGroup('Resume', 'Default model')).getAllByRole('radio').map((r) => r.textContent);
    expect(radios).toEqual(['Automatic', 'Anthropic']);
  });
});
