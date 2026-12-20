// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import ReviewersPanel from './ReviewersPanel';

const api = vi.hoisted(() => ({ listReviewers: vi.fn(), startReviewPlan: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const REVIEWERS = [{ id: 'a', name: 'Andrew A' }, { id: 'b', name: 'Bharath B' }, { id: 'c', name: 'Cora C' }];
const FILTERS = { role: 'backend', dup: 'hide' };
const onStarted = vi.fn();
const onClose = vi.fn();

const renderPanel = (info: Parameters<typeof ReviewersPanel>[0]['info'] = { plan: null, available: 238 }) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <ReviewersPanel open day="2026-12-02" info={info} filters={FILTERS} onClose={onClose} onStarted={onStarted} />
  </SWRConfig>,
);
const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement;

beforeEach(() => {
  api.listReviewers.mockResolvedValue({ reviewers: REVIEWERS });
  api.startReviewPlan.mockResolvedValue({ assigned: { a: 100, b: 100 }, unassigned: 38 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Reviewers panel', () => {
  it('a number per reviewer; the summary shows what gets handed out and what is left', async () => {
    renderPanel();
    await screen.findByLabelText('Andrew A');
    expect(screen.getByText('238 to review under these filters · 0 to hand out · 238 left over')).toBeTruthy();
    fireEvent.change(field('Andrew A'), { target: { value: '100' } });
    fireEvent.change(field('Bharath B'), { target: { value: '100' } });
    expect(screen.getByText('238 to review under these filters · 200 to hand out · 38 left over')).toBeTruthy();
    fireEvent.change(field('Cora C'), { target: { value: '50' } });
    expect(screen.getByText('238 to review under these filters · 250 to hand out · 12 more than there are')).toBeTruthy();
  });

  it('Start is off until someone has a number', async () => {
    renderPanel();
    await screen.findByLabelText('Andrew A');
    expect((screen.getByRole('button', { name: 'Start' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Start sends the people with a number, in list order, with the team filters, then closes', async () => {
    renderPanel();
    await screen.findByLabelText('Andrew A');
    fireEvent.change(field('Bharath B'), { target: { value: '100' } });
    fireEvent.change(field('Andrew A'), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    await waitFor(() => expect(api.startReviewPlan).toHaveBeenCalledTimes(1));
    expect(api.startReviewPlan).toHaveBeenCalledWith('2026-12-02', { a: 100, b: 100 }, FILTERS);
    expect(Object.keys(api.startReviewPlan.mock.calls[0][1])).toEqual(['a', 'b']);
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(notify.success).toHaveBeenCalledWith('Handed out 200 links to 2 people');
  });

  it('a started day is pre-filled and asks before re-splitting; done links count toward a number', async () => {
    renderPanel({
      plan: { startedBy: 'Puma', startedAt: '2026-12-02T12:00:00Z', unassigned: 0,
        people: [{ id: 'a', name: 'Andrew A', number: 100, assigned: 100, done: 34, left: 66 }] },
      available: 204,
    });
    await screen.findByLabelText('Andrew A');
    expect(field('Andrew A').value).toBe('100');
    expect(screen.getByText('204 to review under these filters · 66 to hand out · 138 left over')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    const dialog = await screen.findByRole('dialog', { name: 'Re-split the links nobody has reviewed yet?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Re-split' }));
    await waitFor(() => expect(api.startReviewPlan).toHaveBeenCalledWith('2026-12-02', { a: 100 }, FILTERS));
  });

  it('a failure stays in the panel with Start still there', async () => {
    api.startReviewPlan.mockRejectedValue(new Error('down'));
    renderPanel();
    await screen.findByLabelText('Andrew A');
    fireEvent.change(field('Andrew A'), { target: { value: '5' } });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start' })).toBeTruthy();
    expect(onStarted).not.toHaveBeenCalled();
  });

  it("the reviewer list failing says so with Retry, not an empty panel", async () => {
    api.listReviewers.mockRejectedValue(new Error('down'));
    renderPanel();
    expect(await screen.findByText(/Couldn.t load the reviewers/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeTruthy();
  });
});
