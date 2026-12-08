// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import Jobs from './Jobs';

const api = vi.hoisted(() => ({ listJobDays: vi.fn(), addJob: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const day = (d: string, toReview: number, mine = { ready: 0, tailored: 0, applied: 0 }) => ({
  day: d, scrape: null, newJobs: 1338, approved: 4, skipped: 866, toReview, applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 }, mine,
});

function Where() { return <p data-testid="where">{useLocation().pathname}</p>; }
const renderPage = (url = '/jobs') => render(
  <SWRConfig value={{ provider: () => new Map() }}>
    <MemoryRouter initialEntries={[url]}>
      <Routes><Route path="/jobs" element={<Jobs />} /><Route path="/jobs/days/:day" element={<Where />} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
);

beforeEach(() => {
  api.listJobDays.mockResolvedValue([day('2026-12-07', 60, { ready: 3, tailored: 5, applied: 2 }), day('2026-12-06', 0)]);
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Jobs days table', () => {
  it('renders the columns, counts and a Review / Open button per row', async () => {
    renderPage();
    const row = (await screen.findByRole('link', { name: /Mon 7 Dec/ })).closest('tr')!;
    ['Day', 'Scraped', 'To review', 'Needs tailoring', 'Resumes ready', 'Applied', 'Skipped'].forEach((h) => expect(screen.getByRole('columnheader', { name: h })).toBeTruthy());
    expect(within(row).getByText('1,338')).toBeTruthy();
    expect(within(row).getByText('60')).toBeTruthy();
    expect(within(row).getByText('866')).toBeTruthy();
    expect(within(row).getByRole('link', { name: 'Review' })).toBeTruthy();
    const other = screen.getByRole('link', { name: /Sun 6 Dec/ }).closest('tr')!;
    expect(within(other).getByRole('link', { name: 'Open' })).toBeTruthy();
  });

  it('clicking a day navigates to its day view', async () => {
    renderPage();
    fireEvent.click(await screen.findByRole('link', { name: /Sun 6 Dec/ }));
    expect((await screen.findByTestId('where')).textContent).toBe('/jobs/days/2026-12-06');
  });

  it('+ Add job adds to today (resolved by the server) and opens the returned day', async () => {
    api.addJob.mockResolvedValue({ rowId: 'r1', runId: 'run1', day: '2026-12-08' });
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: '+ Add job' }));
    fireEvent.change(screen.getByLabelText(/Job link/), { target: { value: 'https://x/a' } });
    fireEvent.change(screen.getByLabelText(/Description/), { target: { value: 'Text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add' }));
    expect((await screen.findByTestId('where')).textContent).toBe('/jobs/days/2026-12-08');
    expect(api.addJob).toHaveBeenCalledWith('today', expect.objectContaining({ url: 'https://x/a' }));
  });

  it('?add=1 opens Add job for today (the old /resume redirects here)', async () => {
    renderPage('/jobs?add=1');
    expect(await screen.findByLabelText(/Job link/)).toBeTruthy();
  });
});
