// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import Pagination from './Pagination';

afterEach(cleanup);

const page = (n: number) => ({ page: n, limit: 20, total: 95, totalPages: 5, hasPrev: n > 1, hasNext: n < 5 });

describe('Pagination', () => {
  it('stays mounted while the next page loads', () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pagination info={page(1)} onPage={onPage} label="Pages" />);
    const next = screen.getByRole('button', { name: 'Next' });
    next.focus();
    fireEvent.click(next);
    expect(onPage).toHaveBeenCalledWith(2);

    // SWR without keepPreviousData: the new key has no data yet.
    rerender(<Pagination info={undefined} loading onPage={onPage} label="Pages" />);
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    expect(nav.getAttribute('aria-busy')).toBe('true');
    expect(screen.getByRole('button', { name: 'Next' })).toBe(next);
    expect(document.activeElement).toBe(next);
    expect(next.getAttribute('aria-disabled')).toBe('true');
    expect(nav.textContent).toContain('1–20 of 95');
    fireEvent.click(next); // still the old page: a second click must not skip a page
    expect(onPage).toHaveBeenCalledTimes(1);

    rerender(<Pagination info={page(2)} onPage={onPage} label="Pages" />);
    expect(nav.hasAttribute('aria-busy')).toBe(false);
    expect(next.hasAttribute('aria-disabled')).toBe(false);
    expect(document.activeElement).toBe(next);
    expect(nav.textContent).toContain('21–40 of 95');
    expect(screen.getByRole('button', { name: 'Page 2' }).getAttribute('aria-current')).toBe('page');
  });

  it('is usable again after the next page failed to load (loading false, no info)', () => {
    const onPage = vi.fn();
    const { rerender } = render(<Pagination info={page(1)} loading={false} onPage={onPage} label="Pages" />);
    rerender(<Pagination info={undefined} loading onPage={onPage} label="Pages" />);
    rerender(<Pagination info={undefined} loading={false} onPage={onPage} label="Pages" />);
    const nav = screen.getByRole('navigation', { name: 'Pages' });
    expect(nav.hasAttribute('aria-busy')).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onPage).toHaveBeenCalledWith(2);
  });

  it('is busy while loading with data on screen (keepPreviousData)', () => {
    const onPage = vi.fn();
    render(<Pagination info={page(3)} loading onPage={onPage} label="Pages" />);
    expect(screen.getByRole('navigation', { name: 'Pages' }).getAttribute('aria-busy')).toBe('true');
    fireEvent.click(screen.getByRole('button', { name: 'Page 4' }));
    expect(onPage).not.toHaveBeenCalled();
  });

  it('renders nothing before the first page arrives or for an empty list', () => {
    const { container, rerender } = render(<Pagination info={undefined} onPage={() => {}} label="Pages" />);
    expect(container.innerHTML).toBe('');
    rerender(<Pagination info={{ page: 1, limit: 20, total: 0, totalPages: 0 }} onPage={() => {}} label="Pages" />);
    expect(container.innerHTML).toBe('');
  });

  it('the per-page picker uses the shared select styles', () => {
    const onPageSize = vi.fn();
    render(<Pagination info={page(1)} onPage={() => {}} pageSize={20} onPageSize={onPageSize} label="Pages" />);
    const select = screen.getByRole('combobox') as HTMLSelectElement;
    expect(select.closest('label')?.textContent).toContain('Per page');
    expect(select.className).toMatch(/\bselect\b/);
    expect(select.closest('.select-wrapper')).not.toBeNull();
    fireEvent.change(select, { target: { value: '50' } });
    expect(onPageSize).toHaveBeenCalledWith(50);
  });
});
