// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import InstantSaveSelect from './InstantSaveSelect';

afterEach(cleanup);

const OPTIONS = [
  { value: 'scheduled', label: 'Scheduled' },
  { value: 'completed', label: 'Completed' },
  { value: 'passed', label: 'Passed' },
  { value: 'rejected', label: 'Rejected' },
];

/** The saved value lives in the parent, as on the pages: it changes once the save has landed. */
function Harness({ onSave }: { onSave: (v: string) => Promise<unknown> }) {
  const [saved, setSaved] = useState('scheduled');
  return (
    <>
      <InstantSaveSelect
        label="Status of Acme"
        value={saved}
        options={OPTIONS}
        onSave={async (v) => {
          const ok = await onSave(v);
          if (ok !== false) setSaved(v);
          return ok;
        }}
      />
      <button type="button">elsewhere</button>
    </>
  );
}

const select = () => screen.getByLabelText('Status of Acme') as HTMLSelectElement;
const deferred = () => {
  let resolve: (v?: unknown) => void = () => {};
  let reject: (e: unknown) => void = () => {};
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
};

describe('InstantSaveSelect', () => {
  it('a pick with the mouse saves at once', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSave={onSave} />);
    fireEvent.mouseDown(select());
    fireEvent.change(select(), { target: { value: 'completed' } });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('completed'));
    expect(onSave).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(select().value).toBe('completed'));
  });

  it('arrow keys only move through the options: nothing saves until Enter, then one save', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSave={onSave} />);
    // Windows: Arrow Down on a closed select changes the value and fires change on every key press.
    fireEvent.keyDown(select(), { key: 'ArrowDown' });
    fireEvent.change(select(), { target: { value: 'completed' } });
    fireEvent.keyDown(select(), { key: 'ArrowDown' });
    fireEvent.change(select(), { target: { value: 'passed' } });
    expect(onSave).not.toHaveBeenCalled();
    expect(select().value).toBe('passed');
    fireEvent.keyDown(select(), { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith('passed');
    // Leaving afterwards does not save again.
    fireEvent.blur(select());
    await act(async () => {});
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('leaving the select saves the value the keyboard settled on', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSave={onSave} />);
    fireEvent.keyDown(select(), { key: 'ArrowDown' });
    fireEvent.change(select(), { target: { value: 'completed' } });
    fireEvent.keyDown(select(), { key: 'ArrowDown' });
    fireEvent.change(select(), { target: { value: 'rejected' } });
    fireEvent.blur(select(), { relatedTarget: screen.getByRole('button', { name: 'elsewhere' }) });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith('rejected');
  });

  it('Escape puts the saved value back without saving', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSave={onSave} />);
    fireEvent.keyDown(select(), { key: 'ArrowDown' });
    fireEvent.change(select(), { target: { value: 'completed' } });
    expect(select().hasAttribute('data-keep-escape')).toBe(true); // a dialog behind it stays open
    fireEvent.keyDown(select(), { key: 'Escape' });
    expect(select().value).toBe('scheduled');
    fireEvent.blur(select());
    await act(async () => {});
    expect(onSave).not.toHaveBeenCalled();
    expect(select().hasAttribute('data-keep-escape')).toBe(false);
  });

  it('shows the new value at once, busy and disabled, and a second change sends no second save', async () => {
    const pending = deferred();
    const onSave = vi.fn().mockReturnValue(pending.promise);
    render(<Harness onSave={onSave} />);
    fireEvent.change(select(), { target: { value: 'completed' } });
    expect(select().value).toBe('completed');
    expect(select().disabled).toBe(true);
    expect(select().getAttribute('aria-busy')).toBe('true');
    fireEvent.change(select(), { target: { value: 'passed' } });
    fireEvent.keyDown(select(), { key: 'Enter' });
    expect(onSave).toHaveBeenCalledTimes(1);
    await act(async () => { pending.resolve(); });
    await waitFor(() => expect(select().disabled).toBe(false));
    expect(select().value).toBe('completed');
    expect(select().hasAttribute('aria-busy')).toBe(false);
  });

  it('a failed save puts the saved value back', async () => {
    const pending = deferred();
    const onSave = vi.fn().mockReturnValue(pending.promise);
    render(<Harness onSave={onSave} />);
    fireEvent.change(select(), { target: { value: 'rejected' } });
    expect(select().value).toBe('rejected');
    await act(async () => { pending.reject(new Error('nope')); });
    await waitFor(() => expect(select().value).toBe('scheduled'));
    expect(select().disabled).toBe(false);
  });

  it('backing out of a follow-up question (save resolves false) puts the saved value back', async () => {
    const onSave = vi.fn().mockResolvedValue(false);
    render(<Harness onSave={onSave} />);
    fireEvent.change(select(), { target: { value: 'rejected' } });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(select().value).toBe('scheduled'));
  });

  it('typing a letter is keyboard browsing too', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSave={onSave} />);
    fireEvent.keyDown(select(), { key: 'p' });
    fireEvent.change(select(), { target: { value: 'passed' } });
    expect(onSave).not.toHaveBeenCalled();
    fireEvent.keyDown(select(), { key: 'Enter' });
    await waitFor(() => expect(onSave).toHaveBeenCalledWith('passed'));
  });

  it('a mouse pick after keyboard browsing saves at once', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSave={onSave} />);
    fireEvent.keyDown(select(), { key: 'ArrowDown' });
    fireEvent.change(select(), { target: { value: 'completed' } });
    fireEvent.mouseDown(select());
    fireEvent.change(select(), { target: { value: 'passed' } });
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave).toHaveBeenCalledWith('passed');
  });

  it('shows visible "Enter to save" text for a keyboard draft, in a status element that stays mounted', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<Harness onSave={onSave} />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('');
    fireEvent.keyDown(select(), { key: 'ArrowDown' });
    fireEvent.change(select(), { target: { value: 'completed' } });
    expect(screen.getByRole('status')).toBe(status);
    expect(status.textContent).toBe('Enter to save');
    expect(status.className).not.toContain('sr-only');
    fireEvent.keyDown(select(), { key: 'Enter' });
    await waitFor(() => expect(status.textContent).toBe(''));
  });
});
