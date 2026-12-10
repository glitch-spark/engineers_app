# Job detail panel: profile cards, copying, model settings (2026-12-10)

Applies to **Job pipeline → To apply** (`JobSidePanel`, one card per profile) and **Tailor resume → Generated resumes**
(`ScreeningPanel`, one resume per drawer). Both build on the same sections in `ApplicationQuestions.tsx`, so most of
the change is made once there.

## Intent

Applying is repetitive: per profile, write the cover letter (or copy the one already written), paste the application's
questions, copy the answers into the form. With several profiles the panel gets long, and the work is mostly copying.
The panel should make the three frequent actions obvious, make copying one click, and keep what is rarely touched
(models, the letter text) out of the way.

## Goals

- Profile cards are easy to tell apart, and the profile name stays visible while its card scrolls.
- "Write cover letter", "Copy cover letter" and "Answer questions" are the most visible controls on a card.
- A cover letter or an answer copies with one click on the text itself.
- A written letter is folded: people copy it, they rarely reread it.
- AI model settings are tucked away: the current model as text, a gear that opens the selects.

## Non-goals

- No backend change, no new endpoint. The table's row buttons ("Copy cover letter", "Copy answers") are untouched.
- The Generate page and Auto apply keep their own model pickers.
- Green stays reserved for status steps ("Ready to apply ✓", "Tailor"): it is not used for the three actions above.

## Approaches considered

| Question | Options | Chosen |
|---|---|---|
| Model settings | (a) keep "change" link but do not remember it open; (b) text + gear that folds the selects open inline; (c) popover | **(b)**. (a) leaves two controls per row, (c) needs floating-layer and focus code for a rarely used control. The old "stays open for the session" memory is dropped: settings start closed on every card. |
| Click to copy | (a) the whole block is a `<button>`; (b) the block handles the click and a visually hidden button gives keyboard / screen-reader access; (c) a transparent overlay button | **(b)**. (a) flattens the text into a button name; (c) makes dragging a selection impossible. |
| Pinned profile name | (a) scroll listener / IntersectionObserver; (b) CSS `position: sticky` on the card header | **(b)**. |

## As built

- **Card:** 2px border, soft shadow, header band holding the name and status (`sticky`, `-top-4` to cancel the
  panel body's `p-4`: a sticky box otherwise stops inside that padding and text scrolls above it). The card the panel
  was opened on keeps its sky-blue highlight. Cards are 20px apart.
- **Buttons:** the blue accent button (`btn-accent`, 40px high, icon + label). *Copy cover letter* replaces the small
  "Copy" once a letter exists; *Regenerate* sits beside it, quieter.
- **Folded letter:** "Show cover letter · N words". The fallback-model warning stays visible; "Written by" (Generated
  page) and previous versions live inside the fold.
- **Click to copy:** letter, each previous version and each answer. Answers copy the answer only, not its question.
  A drag-selection inside the block is left alone (so part of it can be copied by hand); the click that ends a drag is
  ignored while a selection touches the block. The block shows "Copied ✓" for 1.6 s; a failed copy never shows it.
  Keyboard and screen readers use the hidden "Copy answer N" button (one copy per press).
- **Questions:** the paste box and "Answer questions" come before the answers, so the button does not move down as
  answers pile up (the Generated drawer keeps the form in its fixed footer).
- **Model:** name as plain text and a gear ("Cover letter model settings" / "Answer model settings") at the right of the
  action row; it opens provider + model for that one action. Nothing is remembered between cards.
- Generated drawer: the profile name is readable text (it was a faint caption).

## Left to the builder / open

- The unfolded letter has no inner scrollbar: a scrollbar click would otherwise count as a click and copy.
- Verified in the browser sandbox, not by unit tests: that the header pins flush under the panel title, real clipboard
  contents, and drag-select + Ctrl+C. Unit tests cover the behaviour in jsdom.
