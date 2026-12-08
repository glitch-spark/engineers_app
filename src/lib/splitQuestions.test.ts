import { describe, expect, it } from 'vitest';
import { numberQuestions, parseQuestions, splitQuestions } from './splitQuestions';

describe('splitQuestions', () => {
  it('is empty for blank input', () => {
    expect(splitQuestions('')).toEqual([]);
    expect(splitQuestions('  \n\n \t')).toEqual([]);
  });

  it('splits numbered "1." "2)" "Q3:" "Question 4:" prefixes', () => {
    expect(splitQuestions('1. Why us?\n2) Notice period?\nQ3: Are you authorized to work in the US?\nQuestion 4: Salary expectations')).toEqual([
      'Why us?', 'Notice period?', 'Are you authorized to work in the US?', 'Salary expectations',
    ]);
  });

  it('keeps multi-line numbered questions whole, even across a sentence end', () => {
    const paste = [
      '1. Tell us about your experience with Kubernetes.',
      '   Include versions and cluster sizes.',
      '2. What is your notice period?',
    ].join('\n');
    expect(splitQuestions(paste)).toEqual([
      'Tell us about your experience with Kubernetes. Include versions and cluster sizes.',
      'What is your notice period?',
    ]);
  });

  it('splits bullets "-", "•", "*"', () => {
    expect(splitQuestions('• Why this role?\n- Salary expectations?\n* Earliest start date?')).toEqual([
      'Why this role?', 'Salary expectations?', 'Earliest start date?',
    ]);
  });

  it('one per line without markers, merging wrapped lines, and drops "required" asterisks', () => {
    // Copied straight from a Greenhouse-style form.
    const paste = [
      'Why do you want to work at Acme? *',
      '',
      'Describe a project you led end to end,',
      'including the team size and your role. *',
      '',
      'LinkedIn Profile',
      'Website',
    ].join('\r\n');
    expect(splitQuestions(paste)).toEqual([
      'Why do you want to work at Acme?',
      'Describe a project you led end to end, including the team size and your role.',
      'LinkedIn Profile',
      'Website',
    ]);
  });

  it('merges a line that continues in lower case', () => {
    expect(splitQuestions('Tell us about a time you disagreed with\nyour manager and how it ended\nWhat did you learn?')).toEqual([
      'Tell us about a time you disagreed with your manager and how it ended', 'What did you learn?',
    ]);
  });

  it('does not take "1.5 years" or a bare number as a marker, and drops 1-2 character crumbs', () => {
    expect(splitQuestions('1.5 years of Go is enough?\n*\n2.')).toEqual(['1.5 years of Go is enough?']);
  });

  it('a mixed paste: plain lines, then bullets; a note in brackets after a blank line stays with its question', () => {
    const paste = 'Why do you want to work at Acme? *\n\nDescribe a project you led end to end,\nincluding the team size. *\n\n• Notice period?\n1. Tell us about yourself.\n\n(Max 200 words)\n\n2. Why now?';
    expect(splitQuestions(paste)).toEqual([
      'Why do you want to work at Acme?', 'Describe a project you led end to end, including the team size.', 'Notice period?',
      'Tell us about yourself. (Max 200 words)', 'Why now?',
    ]);
  });

  it('a question on the line after its number stays one question', () => {
    expect(splitQuestions('1.\nWhy us?\n2.\nWhy now?')).toEqual(['Why us?', 'Why now?']);
  });
});

describe('splitQuestions: form pastes', () => {
  it('drops answer choices (Yes / No, or a run of 2+ one-word lines) under a question ending in ? or *, and reports them', () => {
    const paste = [
      'Are you legally authorized to work in the United States? *',
      'Yes',
      'No',
      'Will you now or in the future require sponsorship?',
      'N/A',
      'Which shift do you prefer? *',
      'Mornings',
      'Evenings',
      'LinkedIn Profile',
    ].join('\n');
    expect(parseQuestions(paste)).toEqual({
      questions: ['Are you legally authorized to work in the United States?', 'Will you now or in the future require sponsorship?', 'Which shift do you prefer?', 'LinkedIn Profile'],
      ignored: ['Yes', 'No', 'N/A', 'Mornings', 'Evenings'],
    });
  });

  it('a single word after a question that is not Yes/No stays a question; a numbered one always does', () => {
    expect(parseQuestions('Why us?\nCity\nWhy now?')).toEqual({ questions: ['Why us?', 'City', 'Why now?'], ignored: [] });
    expect(parseQuestions('1. Why us?\nTrue\nFalse\n3. Gender')).toEqual({ questions: ['Why us?', 'Gender'], ignored: ['True', 'False'] });
  });

  it('options under a numbered question are dropped, not glued on', () => {
    expect(splitQuestions('1. Can you work on-site in Austin? *\nYes\nNo\n2. Notice period?')).toEqual([
      'Can you work on-site in Austin?', 'Notice period?',
    ]);
  });

  it('strips a) (1) and dash bullets', () => {
    expect(splitQuestions('a) Why us?\nb) Why now?\n(1) Salary?\n(2) Start date?\n– Visa status?\n— Remote ok?')).toEqual([
      'Why us?', 'Why now?', 'Salary?', 'Start date?', 'Visa status?', 'Remote ok?',
    ]);
  });

  it('a long line that does not end a sentence wraps into the next, even when that one starts with a capital', () => {
    const paste = 'Please describe the most complex distributed system you have designed and operated in\nProduction, including scale and on-call.\nWhy us?';
    expect(splitQuestions(paste)).toEqual([
      'Please describe the most complex distributed system you have designed and operated in Production, including scale and on-call.', 'Why us?',
    ]);
  });
});

describe('numberQuestions', () => {
  it('writes the list back as numbered lines that split the same way', () => {
    const qs = ['Why us?', 'Notice period?'];
    expect(numberQuestions(qs)).toBe('1. Why us?\n2. Notice period?');
    expect(splitQuestions(numberQuestions(qs))).toEqual(qs);
  });
});
