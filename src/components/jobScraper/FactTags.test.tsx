// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import type { JobFacts } from '../../api/endpoints';
import FactTags from './FactTags';

afterEach(cleanup);

const NOW = new Date('2026-12-03T12:00:00Z');
const facts = (f: Partial<JobFacts>): JobFacts => ({
  workMode: null, locations: [], workAuth: 'unknown', clearance: 'unknown', seniority: null, minYears: null, source: 'rules', ...f,
});
const tags = () => screen.getAllByRole('listitem').map((li) => li.textContent);

describe('FactTags', () => {
  it('renders a sample facts object as tags', () => {
    render(<FactTags now={NOW} postedAt="2026-12-01T10:00:00" facts={facts({
      workMode: 'remote', locations: ['US'], workAuth: 'no_sponsorship', clearance: 'required', seniority: 'senior', minYears: 5,
    })} />);
    expect(tags()).toEqual(['Remote · US', 'Clearance req.', 'No sponsorship', 'Senior', '5+ yrs', 'posted 2 d']);
  });

  it('worldwide, hybrid, citizens only, hours', () => {
    render(<FactTags now={NOW} postedAt="2026-12-03T06:00:00" facts={facts({ workMode: 'remote', locations: ['worldwide'], workAuth: 'citizens_only' })} />);
    expect(tags()).toEqual(['Remote · Worldwide', 'Citizens only', 'posted 6 h']);
    cleanup();
    render(<FactTags now={NOW} postedAt={null} facts={facts({ workMode: 'hybrid' })} />);
    expect(tags()).toEqual(['Hybrid']);
  });

  it('no facts: only the posted tag', () => {
    render(<FactTags now={NOW} postedAt="2026-11-30T12:00:00" facts={null} />);
    expect(tags()).toEqual(['posted 3 d']);
  });
});
