// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import { ApiError } from '../../api/client';
import DaysList from './DaysList';

const api = vi.hoisted(() => ({ listScrapeDays: vi.fn(), importManualJobs: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const DAYS = [
  {
    day: '2026-12-03', newJobs: 742, approved: 0, skipped: 0, toReview: 742,
    scrape: { status: 'running', sitesDone: 13, sitesTotal: 27, limits: [], startedAt: '2026-12-03T04:00:00', finishedAt: null },
    applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 },
  },
  {
    day: '2026-12-02', newJobs: 1338, approved: 412, skipped: 866, toReview: 60,
    scrape: { status: 'done', sitesDone: 24, sitesTotal: 24, limits: ['dice: page cap', 'indeed: 1000 cap'], startedAt: '2026-12-02T04:00:00', finishedAt: '2026-12-02T08:12:00' },
    applied: { people: 3, jobs: 188 }, ai: { readings: 171, costUsd: 0.42 },
  },
  {
    day: '2026-11-30', newJobs: 5, approved: 0, skipped: 0, toReview: 5, scrape: null,
    applied: { people: 0, jobs: 0 }, ai: { readings: 0, costUsd: 0 },
  },
];

function Loc() {
  return <div data-testid="loc">{useLocation().pathname}</div>;
}

const renderList = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <MemoryRouter initialEntries={['/job-scraper']}>
      <Loc />
      <Routes><Route path="*" element={<DaysList />} /></Routes>
    </MemoryRouter>
  </SWRConfig>,
);

const row = (day: string) => screen.getByText(day).closest('tr') as HTMLElement;

describe('DaysList', () => {
  it('rows show scrape status, counts, Job Applies and AI use', async () => {
    api.listScrapeDays.mockResolvedValue(DAYS);
    renderList();
    await screen.findByText('2026-12-03');
    expect(api.listScrapeDays).toHaveBeenCalledWith(30);
    const today = row('2026-12-03').textContent;
    expect(today).toContain('running');
    expect(today).toContain('13/27');
    expect(today).toContain('742');
    expect(today).toContain('not started');
    const done = row('2026-12-02').textContent;
    expect(done).toContain('done');
    expect(done).toContain('2 limits');
    expect(done).toContain('1,338');
    expect(done).toContain('412 ✓');
    expect(done).toContain('866 ✗');
    expect(done).toContain('60 left');
    expect(done).toContain('3 people · 188 applied');
    expect(done).toContain('171 reads · $0.42');
    expect(row('2026-11-30').textContent).toContain('no scrape');
  });

  it('clicking a row opens the day page', async () => {
    api.listScrapeDays.mockResolvedValue(DAYS);
    renderList();
    fireEvent.click(await screen.findByText('2026-12-02'));
    await waitFor(() => expect(screen.getByTestId('loc').textContent).toBe('/job-scraper/days/2026-12-02'));
  });

  it('shows an alert when the list fails', async () => {
    api.listScrapeDays.mockRejectedValue(new Error('boom'));
    renderList();
    expect((await screen.findByRole('alert')).textContent).toContain('boom');
  });

  it('Import manual jobs shows the summary and sheet link, then refreshes the days', async () => {
    api.listScrapeDays.mockResolvedValue(DAYS);
    api.importManualJobs.mockResolvedValue({ imported: 4, duplicate: 2, skipped: 1, detailsQueued: 4, remaining: 7, tab: 'Jobs', sheetUrl: 'https://docs.google.com/spreadsheets/d/m' });
    renderList();
    await screen.findByText('2026-12-03');
    expect(api.listScrapeDays).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Import manual jobs' }));
    expect(await screen.findByText('Imported 4 · duplicates 2 · skipped 1 · 7 more next time')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Open manual sheet' }).getAttribute('href')).toBe('https://docs.google.com/spreadsheets/d/m');
    await waitFor(() => expect(api.listScrapeDays).toHaveBeenCalledTimes(2));
  });

  it('Import manual jobs shows the error inline', async () => {
    api.listScrapeDays.mockResolvedValue(DAYS);
    api.importManualJobs.mockRejectedValue(new ApiError(400, { error: 'Set the manual sheet link in Sheet settings' }, 'Set the manual sheet link in Sheet settings'));
    renderList();
    fireEvent.click(await screen.findByRole('button', { name: 'Import manual jobs' }));
    expect((await screen.findByText(/Set the manual/)).textContent).toContain('Set the manual sheet link in Sheet settings');
  });

  it('Import manual jobs is available when the list fails, and a success refreshes the list', async () => {
    api.listScrapeDays.mockRejectedValueOnce(new Error('boom')).mockResolvedValue(DAYS);
    api.importManualJobs.mockResolvedValue({ imported: 1, duplicate: 0, skipped: 0, detailsQueued: 1, remaining: 0, tab: 'Jobs', sheetUrl: 'https://docs.google.com/spreadsheets/d/m' });
    renderList();
    await screen.findByText(/Couldn't load days/);
    fireEvent.click(screen.getByRole('button', { name: 'Import manual jobs' }));
    expect((await screen.findByRole('status')).textContent).toBe('Imported 1 · duplicates 0 · skipped 0');
    await screen.findByText('2026-12-03');
  });

  it('button shows Importing… and aria-busy while running', async () => {
    api.listScrapeDays.mockResolvedValue(DAYS);
    api.importManualJobs.mockReturnValue(new Promise(() => {}));
    renderList();
    fireEvent.click(await screen.findByRole('button', { name: 'Import manual jobs' }));
    const b = await screen.findByRole('button', { name: 'Importing…' });
    expect(b.getAttribute('aria-busy')).toBe('true');
  });
});
