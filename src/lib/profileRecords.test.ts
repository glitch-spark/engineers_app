import { describe, expect, it } from 'vitest';
import {
  STORY_COMPETENCIES, emptyExperience, emptyProject, emptyStory, experienceLimitError, moveItem, splitTags, storyLimitError,
} from './profileRecords';

describe('splitTags', () => {
  it('trims and de-duplicates', () => {
    expect(splitTags('React, Node ,React')).toEqual(['React', 'Node']);
  });
  it('splits on newlines and semicolons, drops blanks, de-duplicates case-insensitively', () => {
    expect(splitTags('a;b\n\n, ,A')).toEqual(['a', 'b']);
    expect(splitTags('')).toEqual([]);
  });
});

describe('moveItem', () => {
  it('moves an item', () => {
    expect(moveItem([1, 2, 3], 0, 2)).toEqual([2, 3, 1]);
    expect(moveItem([1, 2, 3], 2, 1)).toEqual([1, 3, 2]);
  });
  it('returns the same order when out of bounds and does not mutate', () => {
    const list = [1, 2, 3];
    expect(moveItem(list, 0, -1)).toEqual([1, 2, 3]);
    expect(moveItem(list, 2, 3)).toEqual([1, 2, 3]);
    expect(moveItem(list, 5, 0)).toEqual([1, 2, 3]);
    expect(list).toEqual([1, 2, 3]);
  });
});

describe('empty rows', () => {
  it('get fresh ids', () => {
    expect(emptyExperience().id).toMatch(/^[0-9a-f]{32}$/);
    expect(emptyExperience().id).not.toBe(emptyExperience().id);
    expect(emptyExperience().projects).toEqual([]);
    expect(emptyProject().techStack).toEqual([]);
    expect(emptyStory().competencies).toEqual([]);
  });
  it('competency list matches the backend', () => {
    expect(STORY_COMPETENCIES).toHaveLength(14);
    expect(STORY_COMPETENCIES[0]).toBe('Leadership');
  });
});

describe('limits', () => {
  const co = (n: number) => Array.from({ length: n }, () => emptyExperience());
  it('experience: 30 companies', () => {
    expect(experienceLimitError(co(30))).toBeNull();
    expect(experienceLimitError(co(31))).toMatch(/30 companies/);
  });
  it('experience: 40 projects per company', () => {
    const e = emptyExperience();
    e.projects = Array.from({ length: 40 }, () => emptyProject());
    expect(experienceLimitError([e])).toBeNull();
    e.projects.push(emptyProject());
    expect(experienceLimitError([e])).toMatch(/40 projects/);
  });
  it('stories: 40', () => {
    expect(storyLimitError(Array.from({ length: 40 }, () => emptyStory()))).toBeNull();
    expect(storyLimitError(Array.from({ length: 41 }, () => emptyStory()))).toMatch(/40 stories/);
  });
});
