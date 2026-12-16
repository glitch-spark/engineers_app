// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import ApplicationFields from './ApplicationFields';
import { blankApplication } from '../../lib/interviewForm';

const listAccounts = vi.fn();
vi.mock('../../api/endpoints', async (orig) => ({
  ...(await orig<object>()),
  listAccounts: (...a: unknown[]) => listAccounts(...a),
  getAppliedByOptions: vi.fn(() => new Promise(() => {})),
}));

afterEach(() => { cleanup(); listAccounts.mockReset(); });

const show = (errors?: Record<string, string>) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
    <ApplicationFields app={blankApplication()} onChange={vi.fn()} idPrefix="f" autoAppliedBy errors={errors} />
  </SWRConfig>,
);

describe('ApplicationFields', () => {
  it('a failed profiles load says so with Retry, not "Loading profiles…" forever', async () => {
    listAccounts.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    show();
    expect(await screen.findByText(/Couldn't load profiles\./)).toBeTruthy();
    expect(screen.queryByRole('option', { name: 'Loading profiles…' })).toBeNull();
    listAccounts.mockResolvedValue({ accounts: [{ _id: 'a1', name: 'Jane' }] });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(screen.queryByText(/Couldn't load profiles\./)).toBeNull());
    expect(screen.getByRole('option', { name: 'Select profile…' })).toBeTruthy();
  });

  it('shows a field error under its field and links it from the field', async () => {
    listAccounts.mockResolvedValue({ accounts: [] });
    show({ 'app-profile': 'Pick a profile.' });
    const profile = screen.getByLabelText(/^Profile/);
    const msg = screen.getByText('Pick a profile.');
    expect(profile.getAttribute('aria-invalid')).toBe('true');
    expect(profile.getAttribute('aria-describedby')).toBe(msg.id);
  });
});
