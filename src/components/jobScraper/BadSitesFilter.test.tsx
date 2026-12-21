// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import BadSitesFilter from './BadSitesFilter';

const api = vi.hoisted(() => ({ getBadSites: vi.fn(), setBadSite: vi.fn(), removeBadSite: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn(), link: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const SIX = ['remotewlb.com', 'careerjet.com', 'remotefront.com', 'dice.com', 'hubstafftalent.net', 'talent.com'].map((site) => ({ site, on: true }));
const COUNTS = { 'careerjet.com': 3, 'talent.com': 2 };

function show(counts: Record<string, number> | undefined = COUNTS, onChanged = vi.fn()) {
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><BadSitesFilter counts={counts} onChanged={onChanged} /></SWRConfig>);
  return onChanged;
}
const openIt = async () => fireEvent.click(await screen.findByRole('button', { name: /Bad sites: 6 on/ }));
const box = () => screen.getByLabelText('Add a site');

beforeEach(() => {
  vi.clearAllMocks();
  api.getBadSites.mockResolvedValue({ sites: SIX });
});
afterEach(cleanup);

describe('BadSitesFilter', () => {
  it('lists the sites with what each hides', async () => {
    show();
    await openIt();
    expect((screen.getByRole('checkbox', { name: /careerjet\.com/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: /careerjet\.com/ }).closest('label')?.textContent).toMatch(/3/);
    expect(screen.getByText('5 jobs hidden')).toBeTruthy();
  });

  it('unticking saves the site and refreshes the list', async () => {
    api.setBadSite.mockResolvedValue({ sites: SIX.map((s) => (s.site === 'dice.com' ? { ...s, on: false } : s)) });
    const onChanged = show();
    await openIt();
    fireEvent.click(screen.getByRole('checkbox', { name: /dice\.com/ }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.setBadSite).toHaveBeenCalledWith('dice.com', false);
    expect(await screen.findByRole('button', { name: /Bad sites: 5 on/ })).toBeTruthy();
  });

  it('adds a pasted link with a busy button', async () => {
    let done!: (v: unknown) => void;
    api.setBadSite.mockReturnValue(new Promise((r) => { done = r; }));
    const onChanged = show();
    await openIt();
    fireEvent.change(box(), { target: { value: 'https://x.io/a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add site' }));
    await waitFor(() => expect(api.setBadSite).toHaveBeenCalledWith('https://x.io/a', true));
    expect(screen.getByRole('button', { name: 'Adding…' }).hasAttribute('disabled')).toBe(true);
    done({ sites: [...SIX, { site: 'x.io', on: true }] });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect((box() as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('checkbox', { name: /x\.io/ })).toBeTruthy();
  });

  it('shows the server’s reason next to the box and keeps the text', async () => {
    api.setBadSite.mockRejectedValue(new Error('Enter a site like dice.com'));
    show();
    await openIt();
    fireEvent.change(box(), { target: { value: 'careerjet' } });
    fireEvent.submit(box().closest('form')!);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Enter a site like dice\.com/);
    expect(box().getAttribute('aria-invalid')).toBe('true');
    expect((box() as HTMLInputElement).value).toBe('careerjet');
    expect(document.activeElement).toBe(box());
  });

  it('an empty box is not sent', async () => {
    show();
    await openIt();
    fireEvent.submit(box().closest('form')!);
    expect(api.setBadSite).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/Enter a site like dice\.com/);
  });

  it('removes a site', async () => {
    api.removeBadSite.mockResolvedValue({ sites: SIX.filter((s) => s.site !== 'dice.com') });
    const onChanged = show();
    await openIt();
    fireEvent.click(screen.getByRole('button', { name: 'Remove dice.com' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.removeBadSite).toHaveBeenCalledWith('dice.com');
    expect(screen.queryByRole('checkbox', { name: /dice\.com/ })).toBeNull();
  });

  it('a failed load says so with Retry, not an empty list', async () => {
    api.getBadSites.mockRejectedValueOnce(new Error('Network down'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Bad sites: Couldn’t load/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load bad sites/);
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('checkbox', { name: /dice\.com/ })).toBeTruthy();
  });

  it('two quick ticks are both saved, in order, and the checkbox keeps focus', async () => {
    const answers: ((v: unknown) => void)[] = [];
    api.setBadSite.mockImplementation(() => new Promise((r) => answers.push(r)));
    const onChanged = show();
    await openIt();
    const dice = screen.getByRole('checkbox', { name: /dice\.com/ }) as HTMLInputElement;
    dice.focus();
    fireEvent.click(dice);
    fireEvent.click(screen.getByRole('checkbox', { name: /talent\.com/ }));
    expect(dice.checked).toBe(false); // shown at once
    expect(dice.disabled).toBe(false);
    expect(screen.getByText('Saving…')).toBeTruthy();
    await waitFor(() => expect(answers).toHaveLength(1)); // the second waits for the first
    answers[0]({ sites: SIX.map((s) => (s.site === 'dice.com' ? { ...s, on: false } : s)) });
    await waitFor(() => expect(answers).toHaveLength(2));
    expect((screen.getByRole('checkbox', { name: /talent\.com/ }) as HTMLInputElement).checked).toBe(false); // not undone by the first answer
    answers[1]({ sites: SIX.map((s) => (['dice.com', 'talent.com'].includes(s.site) ? { ...s, on: false } : s)) });
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2));
    expect(api.setBadSite.mock.calls).toEqual([['dice.com', false], ['talent.com', false]]);
    expect(await screen.findByRole('button', { name: /Bad sites: 4 on/ })).toBeTruthy();
  });

  it('a failed tick says so and reloads the list', async () => {
    api.setBadSite.mockRejectedValue(new Error('Network down'));
    show();
    await openIt();
    fireEvent.click(screen.getByRole('checkbox', { name: /dice\.com/ }));
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
    await waitFor(() => expect(api.getBadSites).toHaveBeenCalledTimes(2));
    expect((screen.getByRole('checkbox', { name: /dice\.com/ }) as HTMLInputElement).checked).toBe(true);
  });

  it('locked: shows the ticked sites read only, with no add or remove', async () => {
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><BadSitesFilter locked="Change these on To review" onChanged={vi.fn()} /></SWRConfig>);
    await openIt();
    expect(screen.getByText('Change these on To review')).toBeTruthy();
    const careerjet = screen.getByRole('checkbox', { name: 'careerjet.com' }) as HTMLInputElement;
    expect(careerjet.checked).toBe(true);
    expect(careerjet.matches(':disabled')).toBe(true);
    expect(screen.queryByLabelText('Add a site')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });
});

