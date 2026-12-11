// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// An API base URL keeps the client's dev-mode warning (via notify → api/client) out of the test output.
vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

import SidePanel from './SidePanel';
import { DRAWER_CLOSE_MS } from '../lib/motion';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const panel = (props: { open?: boolean; dirty?: boolean; busy?: boolean; onClose?: () => void } = {}) => (
  <SidePanel open={props.open ?? true} dirty={props.dirty} busy={props.busy} title="Edit job" onClose={props.onClose ?? (() => {})}>
    <input aria-label="Title" />
  </SidePanel>
);

describe('SidePanel', () => {
  it('asks before discarding when dirty, with a dialog not window.confirm', async () => {
    const nativeConfirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    const onClose = vi.fn();
    render(panel({ dirty: true, onClose }));

    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
    const question = screen.getByRole('dialog', { name: 'Discard unsaved changes?' });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(question).getByRole('button', { name: 'Discard' }));

    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(nativeConfirm).not.toHaveBeenCalled();
  });

  it('Escape on the discard question closes only the question; a clean panel closes at once', async () => {
    const onClose = vi.fn();
    const { rerender } = render(panel({ dirty: true, onClose }));

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Discard unsaved changes?' })).toBeNull());
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Edit job' })).toBeTruthy();

    rerender(panel({ onClose }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('renders into document.body', () => {
    const { container } = render(<section>{panel()}</section>);
    const dialog = screen.getByRole('dialog', { name: 'Edit job' });
    expect(container.contains(dialog)).toBe(false);
    expect(dialog.parentElement).toBe(document.body);
    expect(dialog.className).toContain('drawer');
    expect(document.querySelector('.drawer-overlay')).not.toBeNull();
  });

  it('busy blocks closing: Escape, the overlay and the X do nothing', () => {
    const onClose = vi.fn();
    render(panel({ busy: true, dirty: true, onClose }));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.click(document.querySelector('.drawer-overlay')!);
    const x = screen.getByRole('button', { name: 'Close panel' });
    expect(x).toHaveProperty('disabled', true);
    fireEvent.click(x);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Discard unsaved changes?' })).toBeNull();
  });

  it('slides out with is-closing, showing what it showed, then unmounts after the drawer close duration', () => {
    vi.useFakeTimers();
    const { rerender } = render(panel());
    // The parent clears the record as it closes the panel.
    rerender(<SidePanel open={false} title="" onClose={() => {}}>{null}</SidePanel>);
    expect(document.querySelector('.drawer')!.classList.contains('is-closing')).toBe(true);
    expect(document.querySelector('.drawer-overlay')!.classList.contains('is-closing')).toBe(true);
    expect(screen.getByLabelText('Title')).toBeTruthy();
    expect(screen.getByText('Edit job')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(DRAWER_CLOSE_MS);
    });
    expect(screen.queryByLabelText('Title')).toBeNull();
  });

  it('cancelLabel adds a footer Cancel that asks first when dirty, like the X', async () => {
    const onClose = vi.fn();
    render(
      <SidePanel open dirty cancelLabel="Cancel" title="Edit job" onClose={onClose} footer={<button type="button">Save</button>}>
        <input aria-label="Title" />
      </SidePanel>,
    );
    const footer = screen.getByRole('contentinfo');
    const buttons = within(footer).getAllByRole('button').map((b) => b.textContent);
    expect(buttons).toEqual(['Cancel', 'Save']);
    fireEvent.click(within(footer).getByRole('button', { name: 'Cancel' }));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });

  it('cancelLabel closes a clean panel at once, and does nothing while busy', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <SidePanel open cancelLabel="Cancel" title="Edit job" onClose={onClose}>
        <input aria-label="Title" />
      </SidePanel>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    rerender(
      <SidePanel open busy cancelLabel="Cancel" title="Edit job" onClose={onClose}>
        <input aria-label="Title" />
      </SidePanel>,
    );
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveProperty('disabled', true);
  });

  it('a function footer places the guarded Cancel itself', () => {
    render(
      <SidePanel open cancelLabel="Back" title="Edit job" onClose={() => {}} footer={(cancel) => <><span>Note</span>{cancel}<button type="button">Run</button></>}>
        <input aria-label="Title" />
      </SidePanel>,
    );
    const footer = screen.getByRole('contentinfo');
    expect(Array.from(footer.children).map((c) => c.textContent)).toEqual(['Note', 'Back', 'Run']);
  });

  it('flushTop starts the panel and its overlay at the top of the page, not under the top bar', () => {
    const { rerender } = render(panel());
    expect(screen.getByRole('dialog', { name: 'Edit job' }).className).toContain('top-16');
    rerender(
      <SidePanel open flushTop title="Edit job" onClose={() => {}}>
        <input aria-label="Title" />
      </SidePanel>,
    );
    const dlg = screen.getByRole('dialog', { name: 'Edit job' });
    expect(dlg.className).toContain('top-0');
    expect(dlg.className).not.toContain('top-16');
    expect(document.querySelector('.drawer-overlay')!.className).toContain('top-0');
  });
});
