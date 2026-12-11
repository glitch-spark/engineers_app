import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import Topbar from './Topbar';
import Sidebar from './Sidebar';
import { prefersReducedMotion } from '../lib/motion';

const SIDEBAR_KEY = 'sidebar-collapsed';
const NARROW_QUERY = '(max-width: 767px)';
/** Page content entering after a navigation: a short fade and a 4 px rise (docs/ui-ux-guidelines.md §7). */
const PAGE_ENTER: Keyframe[] = [
  { opacity: 0, transform: 'translateY(4px)' },
  { opacity: 1, transform: 'none' },
];
const PAGE_ENTER_TIMING: KeyframeAnimationOptions = { duration: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };

function useIsNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia(NARROW_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(NARROW_QUERY);
    const onChange = (e: MediaQueryListEvent) => setNarrow(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);
  return narrow;
}

export default function AppShell({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) === '1';
    } catch {
      return false;
    }
  });
  // Below md the full-width sidebar would squeeze the page, so pin the icon rail.
  const isNarrow = useIsNarrow();
  const collapsed = isNarrow || isSidebarCollapsed;
  const isAuth = pathname.startsWith('/login') || pathname.startsWith('/register');
  const mainRef = useRef<HTMLElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const firstRender = useRef(true);

  // SPA navigation doesn't move focus, so screen-reader and keyboard users stay on the old
  // sidebar link. Put them at the top of the new page instead.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    mainRef.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [pathname]);

  // The page fades in on every pathname change. Keyed on the path, not the query string (filters rewrite the URL
  // all the time), and done with the Web Animations API on the same element, so the page is never remounted.
  // Opacity and transform only; no motion at all under reduced motion.
  useEffect(() => {
    const el = contentRef.current;
    if (!el || typeof el.animate !== 'function' || prefersReducedMotion()) return;
    const animation = el.animate(PAGE_ENTER, PAGE_ENTER_TIMING);
    return () => animation.cancel();
  }, [pathname]);

  useEffect(() => {
    try {
      localStorage.setItem(SIDEBAR_KEY, isSidebarCollapsed ? '1' : '0');
    } catch {
      /* localStorage unavailable — silently skip; collapse won't persist. */
    }
  }, [isSidebarCollapsed]);

  if (isAuth) return <>{children}</>;
  return (
    <div className="shell-content flex min-h-dvh flex-col transition-all duration-300">
      <a href="#main" className="skip-link">Skip to main content</a>
      <Topbar />
      <Sidebar
        isCollapsed={collapsed}
        onToggle={isNarrow ? undefined : () => setIsSidebarCollapsed((v) => !v)}
      />
      <div className={`flex-1 pt-16 transition-all duration-300 ${
        collapsed ? 'pl-[4.75rem]' : 'pl-64'
      }`}>
        <main
          id="main"
          ref={mainRef}
          tabIndex={-1}
          // Every page uses the wide layout the Interviews pages introduced; the padding is the only gutter.
          className="w-full max-w-[1920px] mx-auto px-3 sm:px-6 pt-6 pb-12 focus:outline-none"
        >
          <div ref={contentRef}>
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
