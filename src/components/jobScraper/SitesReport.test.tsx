// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import SitesReport from './SitesReport';

const api = vi.hoisted(() => ({ getDaySites: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

beforeEach(() => {
  api.getDaySites.mockResolvedValue({ sites: [
    { site: 'dice', new: 100, shown: 80, approved: 3, skipped: 9 },
    { site: 'indeed', new: 50, shown: 40, approved: 0, skipped: 0 },
  ] });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('SitesReport', () => {
  it('is folded by default and shows approve rates when opened', async () => {
    render(<SWRConfig value={{ provider: () => new Map() }}><SitesReport day="2026-12-02" /></SWRConfig>);
    const toggle = await screen.findByRole('button', { name: 'Sites (2)' });
    expect(screen.queryByText('dice')).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText('dice').closest('tr')!.textContent).toContain('25%');
    expect(screen.getByText('indeed').closest('tr')!.textContent).toContain('–');
    expect(api.getDaySites).toHaveBeenCalledWith('2026-12-02');
  });
});
