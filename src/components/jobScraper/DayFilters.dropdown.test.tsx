// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Dropdown, ROW } from './DayFilters';

afterEach(cleanup);

/**
 * In a browser, pressing the mouse on plain text moves focus to the nearest focusable ancestor. The app shell's <main>
 * is focusable (tabIndex -1), so a click on an option's text used to steal focus out of the popover, which closed it
 * before the click landed: only the radio circle itself worked. jsdom has no such default action, so do it by hand.
 */
const pressText = (el: HTMLElement, from: HTMLElement) => {
  fireEvent.mouseDown(el);
  const target = el.closest('[tabindex]') as HTMLElement | null;
  // jsdom's .focus() leaves relatedTarget null, a browser sets it: say where focus goes.
  fireEvent.focusOut(from, { relatedTarget: target });
};

function setup(onPick = vi.fn()) {
  render(
    <main tabIndex={-1} data-testid="main">
      <Dropdown single label="Show" value="To review">
        {['To review', 'Approved'].map((l) => (
          <label key={l} className={ROW}>
            <input type="radio" name="show" value={l} onChange={() => onPick(l)} />{l}
          </label>
        ))}
      </Dropdown>
    </main>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Show/ }));
  return { onPick, main: screen.getByTestId('main') };
}

describe('Dropdown click targets', () => {
  it('stays open and applies the option when its text (not the circle) is pressed', () => {
    const { onPick } = setup();
    const text = screen.getByText('Approved');
    pressText(text, screen.getByRole('button', { name: /Show/ }));
    expect(screen.queryByRole('dialog', { name: 'Show' })).not.toBeNull(); // popover survives the mousedown
    fireEvent.click(text);
    expect(onPick).toHaveBeenCalledWith('Approved');
  });

  it('still closes when focus really leaves (Tab out to another control)', () => {
    const { main } = setup();
    const other = document.createElement('button');
    main.appendChild(other);
    fireEvent.focusOut(screen.getByRole('button', { name: /Show/ }), { relatedTarget: other });
    expect(screen.queryByRole('dialog', { name: 'Show' })).toBeNull();
  });
});
