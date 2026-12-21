// Week split arithmetic, week of Mon 2026-12-14. Run: npm run test:node
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assignedTargets, effectiveTargets, evenSplit, evenSplitRest, goalTotals, leftToPlan, openDays, weekDates } from '../src/lib/weekSplit.ts';

const WEEK = '2026-12-14';
const week = (over) => ({ weekStart: WEEK, goal: { bidsSelf: 1200 }, satGoal: { bidsSelf: 200 }, dayBids: {}, days: [], ...over });

test('left to plan counts Mon-Fri and Saturday apart', () => {
  const left = leftToPlan(week({ dayBids: { '2026-12-14': 250, '2026-12-19': 200 } }));
  assert.deepEqual(left, { weekday: 750, saturday: 0 });
});

test('a split over the goal reports a negative', () => {
  const left = leftToPlan(week({ dayBids: { '2026-12-14': 600, '2026-12-15': 600, '2026-12-16': 0, '2026-12-17': 0, '2026-12-18': 0, '2026-12-19': 200 } }));
  assert.equal(left.weekday, -200);
  assert.equal(leftToPlan(week({ dayBids: { '2026-12-14': 1100 } })).weekday, -100);
});

test('a null Saturday share reads as the even Mon-Sat split, not 0', () => {
  const t = goalTotals({ bidsSelf: 1003 }, null); // 1003/6 = 167.17: ceil 168, round 167
  assert.deepEqual([t.saturday, t.weekday, t.evenSat], [168, 835, true]);
  assert.deepEqual(goalTotals({ bidsSelf: 0 }, null), { saturday: 0, weekday: 0, week: 0, evenSat: true });
});

const posted = (date, bids) => ({ date, submitted: true, goal: { bidsSelf: bids } });
const unposted = (date, bids) => ({ date, submitted: false, goal: { bidsSelf: bids } });

test('a posted day counts its frozen target, not the stored split', () => {
  const w = week({ dayBids: { '2026-12-14': 250, '2026-12-15': 250 }, days: [posted('2026-12-14', 300), unposted('2026-12-15', 999)] });
  assert.equal(effectiveTargets(w)['2026-12-14'], 300);
  assert.equal(effectiveTargets(w)['2026-12-15'], 250);
});

test('a posted day goes through left to plan, so the footer agrees with the row', () => {
  const w = week({ dayBids: { '2026-12-14': 250 }, days: [posted('2026-12-14', 300)] });
  assert.deepEqual(leftToPlan(w), { weekday: 700, saturday: 200 });
});

test('an empty split is the even fallback in the targets but leaves the whole goal to plan', () => {
  const w = week({ dayBids: {} });
  assert.deepEqual(effectiveTargets(w), { '2026-12-14': 200, '2026-12-15': 200, '2026-12-16': 200, '2026-12-17': 200, '2026-12-18': 200, '2026-12-19': 200 });
  assert.deepEqual(assignedTargets(w), { '2026-12-14': 0, '2026-12-15': 0, '2026-12-16': 0, '2026-12-17': 0, '2026-12-18': 0, '2026-12-19': 0 });
  assert.deepEqual(leftToPlan(w), { weekday: 1000, saturday: 200 });
});

test('split evenly after a posted day spreads what is left over the unposted days only', () => {
  const w = week({ days: [posted('2026-12-14', 150)] });
  const s = evenSplitRest(w, WEEK);
  // 850 over four days: the 2 left over go to the first open days, one each
  assert.deepEqual(s, { '2026-12-15': 213, '2026-12-16': 213, '2026-12-17': 212, '2026-12-18': 212, '2026-12-19': 200 });
  assert.deepEqual(leftToPlan({ ...w, dayBids: s }), { weekday: 0, saturday: 0 });
});

test('split evenly with nothing posted matches evenSplit', () => {
  assert.deepEqual(evenSplitRest(week({}), WEEK), evenSplit({ bidsSelf: 1200 }, { bidsSelf: 200 }, WEEK));
});

test('split evenly leaves days before today at their planned value', () => {
  const w = week({ dayBids: { '2026-12-14': 220, '2026-12-15': 220 } });
  assert.deepEqual(evenSplitRest(w, '2026-12-16'), { '2026-12-16': 187, '2026-12-17': 187, '2026-12-18': 186, '2026-12-19': 200 });
});

