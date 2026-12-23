// Week goal arithmetic, week of Mon 2026-12-14. Run: npm run test:node
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { goalTotals, weekDates, weekGoals } from '../src/lib/weekSplit.ts';

const WEEK = '2026-12-14';

test('a null Saturday share reads as the even Mon-Sat split, not 0', () => {
  const t = goalTotals({ bidsSelf: 1003 }, null); // 1003/6 = 167.17: ceil 168, round 167
  assert.deepEqual([t.saturday, t.weekday, t.evenSat], [168, 835, true]);
  assert.deepEqual(goalTotals({ bidsSelf: 0 }, null), { saturday: 0, weekday: 0, week: 0, evenSat: true });
});

test('a Saturday share over the goal is clamped to the goal', () => {
  const t = goalTotals({ bidsSelf: 100 }, { bidsSelf: 200 });
  assert.deepEqual([t.saturday, t.weekday], [100, 0]);
});

test('the four goals of a week; interviews count the person and the caller', () => {
  const goal = { bidsSelf: 1200, bidsBidder: 300, interviewsSelf: 4, interviewsCaller: 2 };
  assert.deepEqual(weekGoals({ goal, satGoal: { bidsSelf: 200 } }), { weekday: 1000, sat: 200, bidder: 300, interviews: 6 });
});

test('week dates are the six working days', () => {
  const d = weekDates(WEEK);
  assert.equal(d.length, 6);
  assert.deepEqual([d[0], d[5]], ['2026-12-14', '2026-12-19']);
});
