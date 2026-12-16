import { Link, useLocation } from 'react-router-dom';
import {
  CalendarRange,
  ChartColumn,
  ChevronsLeft,
  ChevronsRight,
  FlaskConical,
  House,
  IdCard,
  MessagesSquare,
  Receipt,
  UserCog,
  Handshake,
  Briefcase,
  FilePenLine,
  type LucideIcon,
} from 'lucide-react';
import { useAuth } from '../auth/useAuth';

// Jobs owns /jobs; Tailor resume owns /resume (Generate) and /resume/generated (its list); Prompt tests owns /resume/eval*.
function isJobsSection(pathname: string) {
  return pathname === '/jobs' || pathname.startsWith('/jobs/');
}

function isTailorSection(pathname: string) {
  return pathname === '/resume' || pathname === '/resume/generated' || pathname.startsWith('/resume/generated/');
}

function isPromptTestsActive(pathname: string) {
  return pathname === '/resume/eval' || pathname.startsWith('/resume/eval/');
}

type Item = {
  href: string;
  label: string;
  icon: LucideIcon;
  isActive?: (pathname: string) => boolean;
};

type Section = { label?: string; items: Item[]; adminOnly?: boolean };

/**
 * The menu, in the order the work happens: plan the day, set things up, get applications out, then follow what
 * comes back. Routes are fixed (bookmarks and Slack links point at them); only labels, icons and grouping live here.
 */
const SECTIONS: Section[] = [
  {
    items: [
      { href: '/dashboard', label: 'Home', icon: House },
      { href: '/plans', label: 'Plans', icon: CalendarRange },
    ],
  },
  {
    label: 'Set up',
    items: [
      { href: '/accounts', label: 'Profiles', icon: IdCard },
      { href: '/resume/eval', label: 'Prompt tests', icon: FlaskConical, isActive: isPromptTestsActive },
    ],
  },
  {
    label: 'Apply',
    items: [
      // Replaces Auto apply and Job scraper (their URLs redirect here; the scraper's controls are under Scraper ⚙).
      { href: '/jobs', label: 'Job pipeline', icon: Briefcase, isActive: isJobsSection },
      // Manual tailoring: paste a job, generate for picked profiles; Generated resumes lists every build.
      { href: '/resume', label: 'Tailor resume', icon: FilePenLine, isActive: isTailorSection },
      { href: '/bidders', label: 'Bids', icon: Handshake },
    ],
  },
  {
    // Standalone pages: no heading, a thin line keeps them apart from Apply.
    items: [
      { href: '/interviews', label: 'Interviews', icon: MessagesSquare },
      { href: '/statistics', label: 'Statistics', icon: ChartColumn },
      { href: '/transactions', label: 'Transactions', icon: Receipt },
    ],
  },
  {
    label: 'Admin',
    adminOnly: true,
    items: [
      { href: '/users', label: 'Users', icon: UserCog },
    ],
  },
];

function NavLink({ item, isCollapsed, onNavigate }: { item: Item; isCollapsed: boolean; onNavigate?: () => void }) {
  const { pathname } = useLocation();
  const active = item.isActive
    ? item.isActive(pathname)
    : pathname === item.href || pathname.startsWith(`${item.href}/`);
  const Icon = item.icon;
  return (
    <Link
      to={item.href}
      className={`nav-item ${active ? 'nav-item-active' : 'nav-item-inactive'} ${isCollapsed ? 'justify-center px-0' : ''}`}
      title={isCollapsed ? item.label : undefined}
      aria-current={active ? 'page' : undefined}
      onClick={onNavigate}
    >
      <Icon aria-hidden size={18} strokeWidth={1.75} className="shrink-0" />
      <span className={isCollapsed ? 'sr-only' : 'truncate'}>{item.label}</span>
    </Link>
  );
}

// A block of the menu: a heading when it has a label, else a thin line. Collapsed, every heading becomes a line.
function NavSection({ section, isCollapsed, first, onNavigate }: {
  section: Section; isCollapsed: boolean; first: boolean; onNavigate?: () => void;
}) {
  const labelled = !!section.label;
  const line = !first && (isCollapsed || !labelled);
  return (
    <div role={labelled ? 'group' : undefined} aria-label={section.label} className={first ? '' : 'pt-4'}>
      {labelled && !isCollapsed && <p className="nav-heading">{section.label}</p>}
      {line && <div aria-hidden="true" className="mx-3 mb-3 border-t border-zinc-200 dark:border-zinc-800" />}
      <div className="space-y-0.5">
        {section.items.map((item) => (
          <NavLink key={item.href} item={item} isCollapsed={isCollapsed} onNavigate={onNavigate} />
        ))}
      </div>
    </div>
  );
}

/** The menu's blocks for this user's role: the sidebar and the mobile drawer (MobileNav) render the same list.
 *  `onNavigate` runs when a link is picked (the drawer closes itself). */
export function NavSections({ isCollapsed = false, onNavigate }: { isCollapsed?: boolean; onNavigate?: () => void }) {
  const { user } = useAuth();
  const sections = SECTIONS.filter((s) => !s.adminOnly || user?.role === 'admin');
  return (
    <>
      {sections.map((section, i) => (
        <NavSection
          key={section.label ?? `block-${i}`}
          section={section}
          isCollapsed={isCollapsed}
          first={i === 0}
          onNavigate={onNavigate}
        />
      ))}
    </>
  );
}

export default function Sidebar({
  isCollapsed,
  onToggle,
}: {
  isCollapsed: boolean;
  onToggle?: () => void;
}) {
  // The rail switches width at once: animating `width` re-lays out the page every frame (docs/ui-ux-guidelines.md §7),
  // and AppShell's content padding switches with it.
  return (
    <aside
      className={`shell-surface fixed bottom-0 left-0 top-16 z-30 flex flex-col border-r ${
        isCollapsed ? 'w-[4.75rem]' : 'w-64'
      }`}
    >
      <nav aria-label="Main" className="flex-1 overflow-y-auto overscroll-contain px-3 py-4">
        <NavSections isCollapsed={isCollapsed} />
      </nav>

      {onToggle && (
        <div className={`flex shrink-0 border-t border-zinc-200/80 px-3 py-2 dark:border-zinc-800 ${isCollapsed ? 'justify-center' : 'justify-end'}`}>
          <button
            type="button"
            onClick={onToggle}
            title={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="shell-icon-btn h-9 w-9"
          >
            {isCollapsed ? <ChevronsRight aria-hidden size={16} /> : <ChevronsLeft aria-hidden size={16} />}
          </button>
        </div>
      )}
    </aside>
  );
}
