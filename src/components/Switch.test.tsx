// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Switch from './Switch';

afterEach(cleanup);

describe('Switch', () => {
  it('is a checkbox with the native switch attribute and role="switch"', () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Show archived" description="Hidden by default" />);
    const sw = screen.getByRole('switch', { name: 'Show archived' }) as HTMLInputElement;
    expect(sw.tagName).toBe('INPUT');
    expect(sw.type).toBe('checkbox');
    expect(sw.hasAttribute('switch')).toBe(true);
    expect(sw.checked).toBe(false);
    expect(sw.getAttribute('aria-describedby')).toBeTruthy();
    expect(document.getElementById(sw.getAttribute('aria-describedby')!)?.textContent).toBe('Hidden by default');
    fireEvent.click(sw);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('shows the checked state and reports turning off; disabled is the native state', () => {
    const onChange = vi.fn();
    const { rerender } = render(<Switch checked onChange={onChange} label="Enabled" />);
    const sw = screen.getByRole('switch', { name: 'Enabled' }) as HTMLInputElement;
    expect(sw.checked).toBe(true);
    fireEvent.click(sw);
    expect(onChange).toHaveBeenLastCalledWith(false);
    // Browsers deliver no clicks to a disabled control (jsdom's synthetic click would still toggle it).
    rerender(<Switch checked onChange={onChange} label="Enabled" disabled />);
    expect(sw.disabled).toBe(true);
    expect(sw.checked).toBe(true);
  });
});

describe('Switch hideLabel', () => {
  it('keeps the label for screen readers only', () => {
    render(<Switch checked={false} onChange={vi.fn()} label="Ada plans own week" hideLabel />);
    const sw = screen.getByRole('switch', { name: 'Ada plans own week' });
    expect(sw).toBeTruthy();
    expect(screen.getByText('Ada plans own week').className).toContain('sr-only');
  });

  it('draws the label by default', () => {
    render(<Switch checked={false} onChange={vi.fn()} label="Ada plans own week" />);
    expect(screen.getByText('Ada plans own week').className).not.toContain('sr-only');
  });
});
