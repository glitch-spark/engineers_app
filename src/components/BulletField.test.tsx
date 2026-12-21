// @vitest-environment jsdom
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import BulletField, { BulletList } from './BulletField';

const onChange = vi.fn();
type Extra = Partial<React.ComponentProps<typeof BulletField>>;

/** A parent that keeps the clean value, and can set it from outside or just render again. */
function Host({ start = '', ...rest }: Extra & { start?: string }) {
  const [value, setValue] = useState(start);
  const [, again] = useState(0);
  return (
    <>
      <BulletField id="notes" label="What did you do today?" maxLength={2000} {...rest} value={value}
        onChange={(v) => { onChange(v); setValue(v); }} />
      <button onClick={() => again((n) => n + 1)}>again</button>
      <button onClick={() => setValue('from outside')}>replace</button>
      <button onClick={() => setValue('')}>clear</button>
    </>
  );
}
const box = () => screen.getByLabelText(/What did you do today/) as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const enter = (at = box().value.length, to = at, init = {}) => {
  box().setSelectionRange(at, to);
  return fireEvent.keyDown(box(), { key: 'Enter', ...init });
};
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  for (const size of ['scrollHeight', 'clientHeight']) Reflect.deleteProperty(HTMLTextAreaElement.prototype, size); // the scroll test's
});

