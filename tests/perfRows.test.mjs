// perfRows: one ranked list of bidder rows and the owner's own profile rows (design 2026-12-15, §2).
import test from 'node:test';
import assert from 'node:assert/strict';
import { perfRows } from '../src/lib/perfRows.ts';

const bidder = (over = {}) => ({
  id: 'b1', name: 'Ana', ownerName: 'Pedro', profileId: 'p1', profileName: 'Dev-A', status: 'active',
  weekly: [100, 58], total: 158, approved: 150, pending: 3, rejected: 5, previousTotal: 140, change: 0.129,
  longestStreak: 3, currentStreak: 2, hitDays: 3, weekdays: 5, hitRate: 0.6, avgPerWeekday: 31.6,
  interviews: 4, sharedProfile: false, sharedWith: [], profileSelfBids: false, untaggedInterviews: 0,
  days: [], per100: 2.53, lastBidAt: '2026-12-12T10:00:00Z', reviewed: 155, approvalRate: 0.967,
  costPerInterview: 1.2, ...over,
});

const selfProfile = (over = {}) => ({
  accountId: 'a1', name: 'Alpha', total: 45, weekly: [20, 25], interviews: 2, region: 'US',
  longestStreak: 0, currentStreak: 0, hitDays: 0, weekdays: 5, hitRate: 0, per100: 4.44,
  change: null, lastBidAt: '2026-12-13T09:00:00Z', ...over,
});

const data = (over = {}) => ({
  period: 'week', start: '2026-12-07', end: '2026-12-13', label: 'Pay week ending Sun Dec 13',
  recordsStart: null, weeks: [], bidders: [bidder()],
  selfRows: [{ ownerId: 'u1', ownerName: 'Pedro', total: 45, weekly: [20, 25], interviews: 2, lastBidAt: null,
    profiles: [selfProfile()] }],
  totals: {},
  ...over,
});

test('a bidder row keeps its name, money numbers and its source row', () => {
  const [row] = perfRows(data({ selfRows: [] }), 'u1', false);
  assert.equal(row.kind, 'bidder');
  assert.equal(row.key, 'b1');
  assert.equal(row.name, 'Ana');
  assert.equal(row.sub, 'Dev-A', 'the profile is the second line, as the table has always shown it');
  assert.equal(row.bids, 158);
  assert.equal(row.approvalRate, 0.967);
  assert.equal(row.costPerInterview, 1.2);
  assert.ok(row.bidder, 'the table needs the source row for status and the ⋯ menu');
});

test('a self row is one row per profile, with no approval, cost or source row', () => {
  const rows = perfRows(data(), 'u1', false);
  const own = rows.find((r) => r.kind === 'self');
  assert.equal(own.key, 'self:a1');
  assert.equal(own.bids, 45);
  assert.equal(own.per100, 4.44);
  // Not 0, not $0: a self profile is never approved and never paid.
  assert.equal(own.approvalRate, null);
  assert.equal(own.costPerInterview, null);
  assert.equal(own.bidder, null);
  assert.equal(own.profileId, 'a1');
});

test('a self row of the viewer reads "You", with the profile under it', () => {
  const own = perfRows(data(), 'u1', false).find((r) => r.kind === 'self');
  assert.equal(own.name, 'You');
  assert.equal(own.sub, 'Alpha');
});

test("a self row of another owner reads that owner's name", () => {
  // An admin looking at Pedro's team: it is not the admin's own work.
  const own = perfRows(data(), 'admin-id', false).find((r) => r.kind === 'self');
  assert.equal(own.name, 'Pedro');
  assert.equal(own.sub, 'Alpha');
});

test('under all owners a self row reads just the profile, because the Owner column carries the owner', () => {
  const own = perfRows(data(), 'u1', true).find((r) => r.kind === 'self');
  assert.equal(own.name, 'Alpha');
  assert.equal(own.sub, null, 'nothing is repeated: the Owner column already names the owner');
  assert.equal(own.ownerName, 'Pedro');
});

test('a response with no selfRows at all returns the bidders alone', () => {
  const rows = perfRows(data({ selfRows: undefined }), 'u1', false);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].kind, 'bidder');
});

test('an older server without the self performance fields still yields a row, with nulls', () => {
  const bare = { accountId: 'a9', name: 'Bare', total: 10, weekly: [10, 0], interviews: 0 };
  const own = perfRows(
    data({ selfRows: [{ ownerId: 'u1', ownerName: 'Pedro', total: 10, weekly: [], interviews: 0, lastBidAt: null, profiles: [bare] }] }),
    'u1', false,
  ).find((r) => r.kind === 'self');
  assert.equal(own.hitRate, null);
  assert.equal(own.per100, null);
  assert.equal(own.weekdays, 0);
  assert.equal(own.lastBidAt, null);
});

test('rows are not sorted here: the table owns the order', () => {
  // Self row has fewer bids but comes after the bidder only because that is input order.
  const rows = perfRows(data(), 'u1', false);
  assert.deepEqual(rows.map((r) => r.kind), ['bidder', 'self']);
});
