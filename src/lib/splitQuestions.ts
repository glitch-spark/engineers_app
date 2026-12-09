// "1." "2)" "3:" "Q4:" "Question 5:" "a)" "(1)" "(b)" or a "-" "–" "—" "•" "*" bullet at the start of a line.
const MARK = /^(?:(?:q(?:uestion)?\s*)?\d+\s*[.):](?=\s|$)|\(\s*(?:\d+|[a-z])\s*\)(?=\s|$)|[a-z]\)(?=\s)|[-–—•*](?=\s))\s*/i;
// A form's answer choice copied under its question: one short word. Yes / No / N/A / True / False always are; any
// other word only in a run of two or more such lines ("Mornings", "Evenings").
const OPTION = /^[\w'/-]{1,15}$/;
const YES_NO = /^(?:yes|no|n\/a|true|false)$/i;
const LONG = 60; // a line this long that doesn't end a sentence was wrapped
/**
 * Application questions pasted all at once, one string each. A numbered or bulleted line starts a question; the lines
 * right under it continue it (multi-line numbered questions), and after a blank line only a line that reads as a
 * continuation does (starts in lower case or "(", or the previous ends with , ; ( or -). Any other line is a question
 * of its own, except that a line wrapped mid-sentence (or a long line that doesn't end a sentence) joins the one above.
 * One-word answer choices under a question ending in ? or * are left out and returned as `ignored`; a form's trailing
 * "required" * is dropped; crumbs under 3 characters are not questions.
 */
export function parseQuestions(text: string): { questions: string[]; ignored: string[] } {
  const out: string[] = [];
  const ignored: string[] = [];
  const lines = text.replace(/\r/g, '').split('\n').map((x) => x.trim());
  const word = (l?: string) => !!l && !MARK.test(l) && OPTION.test(l);
  let choices = false; // the line above was an answer choice
  let fromMarker = false; // the last question started with a number or bullet
  let gap = true; // a blank line (or the start) since the last line
  let lastLine = ''; // the previous line as pasted
  for (const [i, l] of lines.entries()) {
    if (!l) {
      gap = true;
      continue;
    }
    const prev = out[out.length - 1] ?? '';
    const ends = /[?.!:*]$/.test(prev);
    const wrapped = /[,;(\-–]$/.test(prev) || /^[a-z(]/.test(l) || (lastLine.length >= LONG && !ends);
    if (word(l) && /[?*]$/.test(prev) && (YES_NO.test(l) || choices || word(lines.slice(i + 1).find(Boolean)))) {
      ignored.push(l);
      choices = true;
      continue;
    }
    choices = false;
    if (MARK.test(l)) {
      out.push(l.replace(MARK, ''));
      fromMarker = true;
    } else if (out.length && (fromMarker ? !gap || wrapped : !gap && wrapped && !ends)) {
      out[out.length - 1] = `${prev} ${l}`.trim();
    } else {
      out.push(l);
      fromMarker = false;
    }
    gap = false;
    lastLine = l;
  }
  return { questions: out.map((q) => q.replace(/\s*\*+$/, '').trim()).filter((q) => q.length > 2), ignored };
}

export const splitQuestions = (text: string) => parseQuestions(text).questions;

/** The list written back into the box, numbered, so it splits into the same questions. */
export const numberQuestions = (qs: string[]) => qs.map((q, i) => `${i + 1}. ${q}`).join('\n');
