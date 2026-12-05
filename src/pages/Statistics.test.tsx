// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Statistics from './Statistics';

vi.mock('../components/stats/ConversionTab', () => ({ default: () => <p>conversion tab</p> }));
vi.mock('../components/stats/InterviewStatsTab', () => ({ default: () => <p>interview stats tab</p> }));
vi.mock('../components/statistics/ResumeCompareTab', () => ({ default: () => <p>resume tab</p> }));
vi.mock('../components/statistics/AiUsageCard', () => ({ default: () => <p>ai tab</p> }));
afterEach(cleanup);

const show = (url: string) => render(<MemoryRouter initialEntries={[url]}><Statistics /></MemoryRouter>);

describe('Statistics', () => {
  it('has Job applies, Interviews, Resume compare and AI usage tabs', () => {
    show('/statistics');
    expect(screen.getAllByRole('tab').map((t) => t.textContent)).toEqual(['Job applies', 'Interviews', 'Resume compare', 'AI usage']);
    expect(screen.getByText('conversion tab')).toBeTruthy();
  });

  it('old bids tab URLs still open Job applies', () => {
    show('/statistics?tab=bids');
    expect(screen.getByRole('tab', { name: 'Job applies' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('conversion tab')).toBeTruthy();
  });

  it('?tab=interviews opens the Interviews tab', () => {
    show('/statistics?tab=interviews');
    expect(screen.getByRole('tab', { name: 'Interviews' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('interview stats tab')).toBeTruthy();
    expect(screen.queryByText('conversion tab')).toBeNull();
  });

  it('?tab=ai-usage opens AI usage', () => {
    show('/statistics?tab=ai-usage');
    expect(screen.getByRole('tab', { name: 'AI usage' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('ai tab')).toBeTruthy();
  });
});
