import { Link } from 'react-router-dom';
import { useState, useRef, useEffect, useId, type ReactNode } from 'react';
import { ChevronDown, LogOut, UserRound } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { useTheme } from '../theme/ThemeProvider';
import { inertWhile, usePresence } from '../lib/motion';
import { LogoWordmark } from './Logo';
import ThemeToggle from './ThemeToggle';
import AlertsPopover from './AlertsPopover';
import { Avatar } from './NameWithAvatar';

/** The account dropdown fades out as fast as the alerts inbox next to it (`--dropdown-close-dur`). */
const MENU_CLOSE_MS = 150;

/** `menuButton`: below md, the button that opens the mobile menu (AppShell), shown before the logo. */
export default function Topbar({ menuButton }: { menuButton?: ReactNode } = {}) {
  const { user, logout } = useAuth();
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const { mounted, closing, phase } = usePresence(open, MENU_CLOSE_MS);
  const ref = useRef<HTMLDivElement | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      setOpen(false);
      buttonRef.current?.focus();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  // Same initials and colour as everywhere else (NameWithAvatar); an email-only account uses the part before the @.
  const displayName = user?.name || user?.email?.split('@')[0] || '';

  return (
    <header className="shell-surface fixed top-0 left-0 right-0 z-40 h-16 border-b">
      <div className="flex h-full items-center justify-between gap-4 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
        {menuButton}
        <Link
          to="/dashboard"
          className="group flex shrink-0 items-center motion-safe:transition-transform motion-safe:duration-150 motion-safe:hover:scale-[1.02]"
        >
          <LogoWordmark variant={theme === 'dark' ? 'dark' : 'light'} />
        </Link>
        </div>

        <div className="flex items-center gap-2">
          <ThemeToggle />
          <AlertsPopover />

          <div
            className="relative"
            ref={ref}
            onBlur={(e) => {
              if (!ref.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
            }}
          >
            {/* A disclosure, not a menu: two items users Tab through (Modern Web Guidance `menu`: a short list of
                links is navigation, without menu roles). Escape closes it and returns focus here. */}
            <button
              ref={buttonRef}
              type="button"
              className="group flex items-center gap-3 rounded-xl p-2 transition-colors hover:bg-zinc-200/50 dark:hover:bg-zinc-800/60"
              onClick={() => setOpen((v) => !v)}
              aria-expanded={open}
              aria-controls={menuId}
            >
              <span className="sr-only">Account menu for </span>
              <span className="sr-only md:hidden">{user?.name || 'User'}</span>
              <Avatar
                name={displayName}
                imageUrl={user?.image}
                size="lg"
                className="border-2 border-zinc-200 transition-colors group-hover:border-zinc-300 dark:border-zinc-700 dark:group-hover:border-zinc-600"
              />

              <div className="hidden max-w-[12rem] text-left md:block">
                <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-100">{user?.name || 'User'}</p>
                <p className="truncate text-xs text-zinc-600 dark:text-zinc-400">{user?.email}</p>
              </div>

              <ChevronDown
                aria-hidden
                className={`h-4 w-4 text-zinc-500 motion-safe:transition-transform motion-safe:duration-200 dark:text-zinc-400 ${open ? 'rotate-180' : ''}`}
              />
            </button>

            {mounted && (
              <div
                id={menuId}
                // Keep focus where it is on mouse clicks so the blur-to-close above doesn't
                // fire before the click lands (Safari doesn't focus links on click).
                onMouseDown={(e) => e.preventDefault()}
                className={`t-dropdown panel-elevated absolute right-0 z-50 mt-2 w-64 overflow-hidden dark:bg-zinc-900 ${phase}`}
                {...inertWhile(closing)}
              >
                <div aria-hidden="true" className="border-b border-zinc-200/80 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/80">
                  <div className="flex items-center gap-3">
                    <Avatar name={displayName} imageUrl={user?.image} size="lg" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-zinc-900 dark:text-zinc-100">{user?.name || 'User'}</p>
                      <p className="truncate text-xs text-zinc-500 dark:text-zinc-400">{user?.email}</p>
                    </div>
                  </div>
                </div>

                <div className="p-2">
                  <Link
                    to="/account"
                    className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm text-zinc-700 transition-colors hover:bg-zinc-50 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    onClick={() => setOpen(false)}
                  >
                    <UserRound className="h-4 w-4 text-zinc-500 dark:text-zinc-400" aria-hidden />
                    Account settings
                  </Link>

                  <div className="my-2 border-t border-zinc-100 dark:border-zinc-800" />

                  <button
                    type="button"
                    onClick={() => { setOpen(false); logout(); }}
                    className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-sm text-red-700 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/40"
                  >
                    <LogOut className="h-4 w-4" aria-hidden />
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
