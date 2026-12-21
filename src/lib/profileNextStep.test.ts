import { describe, expect, it } from 'vitest';
import type { ProfileAlert, ProfileAlerts, SetupUnit } from '../api/endpoints';
import { STEP_ORDER, needsWork, nextStep, stepAccount, type NextStepAccount } from './profileNextStep';

const TODAY = '2026-12-21';
const unit = (id: string, o: Partial<SetupUnit> = {}): SetupUnit =>
  ({ id, name: id === 'u1' ? 'Backend' : 'Platform', roles: ['backend'], hasTemplate: true, hasPrompt: true, editedAt: null, ...o }) as SetupUnit;
const acc = (o: Partial<NextStepAccount> = {}): NextStepAccount =>
  ({ _id: 'a1', createdAt: '2026-06-01T10:00:00', setupUnits: [unit('u1')], setupDefaultId: 'u1', ...o });
const alerts = (o: Partial<ProfileAlerts> = {}): ProfileAlerts =>
  ({ asOf: TODAY, noInterviews: [], noApplies: [], allTailorScore: 75, ...o });
const red = (o: Partial<ProfileAlert> = {}, all: number | null = 75) => alerts({
  allTailorScore: all,
  noInterviews: [{ accountId: 'a1', name: 'P', bids: 120, tailored: 40, tailorScore: { avg: 74, n: 40 }, idleDays: 15, ...o }],
});
const grey = alerts({ noApplies: [{ accountId: 'a1', name: 'P', idleDays: 36 }] });
const noDraft = [unit('u1'), unit('u2', { hasTemplate: false })];
const kind = (a: NextStepAccount, al: ProfileAlerts | null | undefined) => nextStep(a, al, TODAY)?.kind;

describe('nextStep: the first rule that matches', () => {
  it('nobody applied: archive it here, even with a broken unit', () => {
    const s = nextStep(acc({ setupUnits: noDraft }), grey, TODAY);
    expect(s).toEqual({
      kind: 'idle', title: 'Archive it, or start bidding again', why: 'Nobody has applied with it for 5 weeks.',
      action: { label: 'Archive', to: null },
    });
  });
  it('under 30 bids: more bids first', () => {
    expect(nextStep(acc(), red({ bids: 29 }), TODAY)).toMatchObject({
      kind: 'few', title: 'Add more bids', action: { label: 'Open Bidders', to: '/bidders' },
    });
    expect(kind(acc(), red({ bids: 30 }))).not.toBe('few');
  });
  it('a unit that is not finished, also on a healthy profile', () => {
    expect(nextStep(acc({ setupUnits: noDraft }), alerts(), TODAY)).toEqual({
      kind: 'unit', title: 'Fix the "Platform" unit',
      why: 'It has no resume draft, so its jobs get no tailored resume.',
      action: { label: 'Fix unit', to: '/accounts/a1?tab=resumes&unit=u2' },
    });
    const noRoles = nextStep(acc({ setupUnits: [unit('u1'), unit('u2', { roles: [] })] }), red(), TODAY);
    expect(noRoles?.why).toBe('No interview for 15 days. It has no roles, so Job Applies never suggests it.');
  });
  it('edited in the last 14 days: wait for results', () => {
    const edited = (editedAt: string | null) => acc({ setupUnits: [unit('u1', { editedAt })] });
    expect(kind(edited('2026-12-08T09:00:00'), red())).toBe('waiting'); // 13 days
    expect(kind(edited('2026-12-07T09:00:00'), red())).toBe('resume'); // 14 days
    expect(kind(edited(null), red())).toBe('resume');
    expect(kind(edited('2026-12-20T09:00:00'), red({ tailored: 0 }))).toBe('waiting');
    expect(nextStep(edited('2026-12-20T09:00:00'), red(), TODAY)).toMatchObject({ title: 'Waiting for results', action: null });
  });
  it('edited yesterday but still without its draft: fix it', () => {
    expect(kind(acc({ setupUnits: [unit('u1', { hasTemplate: false, editedAt: '2026-12-20T09:00:00' })] }), red())).toBe('unit');
  });
  it('no tailored resumes: set up tailoring', () => {
    expect(nextStep(acc(), red({ tailored: 0, idleDays: 28 }), TODAY)).toEqual({
      kind: 'tailor', title: 'Set up tailoring', why: 'No interview for 4 weeks. No resume was tailored in the last 2 weeks.',
      action: { label: 'Set up tailoring', to: '/accounts/a1?tab=resumes' },
    });
  });
  it('a resume score 5 or more under the average: the prompt', () => {
    expect(nextStep(acc(), red({ tailorScore: { avg: 62, n: 9 } }), TODAY)).toEqual({
      kind: 'score', title: 'Improve the tailoring prompt', why: 'No interview for 15 days. Resume score 62, average is 75.',
      action: { label: 'Edit prompt', to: '/accounts/a1?tab=resumes&unit=u1' },
    });
    expect(kind(acc(), red({ tailorScore: { avg: 70, n: 9 } }))).toBe('score');
    expect(kind(acc(), red({ tailorScore: { avg: 71, n: 9 } }))).toBe('resume');
    expect(kind(acc(), red({ tailorScore: { avg: 50, n: 9 } }, null))).toBe('resume');
  });
  it('nothing else explains it: the resume and its roles', () => {
    expect(nextStep(acc(), red(), TODAY)).toMatchObject({
      title: 'Refresh the resume and check its roles', action: { label: 'Open resumes', to: '/accounts/a1?tab=resumes' },
    });
  });
  it('younger than 14 days: too new; else on track', () => {
    expect(nextStep(acc({ createdAt: '2026-12-08T10:00:00' }), alerts(), TODAY)).toMatchObject({ kind: 'new', title: 'Too new to judge', action: null });
    expect(kind(acc({ createdAt: '2026-12-07T10:00:00' }), alerts())).toBe('ok');
    expect(nextStep(acc(), alerts(), TODAY)).toMatchObject({ kind: 'ok', title: 'On track', action: null });
    expect(kind(acc({ createdAt: undefined }), alerts())).toBe('ok');
  });
  it('says nothing for an archived profile or when the alerts are unknown', () => {
    expect(nextStep(acc({ archived: true }), alerts(), TODAY)).toBeNull();
    expect(nextStep(acc(), null, TODAY)).toBeNull();
    expect(nextStep(acc(), undefined, TODAY)).toBeNull();
  });
  it('an older server without idle days still gets a sentence', () => {
    expect(nextStep(acc(), alerts({ noApplies: [{ accountId: 'a1', name: 'P' }] }), TODAY)?.why).toBe('Nobody has applied with it for 3 weeks.');
    expect(nextStep(acc(), red({ idleDays: undefined, tailored: 0 }), TODAY)?.why).toMatch(/^No interview for 2 weeks\./);
  });
});

