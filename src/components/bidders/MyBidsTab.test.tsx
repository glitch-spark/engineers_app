// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { BidPerformance, SelfBidRow } from '../../api/endpoints';
import MyBidsTab from './MyBidsTab';

afterEach(cleanup);

const pedro: SelfBidRow = {
  ownerId: 'o1', ownerName: 'Pedro', total: 7, weekly: [3, 4], interviews: 1, lastBidAt: null,
  profiles: [
    { accountId: 'a1', name: 'Alpha', total: 5, weekly: [1, 4], interviews: 1 },
    { accountId: 'a2', name: 'Zeta', total: 2, weekly: [2, 0], interviews: 0 },
  ],
};
const maria: SelfBidRow = {
  ownerId: 'o2', ownerName: 'Maria', total: 3, weekly: [3, 0], interviews: 0, lastBidAt: null,
  profiles: [{ accountId: 'a3', name: 'Gamma', total: 3, weekly: [3, 0], interviews: 0 }],
};

const weekData = (selfRows: SelfBidRow[]) => ({
  label: 'Pay week ending Sun Nov 29',
  weeks: [{ start: '2026-11-23', end: '2026-11-29', partial: false }],
  payWeek: {
    start: 'a', end: 'b', label: 'x', timezone: 'UTC',
    days: [{ day: '2026-11-23', isToday: false, isFuture: false }, { day: '2026-11-24', isToday: false, isFuture: false }],
  },
  selfRows,
}) as unknown as BidPerformance;

const monthData = () => ({
  label: 'November 2026',
  weeks: [{ start: '2026-11-01', end: '2026-11-08', partial: false }, { start: '2026-11-09', end: '2026-11-15', partial: false }],
  payWeek: null,
  selfRows: [{ ...pedro, weekly: [6, 1], total: 7, profiles: [
    { accountId: 'a1', name: 'Alpha', total: 5, weekly: [1, 4], interviews: 1 },
    { accountId: 'a2', name: 'Zeta', total: 2, weekly: [2, 0], interviews: 0 },
  ] }],
}) as unknown as BidPerformance;

const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((c) => c.textContent);

/** Pedro's two profiles in different locations: Alpha in the US, Zeta in LATAM. */
const pedroByRegion: SelfBidRow = {
  ...pedro,
  profiles: [
    { accountId: 'a1', name: 'Alpha', total: 5, weekly: [1, 4], interviews: 1, region: 'US' },
    { accountId: 'a2', name: 'Zeta', total: 2, weekly: [2, 0], interviews: 0, region: 'Latam' },
  ],
};

describe('MyBidsTab location', () => {
  it('shows every profile with no location picked', () => {
    render(<MyBidsTab data={weekData([pedroByRegion])} allOwners={false} onOpen={vi.fn()} />);
    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.getByText('Zeta')).toBeTruthy();
  });

  it('keeps only that location\'s profiles and retotals the Total row', () => {
    render(<MyBidsTab data={weekData([pedroByRegion])} allOwners={false} location="US" onOpen={vi.fn()} />);
    expect(screen.getByText('Alpha')).toBeTruthy();
    expect(screen.queryByText('Zeta')).toBeNull();
    // Alpha alone: 1 and 4 across the days, 5 bids, 1 interview — not Pedro's 3 / 4 / 7.
    const total = screen.getByRole('row', { name: /^Total/ });
    expect(cells(total)).toEqual(['1', '4', '5', '1']);
  });

  it('says the location hid them rather than claiming there are no bids', () => {
    const clear = vi.fn();
    render(<MyBidsTab data={weekData([pedroByRegion])} allOwners={false} location="EU" onClearLocation={clear} onOpen={vi.fn()} />);
    expect(screen.getByText('No own bids in EU in this period')).toBeTruthy();
    expect(screen.queryByText('No own bids in this period')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show all locations' }));
    expect(clear).toHaveBeenCalled();
  });

  it('still shows the plain empty state when the period itself has no bids', () => {
    render(<MyBidsTab data={weekData([])} allOwners={false} location="US" onOpen={vi.fn()} />);
    expect(screen.getByText('No own bids in this period')).toBeTruthy();
  });

  it('leaves out a profile with no location', () => {
    const noRegion = { ...pedro, profiles: [{ accountId: 'a9', name: 'Nowhere', total: 2, weekly: [2, 0], interviews: 0 }] };
    render(<MyBidsTab data={weekData([noRegion])} allOwners={false} location="US" onOpen={vi.fn()} />);
    expect(screen.queryByText('Nowhere')).toBeNull();
    expect(screen.getByText('No own bids in US in this period')).toBeTruthy();
  });
});

