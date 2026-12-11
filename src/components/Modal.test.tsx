// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import Modal from './Modal';
import { MODAL_CLOSE_MS } from '../lib/motion';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const dialog = (open: boolean, onClose = () => {}) => (
  <Modal open={open} title="Edit user" onClose={onClose}>
    <p>Form</p>
  </Modal>
);

describe('Modal', () => {
  it('Escape and the backdrop do nothing while busy', () => {
    const onClose = vi.fn();
    const { rerender } = render(
      <Modal open busy title="Edit user" onClose={onClose}>
        <p>Form</p>
      </Modal>,
    );
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Close dialog' }));
    const x = screen.getByRole('button', { name: 'Close' });
    expect(x).toHaveProperty('disabled', true);
    fireEvent.click(x);
    expect(onClose).not.toHaveBeenCalled();

    rerender(dialog(true, onClose));
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('unmounts after the close duration without transitionend', () => {
    vi.useFakeTimers();
    const { rerender } = render(dialog(true));
    rerender(dialog(false));

    // Still on screen, leaving: out of reach while it fades.
    const panel = screen.getByText('Form').closest('.t-modal')!;
    expect(panel.classList.contains('is-closing')).toBe(true);
    expect(panel.classList.contains('is-open')).toBe(false);
    expect(panel.closest('[inert]')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(MODAL_CLOSE_MS - 1);
    });
    expect(screen.queryByText('Form')).not.toBeNull();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(screen.queryByText('Form')).toBeNull();
  });

  it('leaves showing what it showed, even when the parent has cleared it', () => {
    vi.useFakeTimers();
    type Item = { name: string };
    const Details = ({ item }: { item: Item }) => <p>{item.name} details</p>; // would throw on null
    const view = (item: Item | null) => (
      <Modal open={!!item} title={item ? `Edit ${item.name}` : ''} onClose={() => {}}>
        <Details item={item!} />
      </Modal>
    );
    const { rerender } = render(view({ name: 'Ann' }));
    rerender(view(null));
    expect(screen.getByText('Ann details')).toBeTruthy();
    expect(screen.getByText('Edit Ann')).toBeTruthy();
    act(() => {
      vi.advanceTimersByTime(MODAL_CLOSE_MS);
    });
    expect(screen.queryByText('Ann details')).toBeNull();
  });

  it('opening again while it closes cancels the unmount', () => {
    vi.useFakeTimers();
    const { rerender } = render(dialog(true));
    rerender(dialog(false));
    act(() => {
      vi.advanceTimersByTime(MODAL_CLOSE_MS / 2);
    });
    rerender(dialog(true));
    act(() => {
      vi.advanceTimersByTime(MODAL_CLOSE_MS * 2);
    });
    const panel = screen.getByRole('dialog', { name: 'Edit user' });
    expect(panel.classList.contains('is-closing')).toBe(false);
    expect(panel.closest('[inert]')).toBeNull();
  });

  it('unmounts at once under reduced motion', () => {
    vi.useFakeTimers();
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('prefers-reduced-motion: reduce'),
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
    const { rerender } = render(dialog(true));
    rerender(dialog(false));
    act(() => {
      vi.advanceTimersByTime(0);
    });
    expect(screen.queryByText('Form')).toBeNull();
  });

  it('focuses initialFocus and keeps the footer out of the scrolling body', () => {
    function Form() {
      const nameRef = useRef<HTMLInputElement>(null);
      return (
        <Modal open title="New user" onClose={() => {}} initialFocus={nameRef} footer={<button type="button">Create user</button>}>
          <input ref={nameRef} aria-label="Name" />
        </Modal>
      );
    }
    render(<Form />);
    expect(document.activeElement).toBe(screen.getByLabelText('Name'));
    const name = screen.getByLabelText('Name');
    const create = screen.getByRole('button', { name: 'Create user' });
    const body = name.parentElement!;
    expect(body.className).toContain('overscroll-contain');
    expect(body.contains(create)).toBe(false);
    expect(screen.getByRole('dialog', { name: 'New user' }).contains(create)).toBe(true);
  });

  it('fallbackFocus takes focus on close when the control that opened it is gone', () => {
    function Host({ open }: { open: boolean }) {
      const bell = useRef<HTMLButtonElement>(null);
      return (
        <>
          <button ref={bell} type="button">Bell</button>
          <Modal open={open} title="Ask" onClose={() => {}} fallbackFocus={bell}>
            <p>Body</p>
          </Modal>
        </>
      );
    }
    const gone = document.createElement('button');
    document.body.appendChild(gone);
    gone.focus();
    const { rerender } = render(<Host open={false} />);
    rerender(<Host open />);
    gone.remove();
    rerender(<Host open={false} />);
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Bell' }));
  });
});