it('needs work: only the steps with something to do, in the order to do them', () => {
  const kinds = Object.keys(STEP_ORDER) as (keyof typeof STEP_ORDER)[];
  expect(kinds.toSorted((a, b) => STEP_ORDER[a] - STEP_ORDER[b]))
    .toEqual(['unit', 'tailor', 'score', 'resume', 'few', 'idle', 'waiting', 'new', 'ok']);
  expect(kinds.filter((k) => needsWork({ kind: k, title: '', why: '', action: null })).toSorted())
    .toEqual(['few', 'idle', 'resume', 'score', 'tailor', 'unit']);
  expect(needsWork(null)).toBe(false);
});

describe('stepAccount: the full profile as the rules read it', () => {
  const unit = (over = {}) => ({ id: 'u1', name: 'Backend', roles: ['backend' as const], body: 'x', templateHtml: '<p/>', updatedAt: '2026-12-20T10:00:00', editedAt: '2026-12-20T10:00:00', ...over });
  it('gives the same setup the list gets', () => {
    expect(stepAccount({ _id: 'a1', resumePrompts: [unit(), unit({ id: 'u2', templateHtml: ' ', body: '' })], defaultPromptId: 'u1' })).toMatchObject({
      setupDefaultId: 'u1',
      setupUnits: [
        { id: 'u1', name: 'Backend', roles: ['backend'], hasTemplate: true, hasPrompt: true, editedAt: '2026-12-20T10:00:00' },
        { id: 'u2', hasTemplate: false, hasPrompt: false },
      ],
    });
  });
  it('takes the edit date from the server: none for a unit made up for an older profile or from an older server', () => {
    const edited = (over: object) => stepAccount({ _id: 'a1', resumePrompts: [unit({ id: 'default', ...over })] }).setupUnits?.[0].editedAt;
    expect(edited({})).toBe('2026-12-20T10:00:00');
    expect(edited({ editedAt: null })).toBeNull();
    expect(edited({ editedAt: undefined })).toBeNull();
  });
});
