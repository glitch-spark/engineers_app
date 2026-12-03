import { describe, expect, it } from 'vitest';
import { blankInterviewer, interviewersFromForm, isHttpUrl, MAX_INTERVIEWERS } from './roundDetails';

describe('isHttpUrl', () => {
  it('accepts http and https', () => {
    expect(isHttpUrl('https://zoom.us/j/1')).toBe(true);
    expect(isHttpUrl(' http://example.com ')).toBe(true);
  });
  it('rejects other schemes and junk', () => {
    expect(isHttpUrl('javascript:alert(1)')).toBe(false);
    expect(isHttpUrl('JavaScript:x')).toBe(false);
    expect(isHttpUrl('data:text/html,hi')).toBe(false);
    expect(isHttpUrl('ftp://example.com')).toBe(false);
    expect(isHttpUrl('example.com')).toBe(false);
    expect(isHttpUrl('')).toBe(false);
    expect(isHttpUrl(null)).toBe(false);
    expect(isHttpUrl(undefined)).toBe(false);
  });
});

describe('interviewersFromForm', () => {
  const row = (over = {}) => ({ ...blankInterviewer(), ...over });
  it('trims fields and drops rows with a blank name', () => {
    const out = interviewersFromForm([
      row({ id: 'a', name: '  Ann  ', roleTitle: ' CTO ', linkedinUrl: ' https://l.in/a ', notes: ' n ', background: ' b ' }),
      row({ id: 'b', name: '   ', notes: 'orphan' }),
    ]);
    expect(out).toEqual([
      { id: 'a', name: 'Ann', roleTitle: 'CTO', linkedinUrl: 'https://l.in/a', notes: 'n', background: 'b' },
    ]);
  });
  it('keeps order and ids; empty list stays empty (replaces the round list)', () => {
    expect(interviewersFromForm([])).toEqual([]);
    const out = interviewersFromForm([row({ id: 'x', name: 'A' }), row({ id: 'y', name: 'B' })]);
    expect(out.map((r) => r.id)).toEqual(['x', 'y']);
  });
  it('blankInterviewer gets a fresh id each time', () => {
    expect(blankInterviewer().id).not.toBe(blankInterviewer().id);
    expect(MAX_INTERVIEWERS).toBe(20);
  });
});
