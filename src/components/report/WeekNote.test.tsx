// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StrictMode } from 'react';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import WeekNote from './WeekNote';

vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), putWeekNote: vi.fn() }));

const WEEK = '2026-12-21';
const put = vi.mocked(api.putWeekNote);
const onDirty = vi.fn();
const show = (props: Partial<Parameters<typeof WeekNote>[0]> = {}) =>
  render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <WeekNote week={WEEK} weekKey={['week-plan', WEEK, 'me']} text="" onDirtyChange={onDirty} {...props} />
    </SWRConfig>,
  );
const box = () => screen.getByLabelText('My goals this week') as HTMLTextAreaElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const flush = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });

beforeEach(() => {
  vi.useFakeTimers();
  put.mockReset().mockImplementation(async (_w, recapNotes) => ({ recapNotes }) as never);
  onDirty.mockReset();
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('WeekNote', () => {
  it('saves once, 1.2 s after the last keystroke, with only the note', async () => {
    show();
    expect(screen.getByText('One goal per line · your team sees these')).toBeTruthy();
    type('Out Friday');
    expect(screen.getByText('Unsaved')).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    type('Out Friday afternoon');
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(put).not.toHaveBeenCalled();
    await act(async () => { await vi.advanceTimersByTimeAsync(200); });
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(WEEK, 'Out Friday afternoon');
    expect(screen.getByText('Saved · your team sees these')).toBeTruthy();
    expect(onDirty).toHaveBeenLastCalledWith(false, false);
  });

  it('saves at once on blur, and says it is unsaved to the leave guard until then', async () => {
    show();
    type('Hello');
    expect(onDirty).toHaveBeenLastCalledWith(true, false);
    fireEvent.blur(box());
    await flush();
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('limits the note to the 4000 characters the server takes', () => {
    show();
    expect(box().maxLength).toBe(4000);
  });

  it('does not save an unchanged note', async () => {
    show({ text: 'Same' });
    fireEvent.blur(box());
    type('Same');
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(put).not.toHaveBeenCalled();
  });

  it('never has two saves in flight: the latest text waits for the first', async () => {
    let finish!: () => void;
    put.mockImplementationOnce((_w, recapNotes) => new Promise((ok) => { finish = () => ok({ recapNotes } as never); }));
    show();
    type('One');
    fireEvent.blur(box());
    await flush();
    type('One two');
    fireEvent.blur(box());
    await flush();
    expect(put).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saving…')).toBeTruthy();
    finish();
    await flush();
    expect(put).toHaveBeenCalledTimes(2);
    expect(put).toHaveBeenLastCalledWith(WEEK, 'One two');
  });

  it('on failure shows an error with Retry and keeps the text', async () => {
    put.mockRejectedValueOnce(new Error('boom'));
    show();
    type('Keep me');
    fireEvent.blur(box());
    await flush();
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(box().value).toBe('Keep me');
    expect(onDirty).toHaveBeenLastCalledWith(true, true); // dirty, and failed: the page's query guard joins
    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    await flush();
    expect(put).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByText('Saved · your team sees these')).toBeTruthy();
  });

  it('keeps reporting failed when typing after a failed save, until a save succeeds', async () => {
    put.mockRejectedValueOnce(new Error('boom'));
    show();
    type('One');
    fireEvent.blur(box());
    await flush();
    type('One two');
    expect(onDirty).toHaveBeenLastCalledWith(true, true);
    fireEvent.blur(box());
    await flush();
    expect(onDirty).toHaveBeenLastCalledWith(false, false);
  });

  it("shows someone else's note read-only", () => {
    show({ readOnly: true, text: 'Out Friday\nReact roles' });
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['Out Friday', 'React roles']);
  });

  it("renders nothing for someone else's empty note", () => {
    const { container } = show({ readOnly: true, text: '  ' });
    expect(container.textContent).toBe('');
  });

  it('works in StrictMode: saves, says Saved, clears the guard', async () => {
    render(
      <StrictMode>
        <SWRConfig value={{ provider: () => new Map() }}>
          <WeekNote week={WEEK} weekKey={['week-plan', WEEK, 'me']} text="" onDirtyChange={onDirty} />
        </SWRConfig>
      </StrictMode>,
    );
    type('Hi');
    await act(async () => { await vi.advanceTimersByTimeAsync(1200); });
    expect(put).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Saved · your team sees these')).toBeTruthy();
    expect(onDirty).toHaveBeenLastCalledWith(false, false);
  });

  it('saves a pending note when it goes away, for its own week', async () => {
    // Only the note goes: the SWR cache stays, as in the page, for the flush's mutate.
    const tree = (note: boolean) => (
      <SWRConfig value={{ provider: () => new Map() }}>
        {note && <WeekNote week={WEEK} weekKey={['week-plan', WEEK, 'me']} text="" onDirtyChange={onDirty} />}
      </SWRConfig>
    );
    const { rerender } = render(tree(true));
    type('Pending');
    rerender(tree(false));
    await flush();
    expect(put).toHaveBeenCalledTimes(1);
    expect(put).toHaveBeenCalledWith(WEEK, 'Pending');
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(put).toHaveBeenCalledTimes(1);
  });
});
