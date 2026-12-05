// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import InterviewForm from './InterviewForm';
import type { Interview } from './types';

const update = vi.fn();
let role = 'staff';
let userId = 'me';
vi.mock('../../api/endpoints', async (orig) => ({
  ...(await orig<object>()),
  updateInterviewStage: (...a: unknown[]) => update(...a),
}));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: userId, role } }) }));
vi.mock('../../lib/useInterviewTimezone', () => ({ useInterviewTimezone: () => ({ tz: 'UTC' }) }));
vi.mock('../../lib/notify', () => ({ notify: { success: vi.fn(), error: vi.fn() }, messageOf: () => '' }));
vi.mock('./ApplicationFields', () => ({ default: () => null }));
vi.mock('./CallerFields', () => ({ default: () => null }));

const iv = () => ({
  _id: 'iv1', accountId: 'a1', createdBy: 'me', companyName: 'Acme', jobUrl: 'https://x.test/1', scheduledAt: '2026-11-16T18:30:00Z',
  stageHistory: [{
    id: 'r1', stage: 'tech1', status: 'scheduled', scheduledAt: '2026-11-16T18:30:00Z', endsAt: '2026-11-16T19:30:00Z',
    interviewers: [{ id: 'p1', name: 'Ann', roleTitle: '', linkedinUrl: '', notes: '', background: '' }],
    interviewType: 'video', meetingUrl: 'https://zoom.us/j/1',
  }],
}) as unknown as Interview;

const edit = () => render(<InterviewForm mode="editRound" interview={iv()} roundId="r1" onSaved={vi.fn()} onCancel={vi.fn()} />);

beforeEach(() => { update.mockReset(); update.mockResolvedValue({ _id: 'iv1' }); role = 'staff'; userId = 'me'; });
afterEach(cleanup);

describe('InterviewForm: round details', () => {
  it('owner sends interviewers, type and a cleared meeting link', async () => {
    edit();
    fireEvent.click(screen.getByRole('button', { name: /Add interviewer/ }));
    fireEvent.change(screen.getByLabelText('Meeting link'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Interview type'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const body = update.mock.calls[0][2] as Record<string, unknown>;
    expect(body.meetingUrl).toBe('');
    expect(body.interviewType).toBe('');
    // the blank added row is dropped
    expect((body.interviewers as { name: string }[]).map((i) => i.name)).toEqual(['Ann']);
  });

  it('an interview manager on someone else\'s round gets no detail inputs and sends none', async () => {
    role = 'interview_manager'; userId = 'mgr';
    edit();
    expect(screen.queryByLabelText('Meeting link')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const body = update.mock.calls[0][2] as Record<string, unknown>;
    expect('interviewers' in body || 'meetingUrl' in body || 'interviewType' in body).toBe(false);
  });
});
