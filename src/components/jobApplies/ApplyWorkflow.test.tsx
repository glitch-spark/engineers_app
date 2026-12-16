// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import ApplyWorkflow from './ApplyWorkflow';

afterEach(cleanup);

const counts = (over: object) => ({
  jobs: 3, toGo: 4, applied: 0, ready: 2, tailoring: 0, needsResume: 2, toExport: 2, exportedReady: 0,
  byProfile: [{ accountId: 'a1', name: 'Alice', toGo: 4, ready: 2 }],
  ...over,
});
const filled = () => screen.getAllByRole('button').filter((b) => !b.className.includes('btn-outline'));
const draw = (c: object) =>
  render(<ApplyWorkflow counts={counts(c) as never} busy={false} onTailor={vi.fn()} onExport={vi.fn()} onMark={vi.fn()} />);

it('runs Tailor → Export → Apply with one filled button: the next step', () => {
  draw({});
  expect(screen.getByRole('heading').textContent).toBe('Next: tailor 2 resumes');
  expect(filled().map((b) => b.textContent)).toEqual(['Tailor resumes (2)']);
  expect(screen.getByRole('button', { name: 'Export 2 to sheet' }).className).toContain('btn-outline');
  expect(screen.getByRole('list', { name: 'Steps' }).textContent).toBe('Tailor→Export→Apply');
  cleanup();

  draw({ needsResume: 0 });
  expect(filled().map((b) => b.textContent)).toEqual(['Export 2 to sheet']);
  cleanup();

  draw({ needsResume: 0, toExport: 0, exportedReady: 2 });
  expect(filled().map((b) => b.textContent)).toEqual(['Mark 2 applied']);
});

it('while resumes are tailoring there is no filled button, and export of the ready ones stays reachable', () => {
  draw({ needsResume: 0, tailoring: 2 });
  expect(screen.getByRole('heading').textContent).toContain('Tailoring 2 resumes…');
  expect(filled()).toEqual([]);
  expect(screen.getByRole('button', { name: 'Export 2 to sheet' })).toBeTruthy();
});
