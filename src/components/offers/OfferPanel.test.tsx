// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import OfferPanel from './OfferPanel';

const api = vi.hoisted(() => ({ getInterview: vi.fn(), createOffer: vi.fn() }));
vi.mock('../../api/endpoints', () => api);
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1', role: 'staff' } }) }));
vi.mock('../../lib/notify', () => ({ notify: { success: vi.fn(), error: vi.fn() }, messageOf: (e: unknown, f: string) => (e instanceof Error ? e.message : f) }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const mount = () => render(<OfferPanel offer={null} create={{ interviewId: 'i1', roundId: 'r1' }} onClose={() => {}} onSaved={() => {}} onArchived={() => {}} />);

const existing = {
  _id: 'o1', createdBy: 'u1', accountId: 'a', interviewId: 'i9', roundId: null, companyName: 'Mine', companyUrl: null,
  roleTitle: 'Dev', salaryAmount: null, salaryCurrency: 'USD', salaryPeriod: 'yearly', bonusEquityNotes: '', startDate: null,
  status: 'received', notes: '', documents: [], archivedAt: null, accountName: null,
} as never;

describe('OfferPanel create from an interview', () => {
  it('shows the server error and blocks saving when the interview is not found', async () => {
    api.getInterview.mockRejectedValue(new Error('Interview not found.'));
    mount();
    expect((await screen.findByRole('alert')).textContent).toContain('Interview not found.');
    expect((screen.getByLabelText('Company') as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByRole('button', { name: 'Add offer' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Close' })).toBeTruthy();
  });

  it('explains a summary-only (someone else\'s) interview', async () => {
    api.getInterview.mockResolvedValue({ summaryOnly: true, companyName: 'Acme' });
    mount();
    expect((await screen.findByRole('alert')).textContent).toContain('only add offers to your own interviews');
    expect((screen.getByLabelText('Company') as HTMLInputElement).value).toBe('');
  });

  it('prefills from an own interview with no error', async () => {
    api.getInterview.mockResolvedValue({ companyName: 'Acme', appliedPosition: 'Dev' });
    mount();
    await waitFor(() => expect((screen.getByLabelText('Company') as HTMLInputElement).value).toBe('Acme'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('clears a create error when the panel moves to an existing offer', async () => {
    api.getInterview.mockRejectedValue(new Error('Interview not found.'));
    const props = { onClose: () => {}, onSaved: () => {}, onArchived: () => {} };
    const { rerender } = render(<OfferPanel offer={null} create={{ interviewId: 'x' }} {...props} />);
    await screen.findByRole('alert');
    rerender(<OfferPanel offer={null} create={null} {...props} />);
    rerender(<OfferPanel offer={existing} create={null} {...props} />);
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect((screen.getByLabelText('Company') as HTMLInputElement).disabled).toBe(false);
    expect((screen.getByLabelText('Company') as HTMLInputElement).value).toBe('Mine');
  });
});
