import { Suspense, lazy, useEffect, useState } from 'react';
import { Routes, Route, Link, Navigate, useParams, useSearchParams } from 'react-router-dom';
import { getJobApplyRun, getScrapeDay, listJobRows, syncJobDay } from './api/endpoints';
import { ApiError } from './api/client';
import { Toaster } from 'react-hot-toast';
import { AuthGuard } from './auth/AuthGuard';
import { RoleGuard } from './auth/RoleGuard';
import AppShell from './components/AppShell';
import RedirectKeepQuery from './components/RedirectKeepQuery';
import NotFound from './components/NotFound';
import { ErrorState, LoadingState } from './components/states';
import Home from './pages/Home';
import Login from './pages/Login';
import Register from './pages/Register';
// Every signed-in page is its own chunk (the charts, PDF and editor libraries only load where they're used); the
// sign-in pages and Home stay in the entry chunk. A chunk that vanished after a deploy reloads once (main.tsx).
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Accounts = lazy(() => import('./pages/Accounts'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Report = lazy(() => import('./pages/Report'));
const Statistics = lazy(() => import('./pages/Statistics'));
const Users = lazy(() => import('./pages/Users'));
const Profile = lazy(() => import('./pages/Profile'));
const InterviewsPage = lazy(() => import('./pages/interviews/InterviewsPage'));
const InterviewFocus = lazy(() => import('./pages/InterviewFocus'));
const Generated = lazy(() => import('./pages/Generated'));
const Resume = lazy(() => import('./pages/Resume'));
const ResumePromptEval = lazy(() => import('./pages/ResumePromptEval'));
const Bidders = lazy(() => import('./pages/Bidders'));
const AccountEdit = lazy(() => import('./pages/AccountEdit'));
const SharedPrompts = lazy(() => import('./pages/SharedPrompts'));
const Jobs = lazy(() => import('./pages/Jobs'));

/** While a page's code chunk loads: the shell stays, the content area says what is happening. */
function PageLoading() {
  return <LoadingState label="Loading page…" />;
}

function Protected({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <RoleGuard>
        <AppShell>
          <Suspense fallback={<PageLoading />}>{children}</Suspense>
        </AppShell>
      </RoleGuard>
    </AuthGuard>
  );
}

/** Full-screen pages: auth + role checks without the sidebar/topbar chrome. */
function Standalone({ children }: { children: React.ReactNode }) {
  return (
    <AuthGuard>
      <RoleGuard>
        <Suspense fallback={<PageLoading />}>{children}</Suspense>
      </RoleGuard>
    </AuthGuard>
  );
}

/** The old review page: `?day=&bidder=` → that bidder's view with the day open, in the day's pay week. */
function BidReviewRedirect() {
  const [params] = useSearchParams();
  const day = params.get('day');
  const bidder = params.get('bidder');
  const next = new URLSearchParams();
  if (bidder) next.set('bidder', bidder);
  if (day) next.set('week', day);
  if (day && bidder) next.set('day', day);
  const q = next.toString();
  return <Navigate to={`/bidders${q ? `?${q}` : ''}`} replace />;
}

function LegacyInterviewRedirect() {
  const { id } = useParams<{ id: string }>();
  return <Navigate to={`/interview/${id}`} replace />;
}

function JobScraperDayRedirect() {
  const { day } = useParams<{ day: string }>();
  return <Navigate to={`/jobs?step=review&day=${day}`} replace />;
}

/**
 * Where an old day link goes: that day's Review when it has jobs to review, else the day as a filter on the caller's
 * first non-empty step (synced first, as opening the day page did; no AI), else its Review anyway. A day without a
 * scrape (only manual jobs) has no scrape record: it has nothing to review. A failed request throws (see AsyncRedirect).
 */
export async function dayTarget(day: string): Promise<string> {
  const review = `/jobs?step=review&day=${day}`;
  if (((await getScrapeDay(day))?.toReview ?? 0) > 0) return review;
  const { runId } = await syncJobDay(day);
  if (!runId) return review;
  const { counts } = await listJobRows(day, 'ready', runId);
  const steps = [['ready', 'ready'], ['tailored', 'prepare'], ['ready_to_apply', 'ready-to-apply'], ['applied', 'applied']] as const;
  const step = steps.find(([api]) => (counts[api] ?? 0) > 0)?.[1];
  return step ? `/jobs?step=${step}&day=${day}` : review;
}

/**
 * Looks up where an old link goes and redirects there. Meanwhile it says so (the lookup can take a few requests);
 * when the lookup fails it says that, with Retry and a way to the Job pipeline (never a blank page).
 */
function AsyncRedirect({ target }: { target: () => Promise<string> }) {
  const [state, setState] = useState<{ to?: string; error?: unknown }>({});
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let live = true;
    setState({});
    target().then((to) => { if (live) setState({ to }); }, (error: unknown) => { if (live) setState({ error: error ?? new Error('Lookup failed') }); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `target` is the route's lookup: run it once per attempt
  }, [attempt]);
  if (state.to) return <Navigate to={state.to} replace />;
  if (state.error) {
    return (
      <ErrorState title="Couldn't open this link" error={state.error} onRetry={() => setAttempt((n) => n + 1)}
        action={<Link to="/jobs" className="btn-outline btn-sm">Go to Job pipeline</Link>} />
    );
  }
  return <LoadingState label="Opening the job pipeline…" />;
}

/** `/jobs/days/:day` (the old day page): see `dayTarget`; `all` (its old cross-day scope) → the days list. An explicit `?step=` is kept. */
function JobsDayRedirect() {
  const { day = '' } = useParams<{ day: string }>();
  const [params] = useSearchParams();
  const rest = new URLSearchParams(params);
  if (day === 'all') return <Navigate to="/jobs" replace />; // the cross-day scope is gone
  if (params.get('step')) return <Navigate to={`/jobs?${new URLSearchParams([...params, ['day', day]])}`} replace />;
  return <AsyncRedirect target={async () => {
    const to = await dayTarget(day);
    return rest.toString() ? `${to}&${rest}` : to;
  }} />;
}

/** Old Auto apply run: its scraper day in Jobs (see `dayTarget`); a sheet run (no day), or one that's gone (404), lands
 *  on /jobs. Any other failure shows the error with Retry. */
function JobApplyRunRedirect() {
  const { runId = '' } = useParams<{ runId: string }>();
  return <AsyncRedirect target={() => getJobApplyRun(runId).then(
    (r) => (r.sourceDay ? dayTarget(r.sourceDay) : '/jobs'),
    (e: unknown) => { if (e instanceof ApiError && e.status === 404) return '/jobs'; throw e; },
  )} />;
}

export default function App() {
  return (
    <>
      <Toaster
        position="top-center"
        gutter={8}
        // Look lives in `.app-toast` (src/index.css); icon colours are theme variables so they flip in dark mode.
        toastOptions={{
          className: 'app-toast',
          success: { iconTheme: { primary: 'var(--toast-icon-ok)', secondary: 'var(--toast-icon-ink)' } },
          error: { iconTheme: { primary: 'var(--toast-icon-error)', secondary: 'var(--toast-icon-ink)' } },
        }}
      />
      <Routes>
        <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/dashboard" element={<Protected><Dashboard /></Protected>} />
      {/* Leaderboard is hidden for now; old links land on the Dashboard. */}
      <Route path="/leaderboard" element={<Navigate to="/dashboard" replace />} />
      <Route path="/accounts" element={<Protected><Accounts /></Protected>} />
      <Route path="/accounts/new" element={<Protected><AccountEdit /></Protected>} />
      <Route path="/accounts/shared-prompts" element={<Protected><SharedPrompts /></Protected>} />
      <Route path="/accounts/:id" element={<Protected><AccountEdit /></Protected>} />
      <Route path="/transactions" element={<Protected><Transactions /></Protected>} />
      <Route path="/statistics" element={<Protected><Statistics /></Protected>} />
      <Route path="/plans" element={<Protected><Report /></Protected>} />
      <Route path="/report" element={<RedirectKeepQuery to="/plans" />} />
      <Route path="/weekly-plan" element={<RedirectKeepQuery to="/plans" />} />
      <Route path="/interviews" element={<Protected><InterviewsPage view="list" /></Protected>} />
      <Route path="/interviews/calendar" element={<Protected><InterviewsPage view="calendar" /></Protected>} />
      <Route path="/interviews/callers" element={<Protected><InterviewsPage view="list" callers /></Protected>} />
      <Route path="/interviews/callers/manage" element={<Protected><InterviewsPage view="list" directory /></Protected>} />
      {/* Old name of Manage callers (it was never a list view of the caller rounds). */}
      <Route path="/interviews/callers/list" element={<RedirectKeepQuery to="/interviews/callers/manage" />} />
      <Route path="/interviews/callers/calendar" element={<Protected><InterviewsPage view="calendar" callers /></Protected>} />
      <Route path="/interviews/live" element={<Navigate to="/interviews/calendar" replace />} />
      <Route path="/interviews/:id" element={<LegacyInterviewRedirect />} />
      <Route path="/interview/:id" element={<Standalone><InterviewFocus /></Standalone>} />
      <Route path="/resume" element={<Protected><Resume /></Protected>} />
      <Route path="/resume/generated" element={<Protected><Generated /></Protected>} />
      <Route path="/resume/eval" element={<Protected><ResumePromptEval /></Protected>} />
      <Route path="/resume/eval/compare" element={<Protected><ResumePromptEval /></Protected>} />
      <Route path="/resume/eval/:runId" element={<Protected><ResumePromptEval /></Protected>} />
      <Route path="/job-applies" element={<Navigate to="/jobs" replace />} />
      <Route path="/job-applies/:runId" element={<Protected><JobApplyRunRedirect /></Protected>} />
      <Route path="/bidders" element={<Protected><Bidders /></Protected>} />
      <Route path="/bids/review" element={<BidReviewRedirect />} />
      <Route path="/interview-prep" element={<Navigate to="/dashboard" replace />} />
      {/* The old Prompts tab of Resume history: global prompts now live under Profiles. */}
      <Route path="/preferences" element={<Navigate to="/accounts/shared-prompts" replace />} />
      <Route path="/job-scraper" element={<Navigate to="/jobs" replace />} /> {/* the old Job scraper page: the days list (its Sites report is in the Scraper panel) */}
      <Route path="/job-scraper/days/:day" element={<JobScraperDayRedirect />} />
      <Route path="/jobs" element={<Protected><Jobs /></Protected>} />
      <Route path="/jobs/days/:day" element={<Protected><JobsDayRedirect /></Protected>} />
      <Route path="/users" element={<Protected><Users /></Protected>} />
      <Route path="/account" element={<Protected><Profile /></Protected>} />
      <Route path="/profile" element={<RedirectKeepQuery to="/account" />} />

        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
