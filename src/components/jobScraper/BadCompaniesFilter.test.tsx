// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import BadCompaniesFilter from './BadCompaniesFilter';

const api = vi.hoisted(() => ({ getBadCompanies: vi.fn(), setBadCompany: vi.fn(), removeBadCompany: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn(), link: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const THREE = ['Indeed', 'Turing', 'Jobgether'].map((name) => ({ name, on: true }));
const COUNTS = { Indeed: 5, Turing: 48, Jobgether: 70 };

function show(counts: Record<string, number> | undefined = COUNTS, onChanged = vi.fn()) {
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><BadCompaniesFilter counts={counts} onChanged={onChanged} /></SWRConfig>);
  return onChanged;
}
const openIt = async () => fireEvent.click(await screen.findByRole('button', { name: /Bad companies: 3 on/ }));
const box = () => screen.getByLabelText('Add a company');

beforeEach(() => {
  vi.clearAllMocks();
  api.getBadCompanies.mockResolvedValue({ companies: THREE });
});
afterEach(cleanup);

describe('BadCompaniesFilter', () => {
  it('lists the companies with what each hides and says how names match', async () => {
    show();
    await openIt();
    expect((screen.getByRole('checkbox', { name: /Turing/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByRole('checkbox', { name: /Turing/ }).closest('label')?.textContent).toMatch(/48/);
    expect(screen.getByText('123 jobs hidden')).toBeTruthy();
    expect(screen.getByText(/whole words/)).toBeTruthy();
  });

  it('unticking saves the company and refreshes the list', async () => {
    api.setBadCompany.mockResolvedValue({ companies: THREE.map((c) => (c.name === 'Turing' ? { ...c, on: false } : c)) });
    const onChanged = show();
    await openIt();
    fireEvent.click(screen.getByRole('checkbox', { name: /Turing/ }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.setBadCompany).toHaveBeenCalledWith('Turing', false);
    expect(await screen.findByRole('button', { name: /Bad companies: 2 on/ })).toBeTruthy();
  });

  it('adds a company with a busy button', async () => {
    let done!: (v: unknown) => void;
    api.setBadCompany.mockReturnValue(new Promise((r) => { done = r; }));
    const onChanged = show();
    await openIt();
    expect(box().getAttribute('spellcheck')).toBe('false');
    fireEvent.change(box(), { target: { value: 'Crossover' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add company' }));
    await waitFor(() => expect(api.setBadCompany).toHaveBeenCalledWith('Crossover', true));
    expect(screen.getByRole('button', { name: 'Adding…' }).hasAttribute('disabled')).toBe(true);
    done({ companies: [...THREE, { name: 'Crossover', on: true }] });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect((box() as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('checkbox', { name: /Crossover/ })).toBeTruthy();
  });

  it('an empty box is not sent', async () => {
    show();
    await openIt();
    fireEvent.click(screen.getByRole('button', { name: 'Add company' }));
    expect(api.setBadCompany).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a company name');
    expect(box().getAttribute('aria-invalid')).toBe('true');
  });

  it('removes a company', async () => {
    api.removeBadCompany.mockResolvedValue({ companies: THREE.slice(0, 2) });
    const onChanged = show();
    await openIt();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Jobgether' }));
    expect(screen.queryByRole('checkbox', { name: /Jobgether/ })).toBeNull();
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.removeBadCompany).toHaveBeenCalledWith('Jobgether');
  });

  it('a failed load says so with Retry, not an empty list', async () => {
    api.getBadCompanies.mockRejectedValue(new Error('down'));
    show();
    fireEvent.click(await screen.findByRole('button', { name: /Bad companies: Couldn’t load/ }));
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn’t load bad companies/);
    expect(screen.queryByText(/No bad companies yet/)).toBeNull();
    api.getBadCompanies.mockResolvedValue({ companies: THREE });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('checkbox', { name: /Jobgether/ })).toBeTruthy();
  });

  it('locked: shows the ticked companies read only, with no add or remove', async () => {
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><BadCompaniesFilter locked="Set on To review" onChanged={vi.fn()} /></SWRConfig>);
    fireEvent.click(await screen.findByRole('button', { name: /Bad companies: 3 on/ }));
    expect((screen.getByRole('checkbox', { name: /Indeed/ }) as HTMLInputElement).checked).toBe(true);
    expect(screen.queryByLabelText('Add a company')).toBeNull();
    expect(screen.queryByRole('button', { name: /Remove/ })).toBeNull();
  });
});
