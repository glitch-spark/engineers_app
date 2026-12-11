// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useRef, useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// An API base URL keeps the client's dev-mode warning (via notify → api/client) out of the test output.
vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import { useConfirmDialog, type ConfirmOptions } from './useConfirmDialog';
import { busyLabelFor } from './ConfirmDialog';

afterEach(cleanup);

/** A page with one "Ask" button: it asks `opts` and reports every answer. */
function Asker({ opts, onAnswer }: { opts: ConfirmOptions; onAnswer: (ok: boolean) => void }) {
  const [confirm, dialog] = useConfirmDialog();
  return (
    <>
      <button type="button" onClick={async () => onAnswer(await confirm(opts))}>Ask</button>
      {dialog}
    </>
  );
}

const QUESTION = { title: 'Delete profile?', body: 'Its resumes are deleted too.', confirmLabel: 'Delete profile' };

const ask = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
  return screen.getByRole('dialog', { name: 'Delete profile?' });
};

describe('useConfirmDialog', () => {
  it('resolves true on confirm and false on cancel', async () => {
    const onAnswer = vi.fn();
    render(<Asker opts={QUESTION} onAnswer={onAnswer} />);

    let dialog = ask();
    // A destructive question starts on Cancel, so a stray Enter can't delete.
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }));
    await waitFor(() => expect(onAnswer).toHaveBeenLastCalledWith(true));

    dialog = ask();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(2));
    expect(onAnswer).toHaveBeenLastCalledWith(false);

    ask();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(onAnswer).toHaveBeenCalledTimes(3));
    expect(onAnswer).toHaveBeenLastCalledWith(false);
  });

  it('confirms once while the action runs', () => {
    const action = vi.fn(() => new Promise<void>(() => {}));
    render(<Asker opts={{ ...QUESTION, action }} onAnswer={vi.fn()} />);
    const dialog = ask();
    const confirmButton = within(dialog).getByRole('button', { name: 'Delete profile' });

    fireEvent.click(confirmButton);
    fireEvent.click(confirmButton);

    expect(action).toHaveBeenCalledTimes(1);
    expect(confirmButton.getAttribute('aria-busy')).toBe('true');
    expect(confirmButton.textContent).toBe('Deleting profile…');
    // Nothing closes it while the request runs.
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
    expect(screen.getByRole('dialog', { name: 'Delete profile?' })).toBe(dialog);
  });

  it('a failed action keeps the dialog open with the error and Cancel resolves false', async () => {
    const onAnswer = vi.fn();
    const action = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    render(<Asker opts={{ ...QUESTION, action }} onAnswer={onAnswer} />);
    const dialog = ask();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }));

    const alert = await within(dialog).findByRole('alert');
    expect(alert.textContent).toBe("Can't reach the server. Check your connection and try again.");
    expect(within(dialog).getByRole('button', { name: 'Delete profile' })).toHaveProperty('disabled', false);
    expect(onAnswer).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(false));
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('passes disabledReason through: the confirm button is disabled and the reason shown', () => {
    render(<Asker opts={{ ...QUESTION, disabledReason: 'Loading the matching jobs…' }} onAnswer={vi.fn()} />);
    const dialog = ask();
    expect(within(dialog).getByText('Loading the matching jobs…')).toBeTruthy();
    expect(within(dialog).getByRole('button', { name: 'Delete profile' })).toHaveProperty('disabled', true);
  });

  it('after a failed action, focus moves to the error (the confirm button had been disabled)', async () => {
    const action = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    render(<Asker opts={{ ...QUESTION, action }} onAnswer={vi.fn()} />);
    const dialog = ask();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete profile' }));
    const alert = await within(dialog).findByRole('alert');
    await waitFor(() => expect(document.activeElement).toBe(alert));
  });

  it('fallbackFocus gets focus on close when the opener is gone', async () => {
    function Gone() {
      const [confirm, dialog] = useConfirmDialog();
      const target = useRef<HTMLButtonElement>(null);
      const [shown, setShown] = useState(true);
      return (
        <>
          <button ref={target} type="button">Bell</button>
          {shown && (
            <button type="button" onClick={() => { setShown(false); void confirm({ ...QUESTION, fallbackFocus: target }); }}>Inbox item</button>
          )}
          {dialog}
        </>
      );
    }
    render(<Gone />);
    const item = screen.getByRole('button', { name: 'Inbox item' });
    item.focus();
    fireEvent.click(item);
    const dialog = screen.getByRole('dialog', { name: 'Delete profile?' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Bell' })));
  });
});

describe('busyLabelFor', () => {
  it('turns the confirm verb into its -ing form and keeps the rest; an unknown verb keeps the label', () => {
    expect(busyLabelFor('Delete')).toBe('Deleting…');
    expect(busyLabelFor('Discard')).toBe('Discarding…');
    expect(busyLabelFor('Run scrape')).toBe('Running scrape…');
    expect(busyLabelFor('Cancel interview')).toBe('Canceling interview…');
    expect(busyLabelFor('Mark ready')).toBe('Mark ready…');
  });
});
