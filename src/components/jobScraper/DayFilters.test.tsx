// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import DayFilters from './DayFilters';
import { DAY_URL_DEFAULTS } from '../../lib/jobScraperFilters';

afterEach(() => cleanup());

describe('DayFilters teamOnly', () => {
  const values = { ...DAY_URL_DEFAULTS, band: 'unknown', workMode: 'remote', location: 'us', posted: '30d', q: 'acme', source: 'manual' };
  const renderIt = (patch = vi.fn()) => {
    render(<DayFilters teamOnly values={values} patch={patch} locked="Change these on To review" badSites={<p>bad sites here</p>} />);
    return patch;
  };

  it("shows only the team's filters, with their values, each locked", () => {
    renderIt();
    for (const name of [/^Role: All SWE/, /^Location: US/, /^Work mode: Remote/, /^Posted: 30 d/, /^Size: Unknown/, /^More/]) {
      expect(screen.getByRole('button', { name })).toBeTruthy();
    }
    expect(screen.getByText('bad sites here')).toBeTruthy();
    expect(screen.queryByLabelText('Search')).toBeNull();
    expect(screen.queryByRole('button', { name: /^Source/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Clear all' })).toBeNull();
  });

  it('a locked filter opens read only: its options are disabled (a browser sends no click to them)', () => {
    renderIt();
    fireEvent.click(screen.getByRole('button', { name: /^Size: Unknown/ }));
    expect(screen.getByText('Change these on To review')).toBeTruthy();
    const unknown = screen.getByRole('checkbox', { name: 'Unknown' }) as HTMLInputElement;
    expect(unknown.checked).toBe(true);
    expect(unknown.matches(':disabled')).toBe(true);
  });
});