describe('MyBidsTab', () => {
  it('opens with the source line', () => {
    render(<MyBidsTab data={weekData([pedro])} allOwners={false} onOpen={vi.fn()} />);
    expect(screen.getByText('Your own bids from Bid Track · Pay week ending Sun Nov 29')).toBeTruthy();
  });

  it('one row per profile, then a Total row', () => {
    render(<MyBidsTab data={weekData([pedro])} allOwners={false} onOpen={vi.fn()} />);
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows).toHaveLength(3);
    const [alpha, zeta, total] = rows;
    expect(within(alpha).getByRole('rowheader').textContent).toBe('Alpha');
    expect([cells(alpha).at(-2), cells(alpha).at(-1)]).toEqual(['5', '1']);
    expect([cells(zeta).at(-2), cells(zeta).at(-1)]).toEqual(['2', '0']);
    expect(within(total).getByRole('rowheader').textContent).toBe('Total');
    expect([cells(total).at(-2), cells(total).at(-1)]).toEqual(['7', '1']);
  });

  it("a day cell opens that profile's bids for the day", () => {
    const onOpen = vi.fn();
    render(<MyBidsTab data={weekData([pedro])} allOwners={false} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Zeta, Mon Nov 23: 2 bids' }));
    expect(onOpen).toHaveBeenCalledWith({ ownerId: 'o1', ownerName: 'Pedro', accountId: 'a2', profileName: 'Zeta', day: '2026-11-23' });
  });

  it('a profile name opens its pay week when one pay week is shown', () => {
    const onOpen = vi.fn();
    render(<MyBidsTab data={weekData([pedro])} allOwners={false} onOpen={onOpen} />);
    fireEvent.click(screen.getByRole('button', { name: 'Alpha' }));
    expect(onOpen).toHaveBeenCalledWith({ ownerId: 'o1', ownerName: 'Pedro', accountId: 'a1', profileName: 'Alpha', week: '2026-11-23' });
  });

  it('in a month the name is plain text and a pay-week cell opens that week', () => {
    const onOpen = vi.fn();
    render(<MyBidsTab data={monthData()} allOwners={false} onOpen={onOpen} />);
    expect(screen.queryByRole('button', { name: 'Alpha' })).toBeNull();
    expect(screen.getByText('Alpha')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Alpha, Nov 9–15: 4 bids' }));
    expect(onOpen).toHaveBeenCalledWith({ ownerId: 'o1', ownerName: 'Pedro', accountId: 'a1', profileName: 'Alpha', week: '2026-11-15' });
  });

  it('All owners: one block per owner', () => {
    render(<MyBidsTab data={weekData([pedro, maria])} allOwners onOpen={vi.fn()} />);
    expect(screen.getByRole('heading', { name: 'Pedro' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Maria' })).toBeTruthy();
    expect(screen.getAllByRole('rowheader', { name: 'Total' })).toHaveLength(2);
  });

  it('empty says so and links Bid Track', () => {
    render(<MyBidsTab data={weekData([])} allOwners={false} onOpen={vi.fn()} />);
    expect(screen.getByText('No own bids in this period')).toBeTruthy();
    expect(screen.getByText('Jobs you apply to with Bid Track signed in as yourself show up here.')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Download Bid Track' }).getAttribute('href')).toMatch(/\/ext\/download$/);
  });

  it('says how to open a profile when the period is not a single pay week', () => {
    render(<MyBidsTab data={monthData()} allOwners={false} onOpen={vi.fn()} />);
    expect(screen.getByText('Pick a single pay week to open a profile\u2019s bids.')).toBeTruthy();
  });

  it('does not say that when a pay week is shown and the names already open', () => {
    render(<MyBidsTab data={weekData([pedro])} allOwners={false} onOpen={vi.fn()} />);
    expect(screen.queryByText(/Pick a single pay week/)).toBeNull();
  });

  it('never says Self', () => {
    render(<MyBidsTab data={weekData([pedro])} allOwners={false} onOpen={vi.fn()} />);
    expect(screen.queryByText(/self/i)).toBeNull();
  });
});
