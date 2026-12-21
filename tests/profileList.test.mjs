// Profiles list helpers. Run: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  bidsBreakdown, fmtListRate, idleText, interviewsAppliedBy, interviewsBreakdown, keptAlerts, passDetail, rowArrow, setupText,
  sinceDay, windowsMatch,
} from '../src/lib/profileList.ts';

test('interviews line leaves out "not set" when there are none', () => {
  assert.equal(interviewsAppliedBy({ selfAppliedInterviews: 1, bidderAppliedInterviews: 0, unsetAppliedInterviews: 0 }),
    '1 self · 0 bidder');
});

test('interviews line is left out when there are no interviews', () => {
  assert.equal(interviewsAppliedBy({}), null);
  assert.equal(interviewsAppliedBy({ selfAppliedInterviews: 0, bidderAppliedInterviews: 0, unsetAppliedInterviews: 0 }), null);
});

test('interviews line shows "not set" when some are', () => {
  assert.equal(interviewsAppliedBy({ selfAppliedInterviews: 1200, bidderAppliedInterviews: 2, unsetAppliedInterviews: 3 }),
    '1,200 self · 2 bidder · 3 not set');
});

const stats = (o = {}) => ({ profiles: 1, days: 13, bids: 100, decided: 10, bidsPerWeek: 38, interviewsPerWeek: 1,
  tailoredResumesPerWeek: 5, interviewsPerBid: 0.0062, passRate: 0.4, tailorScore: { avg: 74, n: 120 },
  matchScore: { avg: null, n: 0 }, ...o });
const all = stats({ profiles: 50, bidsPerWeek: 45, interviewsPerBid: 0.0041, passRate: 0.35, tailorScore: { avg: 72.5, n: 900 } });

test('list rates: two decimals under 1%, else one', () => {
  assert.equal(fmtListRate(0.0062), '0.62%');
  assert.equal(fmtListRate(0.011), '1.1%');
  assert.equal(fmtListRate(0), '0.00%');
});

test('rounds passed line', () => {
  assert.equal(passDetail({ decided: 1, passed: 0, passRate: 0 }, 3), '0 of 1 passed');
  assert.equal(passDetail({ decided: 0, passed: 0, passRate: null }, 2), 'no results yet');
  assert.equal(passDetail({ decided: 0, passed: 0, passRate: null }, 0), null);
  assert.equal(passDetail(undefined, 2), null);
});

test('row arrows follow the Metrics tab thresholds and need a compare', () => {
  assert.deepEqual(rowArrow('rate', stats(), all, '2026-11-05'),
    { dir: 'up', value: '0.62%', title: "Since Nov 5: 0.62% · platform average 0.41%" });
  assert.equal(rowArrow('rate', stats({ bids: 29 }), all, '2026-11-05'), null);
  assert.equal(rowArrow('tailor', stats({ tailorScore: { avg: 77, n: 5 } }), all, '2026-11-05'), null); // 77 vs 73 (4 pts)
  assert.deepEqual(rowArrow('tailor', stats({ tailorScore: { avg: 66, n: 5 } }), all, '2026-11-05'),
    { dir: 'down', value: '66', title: "Since Nov 5: tailor score 66 · platform average 73" });
  assert.equal(rowArrow('rate', null, all, '2026-11-05'), null);
  assert.equal(rowArrow('rate', stats(), null, '2026-11-05'), null);
});

test('an arrow carries the value it judged, which can differ from the range total', () => {
  assert.equal(rowArrow('rate', stats(), all, '2026-11-05').value, '0.62%');
  assert.equal(rowArrow('tailor', stats({ tailorScore: { avg: 66, n: 5 } }), all, '2026-11-05').value, '66');
});

test('the compared days need their own label only when they start after the range', () => {
  assert.equal(sinceDay('2026-11-01', '2026-11-05'), '2026-11-05');   // This month, launch on Nov 5
  assert.equal(sinceDay('2026-11-09', '2026-11-09'), null);           // This week: same days
  assert.equal(sinceDay(null, '2026-11-05'), '2026-11-05');           // All time
  assert.equal(sinceDay('2026-11-01', null), null);                   // nothing compared
});

test('windows match only on the same compared window', () => {
  const w = { comparedFrom: '2026-11-05', comparedTo: '2026-11-13' };
  assert.equal(windowsMatch(w, { comparedFrom: '2026-11-05', end: '2026-11-13' }), true);
  assert.equal(windowsMatch(w, { comparedFrom: '2026-11-01', end: '2026-11-13' }), false);
  assert.equal(windowsMatch(w, { comparedFrom: '2026-11-05', end: '2026-11-30' }), false);
  assert.equal(windowsMatch({ comparedFrom: null, comparedTo: null }, { comparedFrom: null, end: '2026-10-20' }), false);
  assert.equal(windowsMatch({}, undefined), false);
});

