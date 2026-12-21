// The one thing to do next for a profile, from what the Profiles page already loads. The first rule that matches wins.
import type { ProfileAlert, ProfileAlerts, SetupUnit } from '../api/endpoints';
import { idleText, setupText, shortDay } from './profileList';
import { unitRoles, type ProfileDoc } from './profileSetup';

export type NextStepKind = 'idle' | 'few' | 'unit' | 'waiting' | 'tailor' | 'score' | 'resume' | 'new' | 'ok';

export type NextStep = {
  kind: NextStepKind;
  title: string;
  why: string;
  /** `to: null` = archive it right here. */
  action: { label: string; to: string | null } | null;
};

export type NextStepAccount = {
  _id: string; createdAt?: string; archived?: boolean;
  setupUnits?: SetupUnit[]; setupDefaultId?: string | null; resumes?: unknown[] | null; resumePrompts?: unknown[] | null;
};

const filled = (s?: string | null) => !!s?.trim();

/** The full profile (`GET /accounts/{id}`) as the rules read it: its units summed up as the list's `setupUnits`. */
export function stepAccount(doc: ProfileDoc & { _id: string }): NextStepAccount {
  const units = doc.resumePrompts ?? [];
  // An older profile's one unit is made up by the server on every read, dated "now": it has no edit date.
  const madeUp = units.length === 1 && units[0].id === 'default';
  return {
    _id: doc._id, createdAt: doc.createdAt, archived: !!doc.archived, resumes: doc.resumes, setupDefaultId: doc.defaultPromptId,
    setupUnits: units.map((u) => ({
      id: u.id, name: u.name, roles: unitRoles(u), hasTemplate: filled(u.templateHtml), hasPrompt: filled(u.body),
      editedAt: madeUp ? null : u.updatedAt ?? null,
    })),
  };
}

/** Below this many bids in the last 2 weeks, no interview says nothing about the resume. */
const MIN_BIDS = 30;
/** Days a change (or a new profile) gets before it is judged. */
const GRACE_DAYS = 14;
const SCORE_GAP = 5;

/** The order to work through them. */
export const STEP_ORDER: Record<NextStepKind, number> = {
  unit: 0, tailor: 1, score: 2, resume: 3, few: 4, idle: 5, waiting: 6, new: 7, ok: 8,
};

export const needsWork = (s: NextStep | null): boolean => !!s && STEP_ORDER[s.kind] <= STEP_ORDER.idle;

const daysSince = (iso: string, today: string) => (Date.parse(today) - Date.parse(iso.slice(0, 10))) / 86_400_000;

/** The first unit `setupText` warns about, and why. */
function brokenUnit(acc: NextStepAccount): { id: string; name: string; why: string } | null {
  if (!acc.setupUnits || !setupText(acc).warnings.length) return null;
  const defaultId = defaultUnitId(acc);
  for (const u of acc.setupUnits) {
    const name = u.name.trim() || 'Untitled';
    if ((u.roles.length > 0 || u.hasPrompt) && !u.hasTemplate) {
      return { id: u.id, name, why: 'It has no resume draft, so its jobs get no tailored resume.' };
    }
    if (u.id !== defaultId && u.roles.length === 0) {
      return { id: u.id, name, why: 'It has no roles, so Job Applies never suggests it.' };
    }
  }
  return null;
}

const defaultUnitId = (acc: NextStepAccount) =>
  acc.setupUnits?.some((u) => u.id === acc.setupDefaultId) ? acc.setupDefaultId : acc.setupUnits?.[0]?.id;

const scoreIsLow = (a: ProfileAlert, all: number | null) =>
  a.tailorScore.avg != null && all != null && Math.round(a.tailorScore.avg * 10) <= Math.round((all - SCORE_GAP) * 10);

/** Null = nothing to say: an archived profile, or the alerts aren't known (never "On track" by mistake). */
export function nextStep(acc: NextStepAccount, alerts: ProfileAlerts | null | undefined, today: string): NextStep | null {
  if (acc.archived || !alerts) return null;
  const resumes = (unitId?: string | null) =>
    `/accounts/${acc._id}?tab=resumes${unitId ? `&unit=${encodeURIComponent(unitId)}` : ''}`;

  const unused = alerts.noApplies.find((a) => a.accountId === acc._id);
  if (unused) {
    return {
      kind: 'idle', title: 'Archive it, or start bidding again',
      why: `Nobody has applied with it for ${idleText(unused) ?? '3 weeks'}.`, action: { label: 'Archive', to: null },
    };
  }

  const flagged = alerts.noInterviews.find((a) => a.accountId === acc._id);
  const since = flagged ? `No interview for ${idleText(flagged) ?? '2 weeks'}.` : '';
  if (flagged && flagged.bids < MIN_BIDS) {
    return {
      kind: 'few', title: 'Add more bids',
      why: `${since} ${flagged.bids ? `Only ${flagged.bids} ${flagged.bids === 1 ? 'bid' : 'bids'}` : 'No bids'} in the last 2 weeks.`,
      action: { label: 'Open Bidders', to: '/bidders' },
    };
  }

  const broken = brokenUnit(acc);
  if (broken) {
    return {
      kind: 'unit', title: `Fix the "${broken.name}" unit`, why: `${since} ${broken.why}`.trim(),
      action: { label: 'Fix unit', to: resumes(broken.id) },
    };
  }

  if (flagged) {
    const edited = (acc.setupUnits ?? []).flatMap((u) => (u.editedAt ? [u.editedAt] : [])).toSorted().at(-1);
    if (edited && daysSince(edited, today) < GRACE_DAYS) {
      return { kind: 'waiting', title: 'Waiting for results', why: `Resume setup changed ${shortDay(edited)}. Give it 2 weeks.`, action: null };
    }
    if (flagged.tailored === 0) {
      return {
        kind: 'tailor', title: 'Set up tailoring', why: `${since} No resume was tailored in the last 2 weeks.`,
        action: { label: 'Set up tailoring', to: resumes() },
      };
    }
    if (scoreIsLow(flagged, alerts.allTailorScore)) {
      return {
        kind: 'score', title: 'Improve the tailoring prompt',
        why: `${since} Resume score ${Math.round(flagged.tailorScore.avg!)}, average is ${Math.round(alerts.allTailorScore!)}.`,
        action: { label: 'Edit prompt', to: resumes(defaultUnitId(acc)) },
      };
    }
    return {
      kind: 'resume', title: 'Refresh the resume and check its roles',
      why: `${since} ${flagged.bids.toLocaleString('en-US')} bids in the last 2 weeks led to none.`,
      action: { label: 'Open resumes', to: resumes() },
    };
  }

  if (acc.createdAt && daysSince(acc.createdAt, today) < GRACE_DAYS) {
    return { kind: 'new', title: 'Too new to judge', why: 'Profiles are checked once they are 2 weeks old.', action: null };
  }
  return { kind: 'ok', title: 'On track', why: 'Getting interviews. Nothing to fix right now.', action: null };
}
