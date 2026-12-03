import type { Experience, Project, Story } from '../api/endpoints';

/** Caps match the backend (app/profile_records.py). */
export const MAX_COMPANIES = 30;
export const MAX_PROJECTS_PER_COMPANY = 40;
export const MAX_STORIES = 40;

/** Suggested story tags; any other tag can be typed in. Same list as the backend. */
export const STORY_COMPETENCIES = [
  'Leadership',
  'Conflict',
  'Failure / mistake',
  'Ambiguity',
  'Tight deadline',
  'Influence',
  'Mentoring',
  'Ownership',
  'Customer focus',
  'Prioritization',
  'Learning fast',
  'Proudest achievement',
  'Feedback',
  'Process improvement',
];

export const newId = (): string => crypto.randomUUID().replace(/-/g, '');

export const emptyProject = (): Project => ({
  id: newId(), name: '', features: '', techStack: [], challenges: '', myRole: '', impact: '', scale: '',
});

export const emptyExperience = (): Experience => ({
  id: newId(), companyName: '', roleTitle: '', period: '', summary: '', projects: [],
});

export const emptyStory = (): Story => ({
  id: newId(), title: '', competencies: [], situation: '', action: '', result: '', lesson: '',
});

/** Comma / semicolon / newline separated text as trimmed, de-duplicated (case-insensitive) items. */
export function splitTags(s: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of s.split(/[,\n;]+/)) {
    const item = raw.trim();
    if (item && !seen.has(item.toLowerCase())) {
      seen.add(item.toLowerCase());
      out.push(item);
    }
  }
  return out;
}

/** A copy with the item at `from` moved to `to`; out-of-range indexes leave the order unchanged. */
export function moveItem<T>(list: readonly T[], from: number, to: number): T[] {
  const next = [...list];
  if (from < 0 || from >= next.length || to < 0 || to >= next.length || from === to) return next;
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export function experienceLimitError(list: readonly Experience[]): string | null {
  if (list.length > MAX_COMPANIES) return `At most ${MAX_COMPANIES} companies.`;
  const over = list.find((e) => e.projects.length > MAX_PROJECTS_PER_COMPANY);
  if (over) return `At most ${MAX_PROJECTS_PER_COMPANY} projects per company${over.companyName ? ` (${over.companyName})` : ''}.`;
  return null;
}

export function storyLimitError(list: readonly Story[]): string | null {
  return list.length > MAX_STORIES ? `At most ${MAX_STORIES} stories.` : null;
}

const filled = (v: unknown): boolean =>
  Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim() !== '' : false;
const hasContent = (o: object, skip: string[]): boolean =>
  Object.entries(o).some(([k, v]) => !skip.includes(k) && filled(v));

/**
 * The server drops a company without a name (and its projects), a project without a name and a story without a title,
 * so saving one with other content filled in would lose it silently. Completely empty rows are fine (dropped).
 */
export function experienceMissingKeyError(list: readonly Experience[]): string | null {
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    const projectHasContent = e.projects.some((p) => hasContent(p, ['id']));
    if (!e.companyName.trim() && (hasContent(e, ['id', 'projects']) || projectHasContent)) return `Company ${i + 1} needs a name.`;
    for (let k = 0; k < e.projects.length; k++) {
      const p = e.projects[k];
      if (!p.name.trim() && hasContent(p, ['id'])) return `Project ${k + 1} of ${e.companyName.trim()} needs a name.`;
    }
  }
  return null;
}

export function storyMissingKeyError(list: readonly Story[]): string | null {
  for (let i = 0; i < list.length; i++) {
    if (!list[i].title.trim() && hasContent(list[i], ['id'])) return `Story ${i + 1} needs a title.`;
  }
  return null;
}

/** Whether two lists differ (rows are plain JSON). */
export const recordsDirty = (a: unknown, b: unknown): boolean => JSON.stringify(a) !== JSON.stringify(b);
