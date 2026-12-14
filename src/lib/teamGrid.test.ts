import { describe, expect, it } from 'vitest';
import { bidsPlan, regionPerDay, regionWeeks } from './teamGrid';

describe('bidsPlan', () => {
  const u = (bidsSelf: number, bidsBidder: number, satGoal: { bidsSelf: number | null; bidsBidder: number | null } | null = null) =>
    ({ goal: { bidsSelf, bidsBidder }, satGoal });
  it('per day + Saturday from the stored total; an older plan (no Saturday) is an even Mon–Sat split', () => {
    expect(bidsPlan(u(1100, 0, { bidsSelf: 100, bidsBidder: 0 }), 'bidsSelf')).toEqual({ daily: 200, sat: 100, even: false, total: 1100 });
    expect(bidsPlan(u(600, 0), 'bidsSelf')).toEqual({ daily: 100, sat: 100, even: true, total: 600 });
    expect(bidsPlan(u(0, 0), 'bidsSelf')).toEqual({ daily: 0, sat: 0, even: false, total: 0 });
    expect(bidsPlan(u(0, 1000, { bidsSelf: null, bidsBidder: 300 }), 'bidsBidder')).toEqual({ daily: 200, sat: 0, even: false, total: 1000 }); // Mon–Fri only
  });
});

describe('self bids by location: per day <-> week', () => {
  const athen = { goal: { bidsSelf: 1100, bidsBidder: 0 }, satGoal: { bidsSelf: 100, bidsBidder: 0 } };
  it("round-trips on the grid's numbers", () => {
    expect(regionWeeks({ bidsSelfUs: 200 }, athen)).toEqual({ bidsSelfUs: 1100, bidsSelfEu: 0, bidsSelfLatam: 0 });
    expect(regionPerDay(1100, athen)).toBe(200);
    expect(regionWeeks({ bidsSelfUs: 100 }, athen).bidsSelfUs).toBe(550);
    expect(regionPerDay(550, athen)).toBe(100);
    expect(regionPerDay(regionWeeks({ bidsSelfUs: 37 }, athen).bidsSelfUs, athen)).toBe(37);
  });
  it('a split that adds up to the daily total adds up to the week total', () => {
    const w = regionWeeks({ bidsSelfUs: 67, bidsSelfEu: 67, bidsSelfLatam: 66 }, athen);
    expect(w.bidsSelfUs + w.bidsSelfEu + w.bidsSelfLatam).toBe(1100);
  });
  it('three locations with a Saturday number: every typed day comes back as typed', () => {
    const p = { goal: { bidsSelf: 31, bidsBidder: 0 }, satGoal: { bidsSelf: 6, bidsBidder: 0 } }; // 5 a day + 6 Sat
    const w = regionWeeks({ bidsSelfUs: 2, bidsSelfEu: 2, bidsSelfLatam: 1 }, p);
    expect(w.bidsSelfUs + w.bidsSelfEu + w.bidsSelfLatam).toBe(31);
    expect([regionPerDay(w.bidsSelfUs, p), regionPerDay(w.bidsSelfEu, p), regionPerDay(w.bidsSelfLatam, p)]).toEqual([2, 2, 1]);
  });
  it('an even-split week and an empty one', () => {
    const even = { goal: { bidsSelf: 1000, bidsBidder: 0 }, satGoal: null };
    expect(regionPerDay(regionWeeks({ bidsSelfUs: 100 }, even).bidsSelfUs, even)).toBe(100);
    expect(regionWeeks({ bidsSelfUs: 5 }, { goal: { bidsSelf: 0, bidsBidder: 0 }, satGoal: null }).bidsSelfUs).toBe(0);
    expect(regionPerDay(0, { goal: { bidsSelf: 0, bidsBidder: 0 }, satGoal: { bidsSelf: 0, bidsBidder: 0 } })).toBe(0);
  });
});
