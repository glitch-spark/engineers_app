// @vitest-environment jsdom
// The Performance tab's table: bidders and the owner's own profiles ranked in ONE list (design 2026-12-15, §4).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { PerfRow } from '../../lib/perfRows';
import PerformanceTable from './PerformanceTable';

afterEach(cleanup);

const bidderRow = (over: Partial<PerfRow> = {}): PerfRow => ({
  kind: 'bidder', key: 'b1', name: 'Ana', sub: 'Dev-A · $0.06/bid', profileId: 'p1',
  bids: 158, hitRate: 0.6, hitDays: 3, weekdays: 5, interviews: 4, per100: 2.53, change: null,
  approvalRate: 0.967, approved: 150, reviewed: 155, costPerInterview: 1.2, lastBidAt: null,
  ownerName: 'Pedro', bidder: { id: 'b1', name: 'Ana' } as PerfRow['bidder'], ...over,
});

const selfRow = (over: Partial<PerfRow> = {}): PerfRow => ({
  kind: 'self', key: 'self:a1', name: 'You', sub: 'Alpha', profileId: 'a1',
  bids: 45, hitRate: 0, hitDays: 0, weekdays: 5, interviews: 2, per100: 4.44, change: null,
  approvalRate: null, approved: 0, reviewed: 0, costPerInterview: null, lastBidAt: null,
  ownerName: 'Pedro', bidder: null, ...over,
});

const totals = { total: 203, interviews: 6, hitRate: 0.3, per100: 2.95, approvalRate: 0.967, costPerInterview: 1.2 };

function renderTable(rows: PerfRow[], over: Record<string, unknown> = {}) {
  return render(
    <PerformanceTable
      rows={rows}
      totals={totals}
      platformPer100={null}
      showOwner={false}
      onOpenBidder={vi.fn()}
      onOpenProfile={vi.fn()}
      renderStatus={() => null}
      renderActions={() => <button type="button">Actions</button>}
      {...over}
    />,
  );
}

const headerIndex = (label: string) => screen.getAllByRole('columnheader').findIndex((h) => h.textContent?.startsWith(label));
/** The cells of a row, with the sticky name `th` excluded, as getAllByRole('cell') already does. */
const cellsOf = (name: RegExp) => within(screen.getByRole('row', { name })).getAllByRole('cell').map((c) => c.textContent);

describe('PerformanceTable', () => {
  it('names the first column Who, because it lists two kinds of thing', () => {
    renderTable([bidderRow(), selfRow()]);
    expect(screen.getAllByRole('columnheader')[0].textContent).toContain('Who');
  });

  it('renders an em dash, never a zero, for a self row’s approval and cost', () => {
    renderTable([selfRow()]);
    const cells = cellsOf(/^You/);
    const approvalAt = headerIndex('Approval') - 1;
    const costAt = headerIndex('Cost per interview') - 1;
    expect(cells[approvalAt]).toBe('—');
    expect(cells[costAt]).toBe('—');
    expect(screen.queryByText('$0')).toBeNull();
    // Days at 50+ DOES read 0% here, and should: the profile really did hit the target on no day.
    // The distinction is the point — a zero that was measured, against a column that cannot apply.
    expect(cells[headerIndex('Days at 50+') - 1]).toBe('0%0 of 5');
  });

  it('gives a self row no actions menu, and a bidder row one', () => {
    renderTable([bidderRow(), selfRow()]);
    expect(within(screen.getByRole('row', { name: /^Ana/ })).getByRole('button', { name: 'Actions' })).toBeTruthy();
    expect(within(screen.getByRole('row', { name: /^You/ })).queryByRole('button', { name: 'Actions' })).toBeNull();
  });

  it('opens the bidder from a bidder row and the profile from a self row', () => {
    const onOpenBidder = vi.fn();
    const onOpenProfile = vi.fn();
    renderTable([bidderRow(), selfRow()], { onOpenBidder, onOpenProfile });
    fireEvent.click(screen.getByRole('button', { name: /Ana/ }));
    expect(onOpenBidder).toHaveBeenCalledWith('b1');
    fireEvent.click(screen.getByRole('button', { name: /You/ }));
    expect(onOpenProfile).toHaveBeenCalledWith('a1');
  });

  it('ranks a self row among the bidders when a column is sorted', () => {
    // Sorted by bids, the 300-bid own profile outranks the 158-bid bidder.
    renderTable([bidderRow(), selfRow({ bids: 300 })]);
    fireEvent.click(screen.getByRole('button', { name: /Bids/ }));
    const names = screen.getAllByRole('row').slice(1, 3).map((r) => r.textContent ?? '');
    expect(names[0]).toContain('You');
    expect(names[1]).toContain('Ana');
  });

  it('says the total covers both kinds only when a self row is present', () => {
    renderTable([bidderRow(), selfRow()]);
    expect(screen.getByText(/Total · bidders \+ your profiles/)).toBeTruthy();
    cleanup();
    renderTable([bidderRow()]);
    expect(screen.getByRole('row', { name: /^Total/ })).toBeTruthy();
    expect(screen.queryByText(/your profiles/)).toBeNull();
  });

  it('keeps approval and cost in the total to bidders only, and says so in text', () => {
    renderTable([bidderRow(), selfRow()]);
    const total = within(screen.getByRole('row', { name: /^Total/ }));
    // Not hidden in a title: the note is readable text.
    expect(total.getAllByText(/bidders only/).length).toBeGreaterThan(0);
  });

  it('shows the bidders alone when the period has no self rows', () => {
    renderTable([bidderRow()]);
    expect(screen.getByRole('row', { name: /^Ana/ })).toBeTruthy();
    expect(screen.queryByText('You')).toBeNull();
  });

  it('is a labelled region a keyboard can scroll sideways', () => {
    renderTable([bidderRow()]);
    const region = screen.getByRole('region', { name: /performance/i });
    expect(region.getAttribute('tabindex')).toBe('0');
  });
});
