/** Notes are stored as plain lines and shown as bullets. Same rules as `note_lines` on the server (plan_common.py). */

/** Where Python's `str.splitlines` splits, and what `str.strip` strips (JS `\s` lacks \x1c-\x1f and \x85, and adds the BOM). */
const LINE_BREAK = /\r\n|[\n\r\v\f\x1c-\x1e\x85\u2028\u2029]/;
const SPACE = '(?:(?!\\ufeff)[\\s\\x1c-\\x1f\\x85])';
const LEAD = new RegExp(`^${SPACE}+`);
const TRAIL = new RegExp(`${SPACE}+$`);
const strip = (s: string) => s.replace(LEAD, '').replace(TRAIL, '');

/** The note's lines without bullets ("•", or "-" / "*" and a space, repeated ones too), blank lines or empty bullets. */
export function noteLines(t: string): string[] {
  return t.split(LINE_BREAK).map((raw) => {
    let line = strip(raw);
    while (/^(•|[-*] )/.test(line)) line = strip(line.slice(1));
    return line;
  }).filter((line) => line && line !== '-' && line !== '*');
}

/** The note as it is stored: one plain line per bullet. */
export const cleanNote = (t: string): string => noteLines(t).join('\n');

/** The note as it is typed: "• " before each line. */
export const toBullets = (t: string): string => noteLines(t).map((line) => `• ${line}`).join('\n');

/** The clean note's length as the server's limits count it (characters, so an emoji is one). */
export const noteLength = (t: string): number => [...cleanNote(t)].length;
