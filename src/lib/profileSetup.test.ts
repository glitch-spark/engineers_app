import { describe, expect, it } from 'vitest';
import { setupStrip, type ProfileDoc, type PromptsState } from './profileSetup';

const unit = (id: string, name: string) => ({ id, name, body: 'b', templateHtml: '<p>t</p>' }) as never;
const state = (prompts: unknown[], defaultId: string): PromptsState =>
  ({ prompts, defaultId, screeningPrompt: '', coverLetterPrompt: '' }) as PromptsState;

describe('setupStrip copy', () => {
  it('does not repeat a region equal to the country', () => {
    const { parts } = setupStrip({ country: 'US', region: 'US' } as ProfileDoc, state([], ''));
    expect(parts.filter((p) => p === 'US')).toHaveLength(1);
  });
  it('keeps a different region', () => {
    expect(setupStrip({ country: 'US', region: 'Texas' } as ProfileDoc, state([], '')).parts.slice(0, 2)).toEqual(['US', 'Texas']);
  });
  it('does not print "(default: Default)"', () => {
    const { parts } = setupStrip({} as ProfileDoc, state([unit('1', 'Default')], '1'));
    expect(parts.join(' ')).not.toMatch(/default: Default/i);
    expect(parts.join(' ')).toContain('1 tailoring unit');
  });
  it('names a default unit that has its own name', () => {
    const { parts } = setupStrip({} as ProfileDoc, state([unit('1', 'Backend')], '1'));
    expect(parts.join(' ')).toContain('(default: Backend)');
  });
});