describe('BulletField typing', () => {
  it('starts a bullet on focus, and an untouched field stays empty without a change', () => {
    render(<Host />);
    fireEvent.focus(box());
    expect(box().value).toBe('• ');
    fireEvent.blur(box());
    expect(box().value).toBe('');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows a saved note as bullets and leaves it alone on focus and blur', () => {
    render(<Host start={'one\ntwo'} />);
    fireEvent.focus(box());
    fireEvent.blur(box());
    expect(box().value).toBe('• one\n• two');
    expect(onChange).not.toHaveBeenCalled();
  });

  it('sends text without bullets', () => {
    render(<Host />);
    fireEvent.focus(box());
    type('• one\n• two');
    expect(onChange).toHaveBeenLastCalledWith('one\ntwo');
    expect(box().value).toBe('• one\n• two');
  });

  it('Enter adds a bullet, and the new empty bullet is not a change', () => {
    render(<Host start="one" />);
    expect(enter()).toBe(false);
    expect(box().value).toBe('• one\n• ');
    expect(box().selectionStart).toBe(box().value.length);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('Enter in the middle of a line splits it, with the cursor right after the new bullet', () => {
    render(<Host start={'onetwo\nthree'} />);
    enter('• one'.length);
    expect(box().value).toBe('• one\n• two\n• three');
    expect([box().selectionStart, box().selectionEnd]).toEqual(['• one\n• '.length, '• one\n• '.length]);
    expect(onChange).toHaveBeenLastCalledWith('one\ntwo\nthree');
  });

  it('Enter replaces the selected text', () => {
    render(<Host start="one two three" />);
    enter('• one'.length, '• one two '.length);
    expect(box().value).toBe('• one\n• three');
    enter(0, box().value.length);
    expect(box().value).toBe('• ');
    expect(onChange).toHaveBeenLastCalledWith('');
  });

  it('Enter on an empty bullet adds nothing', () => {
    render(<Host start="one" />);
    enter();
    for (const at of [6, 7, 8]) expect(enter(at)).toBe(false);
    expect(box().value).toBe('• one\n• ');
  });

  it.each([6, 7, 8])('Enter before the text of a filled line (at %i) adds a bullet above it', (at) => {
    render(<Host start={'one\ntwo'} />);
    enter(at);
    expect(box().value).toBe('• one\n• \n• two');
    expect([box().selectionStart, box().selectionEnd]).toEqual([11, 11]); // still before "two"
    expect(onChange).not.toHaveBeenCalled(); // the empty bullet is not stored
  });

  it.each([6, 7, 8])('Enter over a selection ending in the next bullet (at %i) leaves one bullet', (to) => {
    render(<Host start={'one\ntwo'} />);
    enter('• o'.length, to);
    expect(box().value).toBe('• o\n• two');
    expect(box().selectionStart).toBe('• o\n• '.length);
    cleanup();
    render(<Host start={'one\ntwo'} />);
    enter(2, to);
    expect(box().value).toBe('• two');
  });

  it('Enter in a long note scrolls down to the cursor, and only when it is out of view', () => {
    // jsdom has no layout: 20 px a line, 100 px in view.
    const proto = HTMLTextAreaElement.prototype;
    Object.defineProperty(proto, 'scrollHeight', { configurable: true, get() { return this.value.split('\n').length * 20; } });
    Object.defineProperty(proto, 'clientHeight', { configurable: true, get: () => 100 });
    render(<Host start={Array(10).fill('one').join('\n')} />);
    enter('• one'.length);
    expect(box().scrollTop).toBe(0);
    enter();
    expect(box().scrollTop).toBe(12 * 20 - 100);
    expect(document.querySelectorAll('textarea').length).toBe(1);
  });

  it.each([
    ['before a bullet', 'one', 'x• one', '• xone', 3, 'xone'],
    ['before a later bullet', 'one\ntwo', '• one\nx• two', '• one\n• xtwo', 9, 'one\nxtwo'],
    ['a dash before a bullet', 'one', '-• one', '• -one', 3, '-one'],
    ['Backspace joining two lines', 'one\ntwo', '• one• two', '• onetwo', 5, 'onetwo'],
  ])('typing %s stores no stray bullet', (_, start, typed, shown, cursor, stored) => {
    render(<Host start={start} />);
    type(typed);
    expect(box().value).toBe(shown);
    expect(box().selectionStart).toBe(cursor);
    expect(onChange).toHaveBeenLastCalledWith(stored);
  });

  it('Backspace joining a line onto an empty bullet leaves one bullet', () => {
    render(<Host start="two" />);
    enter(2);
    type('• • two');
    expect(box().value).toBe('• two');
    expect(box().selectionStart).toBe(2);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('keeps a "•" that is part of the text', () => {
    render(<Host start="a • b" />);
    type('• ax • b');
    expect(onChange).toHaveBeenLastCalledWith('ax • b');
  });

  it('typing back to the text from before Enter is still reported', () => {
    render(<Host start="onetwo" />);
    enter('• one'.length);
    type('• onetwo');
    expect(onChange).toHaveBeenLastCalledWith('onetwo');
  });

  it.each([{ isComposing: true }, { keyCode: 229 }, { shiftKey: true }, { ctrlKey: true }, { metaKey: true }])('leaves Enter alone with %j', (init) => {
    render(<Host start="one" />);
    expect(enter(undefined, undefined, init)).toBe(true);
    expect(box().value).toBe('• one');
  });

  it('tidies pasted lines on blur', () => {
    render(<Host />);
    fireEvent.focus(box());
    type('• - one\n\n* two\nthree\n-');
    fireEvent.blur(box());
    expect(box().value).toBe('• one\n• two\n• three');
    expect(onChange).toHaveBeenLastCalledWith('one\ntwo\nthree');
  });
});

describe('BulletField with an IME', () => {
  const input = (value: string) => fireEvent.input(box(), { target: { value }, isComposing: true });
  /** Types over a composition that starts before the bullet of "• one"; the box must hold exactly what the IME put there. */
  const compose = () => {
    render(<Host start="one" />);
    box().setSelectionRange(0, 0);
    fireEvent.compositionStart(box());
    for (const value of ['k• one', 'か• one']) {
      input(value);
      press('again');
      expect(box().value).toBe(value);
    }
    expect(onChange).not.toHaveBeenCalled();
  };
  const repaired = () => {
    expect(box().value).toBe('• かone');
    expect(box().selectionStart).toBe(3);
    expect(onChange.mock.calls).toEqual([['かone']]);
  };

  it('repairs the bullet once the composition ends (last input before compositionend)', () => {
    compose();
    fireEvent.compositionEnd(box());
    repaired();
  });

  it('and with an input event after compositionend', () => {
    compose();
    fireEvent.compositionEnd(box());
    fireEvent(box(), new Event('input', { bubbles: true }));
    repaired();
  });

  it('and when the text itself lands only after compositionend', () => {
    render(<Host start="one" />);
    fireEvent.compositionStart(box());
    fireEvent.compositionEnd(box());
    type('か• one');
    repaired();
  });

  it('a cancelled composition changes nothing', () => {
    compose();
    input('• one');
    fireEvent.compositionEnd(box());
    expect(box().value).toBe('• one');
    expect(onChange).not.toHaveBeenCalled();
  });

  it.each([['one'], ['one\n']])('leaving the box before compositionend waits for it, then tidies (%j)', (start) => {
    render(<Host start="one" />);
    act(() => box().focus());
    if (start.endsWith('\n')) enter(); // an empty bullet at the end
    const rest = box().value;
    fireEvent.compositionStart(box());
    input(`か${rest}`);
    act(() => box().blur());
    expect(box().value).toBe(`か${rest}`);
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.compositionEnd(box());
    expect(box().value).toBe('• かone');
    expect(onChange.mock.calls).toEqual([['かone']]);
  });

  it('never rewrites the box while composing over a "•" of the text', () => {
    render(<Host start="a • b" />);
    fireEvent.compositionStart(box());
    for (const value of ['• b', 'k• b', 'か• b']) {
      input(value);
      expect(box().value).toBe(value);
    }
    fireEvent.compositionEnd(box());
    expect(onChange).toHaveBeenLastCalledWith('か• b');
  });

  it.each([['before the bullet', 'か• one', 0], ['in the text', '• oneか', 1]])('a note replaced from outside stays when a composition %s is cancelled', (_, composed, reported) => {
    render(<Host start="one" />);
    fireEvent.compositionStart(box());
    input(composed);
    press('replace');
    expect(box().value).toBe(composed);
    input('• one');
    fireEvent.compositionEnd(box());
    expect(box().value).toBe('• from outside');
    expect(onChange).toHaveBeenCalledTimes(reported);
  });

  it('a cancelled composition takes back what was reported while it ran', () => {
    render(<Host start="one" />);
    fireEvent.compositionStart(box());
    input('• oneか');
    input('• one');
    fireEvent.compositionEnd(box());
    expect(onChange.mock.calls).toEqual([['oneか'], ['one']]);
  });

  it('a cancelled composition leaves no text behind when its last input event comes after compositionend', () => {
    render(<Host start="one" />);
    fireEvent.compositionStart(box());
    input('• onek');
    box().value = '• one'; // the browser took the text out, and has not said so yet
    fireEvent.compositionEnd(box());
    fireEvent(box(), new Event('input', { bubbles: true }));
    expect(box().value).toBe('• one');
    expect(onChange.mock.calls).toEqual([['onek'], ['one']]);
  });

  it('a composition cut off by read-only does not stay on', () => {
    const { rerender } = render(<Host start="one" />);
    fireEvent.compositionStart(box());
    rerender(<Host start="one" readOnly />);
    rerender(<Host start="one" />);
    press('replace');
    expect(box().value).toBe('• from outside');
  });

  it('reports ordinary composed text as it is typed (Android keyboards compose every word)', () => {
    render(<Host start="one" />);
    fireEvent.compositionStart(box());
    input('• one t');
    input('• one tw');
    expect(onChange).toHaveBeenLastCalledWith('one tw');
    expect(box().value).toBe('• one tw');
    fireEvent.compositionEnd(box());
    expect(onChange).toHaveBeenCalledTimes(2);
  });
});

describe('BulletField and its parent', () => {
  it('a render with the same value keeps the half-typed line and the cursor', () => {
    render(<Host />);
    fireEvent.focus(box());
    type('• one\n• two\n• ');
    box().setSelectionRange(3, 3);
    press('again');
    expect(box().value).toBe('• one\n• two\n• ');
    expect(box().selectionStart).toBe(3);
  });

  it('a different value from outside replaces the text', () => {
    render(<Host start="one" />);
    type('• one more');
    press('replace');
    expect(box().value).toBe('• from outside');
    press('clear');
    expect(box().value).toBe('');
  });
});

describe('BulletField limit, messages and read-only', () => {
  it('counts the clean text and keeps what is over the limit', () => {
    render(<Host maxLength={5} hint="One point per line." />);
    expect(box().hasAttribute('maxlength')).toBe(false);
    type('• ab\n• cd');
    expect(screen.getByText('5/5')).toBeTruthy();
    expect(box().getAttribute('aria-invalid')).toBe('false');
    type('• ab\n• cde');
    expect(onChange).toHaveBeenLastCalledWith('ab\ncde');
    expect(box().value).toBe('• ab\n• cde');
    expect(screen.getByText('6/5')).toBeTruthy();
    expect(box().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByRole('alert').textContent).toBe('Too long. Keep it to 5 characters.');
  });

  it('ties the hint, count and error to the text box', () => {
    render(<Host hint="One point per line." error="Write what you did today." required />);
    const described = box().getAttribute('aria-describedby')!.split(' ').map((id) => document.getElementById(id)?.textContent);
    expect(described).toEqual(['Write what you did today.', 'One point per line.', '0/2,000 characters used']);
    expect(box().getAttribute('aria-invalid')).toBe('true');
    expect(box().required).toBe(true);
    expect(box().id).toBe('notes');
  });

  it('names only what is on screen', () => {
    render(<Host />);
    expect(box().getAttribute('aria-describedby')).toBe('notes-count');
    expect(box().required).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('read-only shows the label and a list', () => {
    render(<Host start={'one\ntwo'} readOnly />);
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('group', { name: 'What did you do today?' })).toBeTruthy();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['one', 'two']);
  });

  it('read-only with no text says so', () => {
    render(<Host readOnly />);
    expect(screen.getByRole('group').textContent).toContain('Nothing written');
  });
});

describe('BulletList', () => {
  it('lists the lines, and is nothing without any', () => {
    const { container, rerender } = render(<BulletList text={'- a\n\n• b'} />);
    expect([...container.querySelectorAll('li')].map((li) => li.textContent)).toEqual(['a', 'b']);
    rerender(<BulletList text={'• \n'} />);
    expect(container.innerHTML).toBe('');
  });
});
