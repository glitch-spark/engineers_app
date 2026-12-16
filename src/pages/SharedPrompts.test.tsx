// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { SWRConfig } from 'swr';
import SharedPrompts from './SharedPrompts';

const api = vi.hoisted(() => ({ getProfile: vi.fn(), updateProfile: vi.fn(), getResumeLimits: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const user = { username: 'ana', email: 'ana@x', image: 'data:image/jpeg;base64,AAA', resumePromptBody: 'R', screeningPromptBody: 'S', coverLetterPromptBody: '' };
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
    // The server's PUT /profile also writes the name, email and picture: they are sent as stored now (read again
    // just before saving), so a rename elsewhere isn't undone and the profile picture isn't wiped.
    await waitFor(() => expect(api.updateProfile).toHaveBeenCalledWith({
      username: 'ana', email: 'ana@x', image: 'data:image/jpeg;base64,AAA',
      resumePromptBody: 'R', screeningPromptBody: 'S', coverLetterPromptBody: 'Short and warm',
    }));
    expect(api.getProfile).toHaveBeenCalledTimes(2);
  });

  it('shows no editable prompts while they load, so nothing typed is lost', async () => {
    let release: () => void = () => {};
    api.getProfile.mockImplementation(() => new Promise((resolve) => {
      release = () => resolve({ user });
    }));
    renderPage();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByText(/Loading shared prompts/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Save prompts' }) as HTMLButtonElement).disabled).toBe(true);
    release();
    const screening = await screen.findByLabelText('Global screening prompt');
    expect((screening as HTMLTextAreaElement).value).toBe('S');
  });

  it('a failed load shows the error with Retry, not empty prompts', async () => {
    api.getProfile.mockReset();
    api.getProfile.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue({ user });
    renderPage();
    expect(await screen.findByText("Couldn't load your shared prompts")).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    const screening = await screen.findByLabelText('Global screening prompt');
    expect((screening as HTMLTextAreaElement).value).toBe('S');
  });
  it('marks typed changes as unsaved, enables Save only then, and says Saved after saving', async () => {
    renderPage();
    const cover = await screen.findByLabelText('Global cover letter prompt');
    const saveBtn = screen.getByRole('button', { name: 'Save prompts' }) as HTMLButtonElement;
    expect(screen.getByRole('status').textContent).toBe('Saved');
    expect(saveBtn.disabled).toBe(true);
    fireEvent.change(cover, { target: { value: 'Warm' } });
    expect(screen.getByRole('status').textContent).toBe('Unsaved changes');
    expect(saveBtn.disabled).toBe(false);
    fireEvent.change(cover, { target: { value: '' } });
    expect(screen.getByRole('status').textContent).toBe('Saved');
    fireEvent.change(cover, { target: { value: 'Warm' } });
    fireEvent.click(saveBtn);
    await waitFor(() => expect(screen.getByRole('status').textContent).toBe('Saved'));
    expect(api.updateProfile).toHaveBeenCalledTimes(1);
  });
});
