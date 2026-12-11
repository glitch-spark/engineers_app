// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import Segmented from './Segmented';

afterEach(cleanup);

type Period = 'week' | 'month' | 'year';
const OPTIONS: { value: Period; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];

function Harness({ initial }: { initial: Period | null }) {
  const [value, setValue] = useState<Period | null>(initial);
  return <Segmented label="Period" value={value} options={OPTIONS} onChange={setValue} />;
}

describe('Segmented', () => {
  it('arrow keys move the selection and the focus (radio group, roving tabIndex)', () => {
    render(<Harness initial="week" />);
    expect(screen.getByRole('radiogroup', { name: 'Period' })).toBeTruthy();
    const [week, month, year] = screen.getAllByRole('radio');
    expect([week.tabIndex, month.tabIndex, year.tabIndex]).toEqual([0, -1, -1]);

    week.focus();
    fireEvent.keyDown(week, { key: 'ArrowRight' });
    expect(month.getAttribute('aria-checked')).toBe('true');
    expect(week.getAttribute('aria-checked')).toBe('false');
    expect(document.activeElement).toBe(month);
    expect([week.tabIndex, month.tabIndex, year.tabIndex]).toEqual([-1, 0, -1]);

    fireEvent.keyDown(month, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(year);
    fireEvent.keyDown(year, { key: 'ArrowRight' }); // wraps to the first
    expect(document.activeElement).toBe(week);
    expect(week.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(week, { key: 'ArrowLeft' }); // wraps to the last
    expect(document.activeElement).toBe(year);
    fireEvent.keyDown(year, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(month);
    expect(month.getAttribute('aria-checked')).toBe('true');
  });

  it('with nothing checked the first option is the tab stop; a click checks', () => {
    render(<Harness initial={null} />);
    const [week, month] = screen.getAllByRole('radio');
    expect([week.tabIndex, month.tabIndex]).toEqual([0, -1]);
    fireEvent.click(month);
    expect(month.getAttribute('aria-checked')).toBe('true');
    expect([week.tabIndex, month.tabIndex]).toEqual([-1, 0]);
  });

  it('has one look: the checked option is raised with the shared segmented classes', () => {
    render(<Harness initial="month" />);
    const [week, month] = screen.getAllByRole('radio');
    expect(month.className).toMatch(/\bsegmented-btn-active\b/);
    expect(week.className).not.toMatch(/\bsegmented-btn-active\b/);
    expect(week.className).toMatch(/\bsegmented-btn\b/);
    expect(screen.getByRole('radiogroup').className).toMatch(/\bsegmented\b/);
  });
});

describe('Segmented disabled', () => {
  it('disables every option and ignores clicks and arrow keys', () => {
    const onChange = vi.fn();
    render(<Segmented label="Period" value="week" options={OPTIONS} onChange={onChange} disabled />);
    const radios = screen.getAllByRole('radio');
    expect(radios.every((r) => (r as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.click(radios[1]);
    fireEvent.keyDown(radios[0], { key: 'ArrowRight' });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('radiogroup').getAttribute('aria-disabled')).toBe('true');
  });

  it('stays enabled by default', () => {
    render(<Harness initial="week" />);
    expect((screen.getAllByRole('radio')[0] as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('Segmented hideLabel and Home/End', () => {
  it('hides the visible label but keeps the group named', () => {
    render(<Segmented label="Calendar view" value="week" options={OPTIONS} onChange={vi.fn()} hideLabel />);
    expect(screen.getByText('Calendar view').className).toContain('sr-only');
    expect(screen.getByRole('radiogroup', { name: 'Calendar view' })).toBeTruthy();
  });

  it('Home and End move to the first and last option', () => {
    const onChange = vi.fn();
    render(<Segmented label="Period" value="month" options={OPTIONS} onChange={onChange} />);
    const radios = screen.getAllByRole('radio');
    fireEvent.keyDown(radios[1], { key: 'Home' });
    expect(onChange).toHaveBeenLastCalledWith(OPTIONS[0].value);
    expect(document.activeElement).toBe(radios[0]);
    fireEvent.keyDown(radios[0], { key: 'End' });
    expect(onChange).toHaveBeenLastCalledWith(OPTIONS[OPTIONS.length - 1].value);
    expect(document.activeElement).toBe(radios[radios.length - 1]);
  });
});