test('setup text and warnings from setup units', () => {
  const u = (o) => ({ id: 'b', name: 'Backend', roles: ['backend'], hasTemplate: true, hasPrompt: true, ...o });
  assert.deepEqual(
    setupText({ resumes: [{}, {}], setupUnits: [u(), u({ id: 'q', name: 'QA', roles: ['qa'], hasTemplate: false })], setupDefaultId: 'b' }),
    { text: '2 fixed · 2 units', warnings: ['"QA" unit has no tailor draft'] });
  assert.deepEqual(
    setupText({ resumes: [{}], setupUnits: [u({ hasTemplate: false, hasPrompt: false, roles: [] })], setupDefaultId: 'b' }),
    { text: '1 fixed', warnings: [] });
  assert.deepEqual(setupText({ resumes: [] }), { text: '—', warnings: [] });
  assert.deepEqual(setupText({ setupUnits: [u()], setupDefaultId: 'b' }), { text: '1 unit', warnings: [] });
  assert.deepEqual(setupText({ resumePrompts: [{ id: 'b' }, { id: 'c' }] }), { text: '2 units', warnings: [] }); // older server
});

test('bids line: self and each bidder by name, zeros left out', () => {
  const by = [{ bidderId: 'x', name: 'Eugine', bids: 570 }, { bidderId: 'y', name: 'jeremybabu', bids: 123 }];
  assert.equal(bidsBreakdown({ selfBids: 0, bidderBids: 693, bidderBidsBy: by }), 'Eugine: 570, jeremybabu: 123');
  assert.equal(bidsBreakdown({ selfBids: 1200, bidderBids: 3, bidderBidsBy: [{ bidderId: 'z', name: 'Bo', bids: 3 }] }),
    'Self: 1,200, Bo: 3');
  assert.equal(bidsBreakdown({ selfBids: 363, bidderBids: 0, bidderBidsBy: [] }), 'Self: 363');
  assert.equal(bidsBreakdown({ selfBids: 0, bidderBids: 0, bidderBidsBy: [] }), null);
  assert.equal(bidsBreakdown({ selfBids: 5, bidderBids: 7 }), 'Self: 5, Bidders: 7'); // older server: no names
});

test('interviews line: self-taken and each caller by name, zeros left out', () => {
  const by = [{ name: 'Kim', interviews: 4 }, { name: 'Bo', interviews: 5 }];
  assert.equal(interviewsBreakdown({ selfInterviews: 5, callerInterviews: 9, callerInterviewsBy: by }), 'Self: 5, Kim: 4, Bo: 5');
  assert.equal(interviewsBreakdown({ selfInterviews: 0, callerInterviews: 3, callerInterviewsBy: [{ name: 'Kim', interviews: 3 }] }),
    'Kim: 3');
  assert.equal(interviewsBreakdown({ selfInterviews: 2, callerInterviews: 0, callerInterviewsBy: [] }), 'Self: 2');
  assert.equal(interviewsBreakdown({ selfInterviews: 0, callerInterviews: 0, callerInterviewsBy: [] }), null);
  assert.equal(interviewsBreakdown({ selfInterviews: 1, callerInterviews: 2 }), 'Self: 1, Callers: 2'); // older server
});

test('alerts stay while the next date range loads, for the same owner only', () => {
  const a1 = { asOf: '2026-11-14', noInterviews: [{ accountId: 'v' }], allTailorScore: null, noApplies: [] };
  const a2 = { ...a1, noInterviews: [] };
  let kept = keptAlerts(null, '', a1);
  assert.deepEqual(kept, { owner: '', alerts: a1 });
  kept = keptAlerts(kept, '', undefined);                 // new range loading: keep the last alerts
  assert.equal(kept.alerts, a1);
  assert.equal(keptAlerts(kept, '', a2).alerts, a2);       // loaded: the fresh ones
  assert.equal(keptAlerts(kept, '', null).alerts, null);   // loaded, none (admin viewing everyone / older server)
  assert.equal(keptAlerts(kept, 'other-user', undefined), null); // admin switched user: never the previous owner's
});

test('a flag says how long: days up to 20, then whole weeks, "over" past the lookback', () => {
  assert.equal(idleText({ idleDays: 15 }), '15 days');
  assert.equal(idleText({ idleDays: 20 }), '20 days');
  assert.equal(idleText({ idleDays: 21 }), '3 weeks');
  assert.equal(idleText({ idleDays: 44 }), '6 weeks');
  assert.equal(idleText({ idleDays: 181, capped: true }), 'over 25 weeks');
  assert.equal(idleText({}), null);   // older server
});
