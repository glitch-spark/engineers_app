// "1." "2)" "3:" "Q4:" "Question 5:" "a)" "(1)" "(b)" or a "-" "–" "—" "•" "*" bullet at the start of a line.
const MARK = /^(?:(?:q(?:uestion)?\s*)?\d+\s*[.):](?=\s|$)|\(\s*(?:\d+|[a-z])\s*\)(?=\s|$)|[a-z]\)(?=\s)|[-–—•*](?=\s))\s*/i;
// A form's answer choice ("Yes", "No", "Mornings") copied under its question: one short word.
const OPTION = /^[\w'/-]{1,15}$/;
const LONG = 60; // a line this long that doesn't end a sentence was wrapped
/**
 * Application questions pasted all at once, one string each. A numbered or bulleted line starts a question; the lines
 * right under it continue it (multi-line numbered questions), and after a blank line only a line that reads as a
 * continuation does (starts in lower case or "(", or the previous ends with , ; ( or -). Any other line is a question
 * of its own, except that a line wrapped mid-sentence (or a long line that doesn't end a sentence) joins the one above.
 * One-word answer choices under a question ending in ? or * ("Yes", "No") are dropped, as is a form's trailing
 * "required" *; crumbs under 3 characters are not questions.
 */
export function splitQuestions(text: string): string[] {
  const out: string[] = [];
  let fromMarker = false; // the last question started with a number or bullet
  let gap = true; // a blank line (or the start) since the last line
  let lastLine = ''; // the previous line as pasted
  for (const l of text.replace(/\r/g, '').split('\n').map((x) => x.trim())) {
    if (!l) {
      gap = true;
      continue;
    }
    const prev = out[out.length - 1] ?? '';
    const ends = /[?.!:*]$/.test(prev);
    const wrapped = /[,;(\-–]$/.test(prev) || /^[a-z(]/.test(l) || (lastLine.length >= LONG && !ends);
    if (!MARK.test(l) && OPTION.test(l) && /[?*]$/.test(prev)) {
      continue; // an answer choice, not a question
    } else if (MARK.test(l)) {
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
  return out.map((q) => q.replace(/\s*\*+$/, '').trim()).filter((q) => q.length > 2);
}

/** The list written back into the box, numbered, so it splits into the same questions. */
export const numberQuestions = (qs: string[]) => qs.map((q, i) => `${i + 1}. ${q}`).join('\n');
