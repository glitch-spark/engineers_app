// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import Metric, { metricStatus } from './Metric';

afterEach(cleanup);

describe('metricStatus', () => {
  it.each([
    [40, 100, {}, { tone: 'open', text: '60 to go' }],
    [40, 100, { closed: true }, { tone: 'short', text: '60 short' }],
    [100, 100, {}, { tone: 'done', text: 'Done ✓' }],
    [120, 100, { closed: true }, { tone: 'done', text: 'Done ✓' }],
    [0, 1000, { future: true }, { tone: 'future', text: 'Target 1,000' }],
    [5, 0, {}, { tone: 'open', text: '' }],
    [5, 0, { closed: true, future: true }, { tone: 'open', text: '' }],
  ] as const)('%i of %i %j', (done, target, flags, want) => {
    expect(metricStatus(done, target, flags)).toEqual(want);
  });
});

describe('Metric', () => {
  it('shows done / target, the status and a decorative bar scaled by transform', () => {
    render(<Metric label="Bids" done={595} target={1000} />);
    expect(screen.getByText('595')).toBeTruthy();
    expect(screen.getByText('405 to go')).toBeTruthy();
    expect(screen.getByText('Bids')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull(); // the numbers are text, the bar is decoration
    const bar = document.querySelector('[aria-hidden]') as HTMLElement;
    expect((bar.firstElementChild as HTMLElement).style.transform).toBe('scaleX(0.595)');
  });
  it('shows a dash and an empty bar for a day to come', () => {
    render(<Metric done={0} target={50} future />);
    expect(screen.getByText('—')).toBeTruthy();
    expect(screen.getByText('Target 50')).toBeTruthy();
    expect(document.querySelector('[style]')!.getAttribute('style')).toContain('scaleX(0)');
  });
  it('has no bar or progressbar without a target', () => {
    render(<Metric label="Bids" done={3} target={0} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
  });
});
