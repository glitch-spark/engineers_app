// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import AppShell from './AppShell';

vi.mock('./Topbar', () => ({ default: () => <header>Top bar</header> }));
vi.mock('./Sidebar', () => ({ default: () => <nav aria-label="Main">Sidebar</nav> }));

let reducedMotion = false;
let mounts = 0;
const animate = vi.fn(() => ({ cancel: vi.fn() }));

beforeEach(() => {
  reducedMotion = false;
  mounts = 0;
  animate.mockClear();
  window.matchMedia = ((query: string) => ({
    matches: query.includes('prefers-reduced-motion: reduce') ? reducedMotion : false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  })) as never;
  window.scrollTo = vi.fn() as never;
  // jsdom has no Web Animations API.
  Object.defineProperty(Element.prototype, 'animate', { value: animate, configurable: true, writable: true });
});

afterEach(() => {
  cleanup();
  delete (Element.prototype as { animate?: unknown }).animate;
});

function Page() {
  const navigate = useNavigate();
  useEffect(() => {
    mounts += 1;
  }, []);
  return (
    <>
      <button type="button" onClick={() => navigate('/b')}>Go to b</button>
      <button type="button" onClick={() => navigate('/b?status=open')}>Filter</button>
    </>
  );
}

const renderShell = () =>
  render(
    <MemoryRouter initialEntries={['/a']} future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AppShell>
        <Page />
      </AppShell>
    </MemoryRouter>,
  );

describe('AppShell', () => {
  it('fades the page content in on a pathname change, not on a query-string change, without remounting it', () => {
    renderShell();
    const wrapper = screen.getByRole('main').firstElementChild;
    expect(animate).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Go to b' }));
    expect(animate).toHaveBeenCalledTimes(2);
    expect(animate.mock.contexts[1]).toBe(wrapper);
    expect(animate.mock.calls[1]).toEqual([
      [
        { opacity: 0, transform: 'translateY(4px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
    ]);
    fireEvent.click(screen.getByRole('button', { name: 'Filter' }));
    expect(animate).toHaveBeenCalledTimes(2);
    expect(mounts).toBe(1);
  });

  it('skips the page fade under reduced motion', () => {
    reducedMotion = true;
    renderShell();
    fireEvent.click(screen.getByRole('button', { name: 'Go to b' }));
    expect(animate).not.toHaveBeenCalled();
    expect(mounts).toBe(1);
  });

  it('main fills the width next to the sidebar (no 94 % width)', () => {
    renderShell();
    const main = screen.getByRole('main');
    expect(main.className).toMatch(/\bw-full\b/);
    expect(main.className).toMatch(/\bpx-3\b/);
    expect(main.className).not.toContain('w-[94%]');
  });

  it('does not animate the layout: the content follows the sidebar at once', () => {
    const { container } = renderShell();
    const shell = container.firstElementChild as HTMLElement;
    expect(shell.className).not.toMatch(/transition/);
    expect(screen.getByRole('main').parentElement?.className).not.toMatch(/transition|duration/);
  });
});