test('split evenly midweek with nothing planned covers the whole goal, and again gives the same', () => {
  const w = week({});
  const s = evenSplitRest(w, '2026-12-16');
  assert.deepEqual(s, { '2026-12-14': 0, '2026-12-15': 0, '2026-12-16': 334, '2026-12-17': 333, '2026-12-18': 333, '2026-12-19': 200 });
  const split = { ...w, dayBids: s };
  assert.deepEqual(leftToPlan(split), { weekday: 0, saturday: 0 });
  assert.deepEqual({ ...split.dayBids, ...evenSplitRest(split, '2026-12-16') }, s); // as the page applies it
});

test('split evenly counts a posted past day at its frozen target with nothing planned', () => {
  const w = week({ days: [posted('2026-12-14', 150)] });
  assert.deepEqual(evenSplitRest(w, '2026-12-16'), { '2026-12-15': 0, '2026-12-16': 284, '2026-12-17': 283, '2026-12-18': 283, '2026-12-19': 200 });
});

test('split evenly says 0 for a past day nobody planned, and leaves a planned 0, a planned day and a posted day out', () => {
  // The server gives a day missing from dayBids its even share, so its 0 has to be said.
  const w = week({ dayBids: { '2026-12-14': 100, '2026-12-15': 0 }, days: [posted('2026-12-16', 100), unposted('2026-12-17', 200)] });
  assert.deepEqual(evenSplitRest(w, '2026-12-18'), { '2026-12-17': 0, '2026-12-18': 800, '2026-12-19': 200 });
  assert.deepEqual(evenSplitRest(w, '2026-12-19'), { '2026-12-17': 0, '2026-12-18': 0, '2026-12-19': 200 });
});

test('split evenly plans 0 when the past days already reach the goal', () => {
  const w = week({ dayBids: { '2026-12-14': 1100 } });
  assert.equal(evenSplitRest(w, '2026-12-18')['2026-12-18'], 0);
});

test('a day is open from today on until its standup is posted', () => {
  const w = week({ days: [posted('2026-12-17', 100), unposted('2026-12-18', 100)] });
  assert.deepEqual(openDays(w, '2026-12-16'), ['2026-12-16', '2026-12-18', '2026-12-19']);
});

test('a null Saturday share is the even share through the targets and left to plan', () => {
  const w = week({ goal: { bidsSelf: 1003 }, satGoal: null, dayBids: { '2026-12-14': 100, '2026-12-19': 100 } });
  assert.equal(effectiveTargets(w)['2026-12-19'], 100);
  assert.deepEqual(leftToPlan(w), { weekday: 735, saturday: 68 });
  assert.equal(effectiveTargets(week({ goal: { bidsSelf: 1003 }, satGoal: null }))['2026-12-19'], 168);
});

test('a Saturday share over the goal is clamped to the goal', () => {
  const t = goalTotals({ bidsSelf: 100 }, { bidsSelf: 200 });
  assert.deepEqual([t.saturday, t.weekday], [100, 0]);
  const s = evenSplit({ bidsSelf: 100 }, { bidsSelf: 200 }, WEEK);
  assert.equal(Object.values(s).reduce((a, b) => a + b, 0), 100);
});

test('an even split with no Saturday goal gives Saturday its even share', () => {
  const s = evenSplit({ bidsSelf: 1003 }, null, WEEK);
  assert.equal(s['2026-12-19'], 168);
  assert.equal(s['2026-12-18'], 835 - 4 * 167);
});

test('an even split gives the remainder to Friday', () => {
  assert.deepEqual(evenSplit({ bidsSelf: 1002 }, { bidsSelf: 200 }, WEEK)['2026-12-18'], 162); // 160*4 + 162 = 802
});

test('an even split puts the Saturday total on Saturday', () => {
  assert.equal(evenSplit({ bidsSelf: 1200 }, { bidsSelf: 300 }, WEEK)['2026-12-19'], 300);
});

test('with no Saturday share the whole total spreads Mon-Fri', () => {
  const s = evenSplit({ bidsSelf: 1200 }, { bidsSelf: 0 }, WEEK);
  assert.equal(s['2026-12-19'], 0);
  assert.equal(s['2026-12-14'], 240);
});

test('week dates are the six working days', () => {
  const d = weekDates(WEEK);
  assert.equal(d.length, 6);
  assert.deepEqual([d[0], d[5]], ['2026-12-14', '2026-12-19']);
});
