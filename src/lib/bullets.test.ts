import { describe, expect, it } from 'vitest';
import { cleanNote, noteLength, noteLines, toBullets } from './bullets';

describe('bullets (the same rules as note_lines on the server)', () => {
  it('drops bullets and blank lines, and keeps a leading minus', () => {
    expect(cleanNote(' • one\n\n- two\n-5 three')).toBe('one\ntwo\n-5 three');
    expect(noteLines('-5 four\n*bold*\n2 - 1')).toEqual(['-5 four', '*bold*', '2 - 1']);
  });

  it('drops repeated bullets', () => {
    expect(noteLines('- - x\n• - * y\n••z\n•w')).toEqual(['x', 'y', 'z', 'w']);
  });

  it('drops lines that are only a bullet', () => {
    expect(noteLines('-\n*\n•\n• \n - \n* -\n   ')).toEqual([]);
    expect(cleanNote('')).toBe('');
  });

  it('only a space makes "-" a bullet, and lines split where Python splits them', () => {
    expect(noteLines('-\tx\n-\u00a0y')).toEqual(['-\tx', '-\u00a0y']);
    expect(noteLines('a\r\nb\rc\u2028d\u0085e\u000bf')).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(noteLines('\ufeffa\u001f')).toEqual(['\ufeffa']);
  });

  it.each([' • one\n\n- two\n-5 three', '- - x', '• -\n* •  y', '-\tx', '• • •', ''])('cleaning %j twice changes nothing', (t) => {
    const once = cleanNote(t);
    expect(cleanNote(once)).toBe(once);
    expect(cleanNote(toBullets(t))).toBe(once);
  });

  it('shows one bullet per line', () => {
    expect(toBullets('a\nb')).toBe('• a\n• b');
    expect(toBullets('- a\n\n')).toBe('• a');
    expect(toBullets('')).toBe('');
  });

  it('counts the clean text, by character as the server does', () => {
    expect(noteLength('• ab\n• \n• c')).toBe(4);
    expect(noteLength('• 👍')).toBe(1);
  });
});
