// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createRef } from 'react';
import Button from './Button';
import Spinner from './Spinner';

afterEach(cleanup);

describe('Button', () => {
  it('is a type="button" with the primary class by default', () => {
    render(<Button>Save</Button>);
    const btn = screen.getByRole('button', { name: 'Save' });
    expect(btn.getAttribute('type')).toBe('button');
    expect(btn.className).toContain('btn');
    expect(btn.hasAttribute('aria-busy')).toBe(false);
  });

  it('maps variants and sizes to the shared classes', () => {
    render(
      <>
        <Button variant="outline" size="sm">Cancel</Button>
        <Button variant="danger">Delete</Button>
        <Button variant="accent">Write</Button>
        <Button variant="success">Tailor</Button>
        <Button variant="icon" aria-label="Close">x</Button>
      </>,
    );
    expect(screen.getByRole('button', { name: 'Cancel' }).className).toMatch(/\bbtn-outline\b.*\bbtn-sm\b/);
    expect(screen.getByRole('button', { name: 'Delete' }).className).toContain('btn-danger');
    expect(screen.getByRole('button', { name: 'Write' }).className).toContain('btn-accent');
    expect(screen.getByRole('button', { name: 'Tailor' }).className).toContain('btn-success');
    expect(screen.getByRole('button', { name: 'Close' }).className).toContain('btn-icon');
  });

  it('while busy: disabled, aria-busy, spinner instead of the icon, busy label instead of the text', () => {
    const onClick = vi.fn();
    render(
      <Button busy busyLabel="Saving…" icon={<svg data-testid="icon" />} onClick={onClick}>
        Save
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Saving…' });
    expect(btn).toHaveProperty('disabled', true);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.querySelector('.spinner')?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.queryByTestId('icon')).toBeNull();
    fireEvent.click(btn);
    expect(onClick).not.toHaveBeenCalled();
  });

  it('keeps its own text while busy when no busy label is given', () => {
    render(<Button busy>Save</Button>);
    expect(screen.getByRole('button', { name: 'Save' }).getAttribute('aria-busy')).toBe('true');
  });

  it('passes other props and the ref through', () => {
    const ref = createRef<HTMLButtonElement>();
    const onClick = vi.fn();
    render(
      <Button ref={ref} type="submit" className="w-full" title="t" onClick={onClick}>
        Go
      </Button>,
    );
    const btn = screen.getByRole('button', { name: 'Go' });
    expect(ref.current).toBe(btn);
    expect(btn.getAttribute('type')).toBe('submit');
    expect(btn.className).toContain('w-full');
    fireEvent.click(btn);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('Spinner', () => {
  it('is decorative and sized by a static class', () => {
    const { container } = render(<Spinner size="md" className="text-sky-600" />);
    const el = container.firstElementChild!;
    expect(el.getAttribute('aria-hidden')).toBe('true');
    expect(el.className).toMatch(/\bspinner\b/);
    expect(el.className).toContain('spinner-md');
    expect(el.className).toContain('text-sky-600');
  });
});
