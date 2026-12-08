// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import SharedPrompts from './SharedPrompts';

const api = vi.hoisted(() => ({ getProfile: vi.fn(), updateProfile: vi.fn(), getResumeLimits: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const user = { username: 'ana', email: 'ana@x', resumePromptBody: 'R', screeningPromptBody: 'S', coverLetterPromptBody: '' };
const renderPage = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={['/accounts/shared-prompts']}><SharedPrompts /></MemoryRouter>
  </SWRConfig>,
);

beforeEach(() => {
  api.getProfile.mockResolvedValue({ user });
  api.updateProfile.mockResolvedValue({});
  api.getResumeLimits.mockResolvedValue({ promptMaxChars: 30000 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Shared prompts page', () => {
  it('shows the global prompts under Profiles and saves them through the existing API', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Shared prompts' })).toBeTruthy();
    const screening = await screen.findByLabelText('Global screening prompt');
    await waitFor(() => expect((screening as HTMLTextAreaElement).value).toBe('S'));
    expect((screen.getByLabelText('Global resume content prompt') as HTMLTextAreaElement).value).toBe('R');
    fireEvent.change(screen.getByLabelText('Global cover letter prompt'), { target: { value: 'Short and warm' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save prompts' }));
    await waitFor(() => expect(api.updateProfile).toHaveBeenCalledWith({
      username: 'ana', email: 'ana@x', resumePromptBody: 'R', screeningPromptBody: 'S', coverLetterPromptBody: 'Short and warm',
    }));
  });
});
