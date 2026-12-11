// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useStatusNotePrompt } from './StatusNoteDialog';

afterEach(cleanup);

function Harness({ status, onAnswer, note, reason, save }: {
  status: string; onAnswer: (a: unknown) => void; note?: string; reason?: string | null;
  save?: (a: { note: string; reason: string }) => Promise<unknown>;
}) {
  const { prompt, dialog } = useStatusNotePrompt();
  return (
    <>
      <button type="button" onClick={() => { void prompt(status, 'Tech round 1', note, reason, save).then(onAnswer); }}>ask</button>
      {dialog}
    </>
  );
}

function ask(status: string, extra: { note?: string; reason?: string | null; save?: (a: { note: string; reason: string }) => Promise<unknown> } = {}) {
  const onAnswer = vi.fn();
  render(<Harness status={status} onAnswer={onAnswer} {...extra} />);
  fireEvent.click(screen.getByRole('button', { name: 'ask' }));
  return onAnswer;
}

describe('StatusNoteDialog', () => {
  it('Canceled cannot be saved without a reason, then sends the picked key', async () => {
    const onAnswer = ask('canceled');
    const save = screen.getByRole('button', { name: 'Save as Canceled' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    fireEvent.submit(save.closest('form')!);
    expect(onAnswer).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Why was it canceled\?/), { target: { value: 'company' } });
    expect(screen.getByText("They canceled or moved it, or the interviewer didn't join.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Details (optional)'), { target: { value: ' moved twice ' } });
    fireEvent.click(save);
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith({ note: 'moved twice', reason: 'company' }));
  });

  it('Rejected cannot be saved without a reason, then sends the picked key', async () => {
    const onAnswer = ask('rejected');
    const save = screen.getByRole('button', { name: 'Save as Rejected' }) as HTMLButtonElement;
    expect(save.disabled).toBe(true);
    const select = screen.getByLabelText(/Why was it rejected\?/) as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toContain('No answer from the company');
    fireEvent.change(select, { target: { value: 'no_answer' } });
    fireEvent.click(save);
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith({ note: '', reason: 'no_answer' }));
  });

  it('Passed still needs no reason', async () => {
    const onAnswer = ask('passed');
    expect(screen.queryByLabelText(/Why was it/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Save as Passed' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith({ note: '', reason: '' }));
  });

  it('opens on the saved reason, and on an empty select for an old round with none', () => {
    ask('canceled', { note: 'old note', reason: 'technical' });
    expect((screen.getByLabelText(/Why was it canceled\?/) as HTMLSelectElement).value).toBe('technical');
    cleanup();
    ask('canceled', { note: 'old note', reason: null });
    expect((screen.getByLabelText(/Why was it canceled\?/) as HTMLSelectElement).value).toBe('');
    expect((screen.getByLabelText('Details (optional)') as HTMLTextAreaElement).value).toBe('old note');
  });

  it('Cancel resolves null', async () => {
    const onAnswer = ask('rejected');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(null));
  });

  it('with a save, stays open and busy until it saved, then resolves the answer', async () => {
    let done: (v?: unknown) => void = () => {};
    const save = vi.fn(() => new Promise((resolve) => { done = resolve; }));
    const onAnswer = ask('passed', { save });
    fireEvent.change(screen.getByLabelText("Caller's feedback"), { target: { value: 'went well' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as Passed' }));
    expect(save).toHaveBeenCalledWith({ note: 'went well', reason: '' });
    const busy = screen.getByRole('button', { name: 'Saving…' }) as HTMLButtonElement;
    expect(busy.disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(busy);
    expect(save).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
    done();
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith({ note: 'went well', reason: '' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('a failed save keeps the dialog open with the typed text and says why; Cancel then resolves null', async () => {
    const save = vi.fn().mockRejectedValue(new Error('Round not found'));
    const onAnswer = ask('rejected', { save });
    fireEvent.change(screen.getByLabelText(/Why was it rejected\?/), { target: { value: 'experience' } });
    fireEvent.change(screen.getByLabelText('Details (optional)'), { target: { value: 'needs more Go' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save as Rejected' }));
    expect((await screen.findByRole('alert')).textContent).toBe('Round not found');
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect((screen.getByLabelText('Details (optional)') as HTMLTextAreaElement).value).toBe('needs more Go');
    expect(onAnswer).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(onAnswer).toHaveBeenCalledWith(null));
  });
});
