// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import EvaluationCard from './EvaluationCard';

const getRoundEvaluation = vi.fn();
vi.mock('../../api/endpoints', () => ({
  getRoundEvaluation: (...a: unknown[]) => getRoundEvaluation(...a),
  regenerateEvaluation: vi.fn(),
}));
vi.mock('../../lib/notify', () => ({ notify: { error: vi.fn(), success: vi.fn() }, friendlyMessage: (_e: unknown, f: string) => f }));

const ev = (over: Record<string, unknown>) => ({
  evaluation: {
    id: 'e1', interviewId: 'iv', roundId: 'r1', userId: 'u', status: 'ready', model: 'm', summary: '', score: null,
    scores: {}, scoreNotes: {}, process: {}, questionReviews: [], strengths: [], weaknesses: [], improvements: [],
    delivery: {}, errorMessage: null, generatedAt: null, ...over,
  },
});

function show(canRegenerate: boolean, canEvaluate: boolean) {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <EvaluationCard interviewId="iv" roundId="r1" canRegenerate={canRegenerate} canEvaluate={canEvaluate} />
    </SWRConfig>,
  );
}

afterEach(() => { cleanup(); getRoundEvaluation.mockReset(); });

describe('EvaluationCard', () => {
  it('renders nothing with no evaluation when the viewer cannot evaluate', async () => {
    getRoundEvaluation.mockResolvedValue({ evaluation: null });
    const { container } = show(false, true);
    await vi.waitFor(() => expect(getRoundEvaluation).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe('');
  });

  it('offers Evaluate with no evaluation when the viewer can', async () => {
    getRoundEvaluation.mockResolvedValue({ evaluation: null });
    show(true, true);
    expect(await screen.findByRole('button', { name: /evaluate/i })).toBeTruthy();
  });

  it('shows Evaluating while pending', async () => {
    getRoundEvaluation.mockResolvedValue(ev({ status: 'pending' }));
    show(false, false);
    expect(await screen.findByText(/Evaluating…/)).toBeTruthy();
  });

  it('shows the failure message and Retry', async () => {
    getRoundEvaluation.mockResolvedValue(ev({ status: 'failed', errorMessage: 'Model timed out' }));
    show(true, true);
    expect(await screen.findByText('Model timed out')).toBeTruthy();
    expect(screen.getByRole('button', { name: /retry/i })).toBeTruthy();
  });
});

describe('EvaluationCard polling failure', () => {
  it('shows an error and Retry instead of spinning when a poll fails mid-evaluation', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      getRoundEvaluation.mockResolvedValueOnce(ev({ status: 'pending' })).mockRejectedValue(new Error('offline'));
      show(false, false);
      expect(await screen.findByText(/Evaluating…/)).toBeTruthy();
      await vi.advanceTimersByTimeAsync(4100);
      expect(await screen.findByText(/Couldn't check the evaluation's progress/)).toBeTruthy();
      expect(screen.queryByText(/Evaluating…/)).toBeNull();
      getRoundEvaluation.mockResolvedValue(ev({ status: 'ready', summary: 'Solid round' }));
      screen.getByRole('button', { name: 'Retry' }).click();
      expect(await screen.findByText('Solid round')).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });
});
