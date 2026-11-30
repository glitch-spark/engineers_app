// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { JobsTable } from './JobsTable';
import type { ScrapedJob } from '../../api/endpoints';

afterEach(cleanup);

const job = (over: Partial<ScrapedJob> = {}): ScrapedJob => ({
  id: 'j1',
  url: 'https://example.com/job/1',
  title: 'Backend Engineer',
  company: 'Acme',
  companySize: '200 employees',
  sizeBand: 'le1k',
  role: 'backend',
  location: 'Remote',
  postedAt: '2026-11-20T00:00:00Z',
  firstSeenAt: '2026-11-21T00:00:00Z',
  sites: [{ site: 'linkedin', firstSeenAt: '2026-11-21T00:00:00Z' }],
  possibleDuplicate: false,
  manual: false,
  exportedAt: null,
  applied: false,
  ...over,
});

describe('JobsTable', () => {
  it('renders size band and badges', () => {
    render(<JobsTable loading={false} jobs={[job({ applied: true, possibleDuplicate: true })]} />);
    expect(screen.getByText('≤1k')).toBeTruthy();
    expect(screen.getByText('Applied')).toBeTruthy();
    expect(screen.getByText('Possible duplicate')).toBeTruthy();
  });

  it('shows dash for missing posted date', () => {
    render(<JobsTable loading={false} jobs={[job({ postedAt: null })]} />);
    expect(screen.getAllByText('—').length).toBeGreaterThanOrEqual(1);
  });

  it('lists every site', () => {
    const sites = [
      { site: 'linkedin', firstSeenAt: '2026-11-21T00:00:00Z' },
      { site: 'indeed', firstSeenAt: '2026-11-22T00:00:00Z' },
    ];
    render(<JobsTable loading={false} jobs={[job({ sites })]} />);
    expect(screen.getByText('linkedin, indeed')).toBeTruthy();
  });

  it('empty state when no jobs', () => {
    render(<JobsTable loading={false} jobs={[]} />);
    expect(screen.getByText('No jobs match these filters.')).toBeTruthy();
  });

  it('title link is safe', () => {
    render(<JobsTable loading={false} jobs={[job({ url: 'javascript:alert(1)' })]} />);
    expect(screen.getByText('Backend Engineer').closest('a')?.getAttribute('href') ?? null).toBeNull();
  });

  it('shows an error message instead of the empty state', () => {
    render(<JobsTable loading={false} jobs={[]} error="boom" />);
    expect(screen.getByRole('alert').textContent).toContain('boom');
    expect(screen.queryByText('No jobs match these filters.')).toBeNull();
  });

  it('title link opens in a new tab safely', () => {
    render(<JobsTable loading={false} jobs={[job()]} />);
    const a = screen.getByText('Backend Engineer').closest('a')!;
    expect(a.getAttribute('target')).toBe('_blank');
    expect(a.getAttribute('rel')).toBe('noopener noreferrer');
  });

  it('shows the error above existing rows', () => {
    render(<JobsTable loading={false} error="boom" jobs={[job()]} />);
    expect(screen.getByRole('alert').textContent).toContain("Couldn't load jobs: boom");
    expect(screen.getByText('Backend Engineer')).toBeTruthy();
  });
});
