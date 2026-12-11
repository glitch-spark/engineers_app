// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';

vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), getResumeLimits: vi.fn().mockResolvedValue({ promptMaxChars: 30000 }), getProfile: vi.fn() }));

import ResumePromptField from './ResumePromptField';

afterEach(cleanup);

const renderField = (defaultSource?: 'none' | 'global') =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <ResumePromptField value="" onChange={() => {}} label="Prompt" hint="Hint." defaultSource={defaultSource} />
    </SWRConfig>,
  );

describe('ResumePromptField empty note', () => {
  it('at the global level (Shared prompts) does not claim the prompt is inherited', () => {
    renderField();
    expect(screen.getByLabelText('Prompt').getAttribute('placeholder')).not.toMatch(/inherit/i);
    expect(document.body.textContent).not.toMatch(/inherit/i);
  });
  it('on a profile an empty box does inherit the global prompt', () => {
    renderField('global');
    expect(screen.getByLabelText('Prompt').getAttribute('placeholder')).toBe('Leave empty to inherit.');
  });
});
