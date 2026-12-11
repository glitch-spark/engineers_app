// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import ActionMenu from './ActionMenu';
import Modal from './Modal';

afterEach(cleanup);

const item = (name: string) => screen.getByRole('menuitem', { name });

describe('ActionMenu', () => {
  it('focuses the first item, arrows move, Escape closes and refocuses the trigger', () => {
    render(
      <ActionMenu
        label="Row actions"
        items={[
          { label: 'Archive', onSelect: vi.fn(), disabled: true },
          { label: 'Edit', onSelect: vi.fn() },
          { label: 'Duplicate', onSelect: vi.fn() },
          { label: 'Delete', onSelect: vi.fn(), danger: true },
        ]}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Row actions' });
    fireEvent.click(trigger);

    expect(document.activeElement).toBe(item('Edit')); // the first enabled item
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Duplicate'));
    fireEvent.keyDown(document.activeElement!, { key: 'End' });
    expect(document.activeElement).toBe(item('Delete'));
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(item('Edit')); // wraps, past the disabled item
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(item('Delete'));
    fireEvent.keyDown(document.activeElement!, { key: 'Home' });
    expect(document.activeElement).toBe(item('Edit'));

    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
  });

  it('Escape inside a Modal closes only the menu', () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Interview" onClose={onClose}>
        <ActionMenu label="Round actions" items={[{ label: 'Edit round', onSelect: vi.fn() }]} />
      </Modal>,
    );
    const trigger = screen.getByRole('button', { name: 'Round actions' });
    fireEvent.click(trigger);

    fireEvent.keyDown(item('Edit round'), { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(trigger);

    // The next Escape belongs to the dialog.
    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('with nothing to pick (every item busy), Escape on the trigger still closes only the menu', () => {
    const onClose = vi.fn();
    render(
      <Modal open title="Interview" onClose={onClose}>
        <ActionMenu label="Round actions" items={[{ label: 'Archive round', onSelect: vi.fn(), busy: true }]} />
      </Modal>,
    );
    const trigger = screen.getByRole('button', { name: 'Round actions' });
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();

    fireEvent.keyDown(trigger, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('picking an item focuses the trigger before running it; disabled and busy items do nothing', () => {
    let focusedOnSelect: Element | null = null;
    const edit = vi.fn(() => {
      focusedOnSelect = document.activeElement;
    });
    const archive = vi.fn();
    const remove = vi.fn();
    render(
      <ActionMenu
        label="Row actions"
        items={[
          { label: 'Edit', onSelect: edit },
          { label: 'Archive', onSelect: archive, busy: true },
          { label: 'Delete', onSelect: remove, disabled: true },
        ]}
      />,
    );
    const trigger = screen.getByRole('button', { name: 'Row actions' });
    fireEvent.click(trigger);

    expect(item('Archive').getAttribute('aria-busy')).toBe('true');
    fireEvent.click(item('Archive'));
    fireEvent.click(item('Delete'));
    expect(archive).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();

    fireEvent.click(item('Edit'));
    expect(edit).toHaveBeenCalledTimes(1);
    expect(focusedOnSelect).toBe(trigger);
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('busy shows a spinner on the trigger and marks it aria-busy; the menu still opens', () => {
    const { rerender } = render(<ActionMenu label="Row actions" items={[{ label: 'Edit', onSelect: vi.fn() }]} />);
    const trigger = screen.getByRole('button', { name: 'Row actions' });
    expect(trigger.getAttribute('aria-busy')).toBeNull();
    expect(trigger.querySelector('.spinner')).toBeNull();
    rerender(<ActionMenu label="Row actions" busy items={[{ label: 'Edit', onSelect: vi.fn() }]} />);
    expect(trigger.getAttribute('aria-busy')).toBe('true');
    expect(trigger.querySelector('.spinner')).not.toBeNull();
    expect(trigger.querySelector('svg')).toBeNull();
    fireEvent.click(trigger);
    expect(item('Edit')).toBeTruthy();
  });
});
