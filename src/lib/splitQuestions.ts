// "1." "2)" "3:" "Q4:" "Question 5:" or a "-" "•" "*" bullet at the start of a line.
const MARK = /^(?:(?:q(?:uestion)?\s*)?\d+\s*[.):](?=\s|$)|[-•*](?=\s))\s*/i;

/**
 * Application questions pasted all at once, one string each. A numbered or bulleted line starts a question; the lines
 * right under it continue it (multi-line numbered questions), and after a blank line only a line that reads as a
 * continuation does (starts in lower case or "(", or the previous ends with , ; ( or -). Any other line is a question
 * of its own, except that a line wrapped mid-sentence joins the one above. A form's trailing "required" * is dropped;
 * crumbs under 3 characters are not questions.
 */
export function splitQuestions(text: string): string[] {
  const out: string[] = [];
  let fromMarker = false; // the last question started with a number or bullet
  let gap = true; // a blank line (or the start) since the last line
  for (const l of text.replace(/\r/g, '').split('\n').map((x) => x.trim())) {
    if (!l) {
      gap = true;
      continue;
    }
    const prev = out[out.length - 1] ?? '';
    const wrapped = /[,;(\-–]$/.test(prev) || /^[a-z(]/.test(l);
    if (MARK.test(l)) {
      out.push(l.replace(MARK, ''));
      fromMarker = true;
    } else if (out.length && (fromMarker ? !gap || wrapped : !gap && wrapped && !/[?.!:]$/.test(prev))) {
      out[out.length - 1] = `${prev} ${l}`.trim();
    } else {
      out.push(l);
      fromMarker = false;
    }
    gap = false;
  }
  return out.map((q) => q.replace(/\s*\*+$/, '').trim()).filter((q) => q.length > 2);
}

/** The list written back into the box, numbered, so it splits into the same questions. */
export const numberQuestions = (qs: string[]) => qs.map((q, i) => `${i + 1}. ${q}`).join('\n');
