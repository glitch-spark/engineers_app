// Week split arithmetic, week of Mon 2026-12-14. Run: npm run test:node
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { effectiveTargets, evenSplit, goalTotals, leftToPlan, paceShare, weekDates } from '../src/lib/weekSplit.ts';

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
  const t = goalTotals({ bidsSelf: 1200 }, null);
  assert.deepEqual([t.saturday, t.weekday, t.evenSat], [200, 1000, true]);
});

test('a posted day counts its frozen target, not the stored split', () => {
  const w = week({ dayBids: { '2026-12-14': 250 }, days: [{ date: '2026-12-14', submitted: true, goal: { bidsSelf: 300 } }] });
  assert.equal(effectiveTargets(w)['2026-12-14'], 300);
});

test('an even split gives the remainder to Friday', () => {
  assert.deepEqual(evenSplit({ bidsSelf: 1002 }, { bidsSelf: 200 }, WEEK)['2026-12-18'], 162); // 160*4 + 162 = 802
});

test('an even split puts the Saturday total on Saturday', () => {
  assert.equal(evenSplit({ bidsSelf: 1200 }, { bidsSelf: 200 }, WEEK)['2026-12-19'], 200);
});

test('with no Saturday share the whole total spreads Mon-Fri', () => {
  const s = evenSplit({ bidsSelf: 1200 }, { bidsSelf: 0 }, WEEK);
  assert.equal(s['2026-12-19'], 0);
  assert.equal(s['2026-12-14'], 240);
});

const plan = { '2026-12-14': 250, '2026-12-15': 250, '2026-12-16': 200, '2026-12-17': 150, '2026-12-18': 150, '2026-12-19': 200 };
const goal = { bidsSelf: 1200 };
const sat = { bidsSelf: 200 };

test('pace is the planned share due by tonight', () => {
  assert.equal(Math.round(paceShare(plan, goal, sat, WEEK, '2026-12-16') * 100), 58);
});

test('pace is 0 when nothing is planned', () => {
  assert.equal(paceShare({}, goal, sat, WEEK, '2026-12-16'), 0);
});

test('week dates are the six working days', () => {
  const d = weekDates(WEEK);
  assert.equal(d.length, 6);
  assert.deepEqual([d[0], d[5]], ['2026-12-14', '2026-12-19']);
});
