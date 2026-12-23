import { ApiError, apiFetch, BASE_URL, getToken, type ApiFetchOptions } from './client';

// ---------- shared types ----------

export interface User {
  id: string;
  name: string | null;
  email: string | null;
  role: 'admin' | 'staff' | 'interview_manager';
  image?: string | null;
  /** ISO timestamps (UTC). Missing from older backends and cached sessions. */
  createdAt?: string | null;
  lastLoginAt?: string | null;
  /** Job scraper Run now / Cancel run: admins, interview managers, and people an admin gave the right. Missing from older backends. */
  canRunScraper?: boolean;
  /** To review lead (team filters, handing out links, the final check): admins, interview managers, and people an admin switched on. */
  canLeadReview?: boolean;
}

export interface LoginResponse {
  access_token: string;
  token_type: 'bearer';
  user: User;
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext?: boolean;
  hasPrev?: boolean;
}

export interface ProfileShape {
  username: string;
  email: string;
  image: string;
  birthday: string | null;
  phone?: string;
  /** False while the account awaits admin approval. Missing from an older server. */
  isActive?: boolean;
  leaderboardOptIn?: boolean;
  leaderboardName?: string;
  leaderboardAnon?: boolean;
  resumePromptBody?: string;
  screeningPromptBody?: string;
  coverLetterPromptBody?: string;
  slackConnected?: boolean;
  slackTimezone?: string;
  slackBotConfigured?: boolean;
}

export interface TransactionListParams {
  page?: number;
  limit?: number;
  from?: string;
  to?: string;
  userId?: string;
  payerId?: string;
  search?: string;
  fromSearch?: string;
  toSearch?: string;
  userSearch?: string;
  payMethod?: 'coin' | 'card' | '';
}

export interface TransactionSummary {
  monthly: { period: string; total: number; year: number }[];
  stats: {
    totalAmount: number;
    totalCount: number;
    avgAmount: number;
    minAmount: number;
    maxAmount: number;
  };
  statusBreakdown: Record<string, { count: number; total: number }>;
}

// ---------- helpers ----------

function qs(params?: object): string {
  if (!params) return '';
  const entries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== ''
  );
  if (entries.length === 0) return '';
  const enc = (s: string) => encodeURIComponent(s);
  return '?' + entries.map(([k, v]) => `${enc(k)}=${enc(String(v))}`).join('&');
}

function postJSON<T>(path: string, body: unknown, options?: Pick<ApiFetchOptions, 'timeoutMs'>) {
  return apiFetch<T>(path, {
    method: 'POST',
    body: JSON.stringify(body),
    timeoutMs: options?.timeoutMs,
  });
}

function putJSON<T>(path: string, body: unknown) {
  return apiFetch<T>(path, { method: 'PUT', body: JSON.stringify(body) });
}

function del<T>(path: string) {
  return apiFetch<T>(path, { method: 'DELETE' });
}

// ---------- auth ----------

export const login = (body: { username: string; password: string }) =>
  postJSON<LoginResponse>('/auth/login', body);

export const register = (body: { username: string; email: string; password: string }) =>
  postJSON<{ ok: boolean }>('/auth/register', body);

export const me = () => apiFetch<User>('/auth/me');

// ---------- profile ----------

export const getProfile = () => apiFetch<{ user: ProfileShape }>('/profile');

export const updateProfile = (body: {
  username: string;
  email: string;
  image?: string;
  birthday?: string;
  phone?: string;
  leaderboardOptIn?: boolean;
  leaderboardName?: string;
  leaderboardAnon?: boolean;
  resumePromptBody?: string;
  screeningPromptBody?: string;
  coverLetterPromptBody?: string;
}) => putJSON<{ message: string; user: ProfileShape }>('/profile', body);

export const changePassword = (body: { currentPassword: string; newPassword: string }) =>
  putJSON<{ message: string }>('/profile/password', body);

export type SlackStatus = {
  slackConnected: boolean;
  /** The member ID the user typed (U…); used for @-mentions and the test DM. */
  slackUserId: string | null;
  slackTimezone: string;
  slackTimezones?: { value: string; label: string }[];
  slackBotConfigured: boolean;
};

export const getSlackStatus = () => apiFetch<SlackStatus>('/integrations/slack/status');

/** `slackUserId`: a member ID like U04ABC12345; null or '' clears it. 409 when another user has it. */
export const updateSlackPrefs = (body: {
  slackUserId?: string | null;
  slackTimezone?: string;
}) =>
  apiFetch<SlackStatus>('/integrations/slack/prefs', {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export const testSlackDm = () => postJSON<{ ok: boolean }>('/integrations/slack/test-dm', {});

// ---------- users (admin) ----------

export const listUsers = (params?: {
  search?: string;
  role?: string;
  status?: string;
  page?: number;
  limit?: number;
}) =>
  apiFetch<{ users: Record<string, unknown>[]; pagination: Pagination }>(
    `/users${qs(params)}`
  );

export const createUser = (body: Record<string, unknown>) =>
  postJSON<Record<string, unknown>>('/users', body);

export const updateUser = (id: string, body: Record<string, unknown>) =>
  putJSON<Record<string, unknown>>(`/users/${id}`, body);

export const deleteUser = (id: string) => del<{ ok: boolean }>(`/users/${id}`);

export const approveUser = (id: string) =>
  postJSON<Record<string, unknown>>(`/users/${id}/approve`, {});

// ---------- accounts ----------

export const listAccounts = (params?: {
  page?: number;
  limit?: number;
  search?: string;
  userId?: string;
  /** Default (omitted) = active only. */
  status?: 'active' | 'archived' | 'all';
  /** One of PROFILE_REGIONS, or "none" for profiles without one. Omitted = every region. */
  region?: string;
}) =>
  apiFetch<{ accounts: Record<string, unknown>[]; pagination: Pagination }>(
    `/accounts${qs(params)}`
  );

export type ScoreStat = { avg: number | null; n: number };

export type ProfileMetricsRow = {
  accountId: string;
  spanWeeks: number;
  bidsPerWeek: number | null;
  selfBidsPerWeek: number | null;
  bidderBidsPerWeek: number | null;
  interviewsPerWeek: number | null;
  selfInterviewsPerWeek: number | null;
  callerInterviewsPerWeek: number | null;
  /** Fraction (0.0595 = 6.0%). */
  interviewsPerBid: number | null;
  lowVolume: boolean;
  tailorScore: ScoreStat | null;
  matchScore: ScoreStat | null;
  /** Tailored resumes generated for the profile in the period (Generator and Job Applies), scored or not. */
  tailoredResumes: number;
  /** Totals over the period (All time shows these instead of the per-week values). */
  bids: number;
  selfBids: number;
  bidderBids: number;
  interviews: number;
  selfInterviews: number;
  callerInterviews: number;
  /** The same interviews by who applied for the job ("Applied by"; unset = not recorded, e.g. before Nov 6). */
  selfAppliedInterviews?: number;
  bidderAppliedInterviews?: number;
  unsetAppliedInterviews?: number;
  /** Profiles list only: the first and last day the profile applied (bidder bids, self bids typed per profile). */
  firstApply?: string | null;
  lastApply?: string | null;
  /** Profiles list only: the bidder bids per bidder (archived bidders too), most first; adds up to `bidderBids`. */
  bidderBidsBy?: { bidderId: string; name: string; bids: number }[];
  /** Caller-taken rounds per caller, most first (newer servers); they add up to callerInterviews. */
  callerInterviewsBy?: { name: string; interviews: number }[];
  /** Profiles list only (absent from an older server): the profile's name, its rounds decided over the period, and
   * its numbers over the compared window (null without one, or for an admin viewing every owner). */
  name?: string;
  rounds?: { decided: number; passed: number; passRate: number | null };
  compare?: CompareStats | null;
};

/** A tailoring unit on the Profiles list: as the Profile tab reads it, without its draft and prompt text. */
export type SetupUnit = { id: string; name: string; roles: PromptRole[]; hasTemplate: boolean; hasPrompt: boolean;
  /** Last saved change; null for an older profile without saved units, absent from an older server. */
  editedAt?: string | null };

/** Profiles list regions with top profiles (Account.region values); "Latam" is shown "LATAM". */
export type TopRegion = 'US' | 'EU' | 'Latam';
/** The owner's top profiles in one region over the compared window (Profiles list card). */
export type RegionTop = {
  mostInterviews: { accountId: string; name: string; interviews: number } | null;
  bestRate: { accountId: string; name: string; interviewsPerBid: number; bids: number } | null;
};
export type RegionTops = Partial<Record<TopRegion, RegionTop>>;
/** The top single profile per region in the platform (benchmark): its number, profile name and user name; no ids. */
export type BenchRegionTops = Partial<Record<TopRegion, {
  mostInterviews: { interviews: number; name: string; ownerName: string } | null;
  bestRate: { interviewsPerBid: number; bids: number; name: string; ownerName: string } | null;
}>>;
/** How long a flagged profile has gone without: days since its last interview / apply (else since it was created);
 *  `capped` when the server's whole lookback is empty. Absent from an older server. */
export type Idle = { idleDays?: number; capped?: boolean };
/** A profile with no interview in the last 2 weeks, with its 2-week numbers. */
export type ProfileAlert = Idle & {
  accountId: string; name: string; bids: number; tailored: number; tailorScore: { avg: number | null; n: number };
};
/** The Profiles list banners (one owner's list): red = no interviews in 14 days, grey = no applies in 21 days. */
export type ProfileAlerts = {
  asOf: string; noInterviews: ProfileAlert[]; allTailorScore: number | null;
  noApplies: (Idle & { accountId: string; name: string })[];
};

/** A from / to range, or `weeks: 'all'` for All time (said explicitly, so older servers don't fall back to 4 weeks). */
export const getProfileMetrics = (params: { from?: string; to?: string; weeks?: 'all'; userId?: string }) =>
  apiFetch<{
    start: string; end: string; weeks: number | 'all' | null; rows: ProfileMetricsRow[];
    /** All time only: the day self bids started being typed per profile (null when every day counts). */
    selfBidsSince?: string | null;
    /** The compared window (null when the range ends before the launch day) and the listed profiles together over it
     * (null without a window or for an admin viewing every owner). Absent from an older server. */
    comparedFrom?: string | null;
    comparedTo?: string | null;
    mine?: CompareStats | null;
    /** One owner's list: the top profile per region over the compared window (null without one). */
    regionTops?: RegionTops | null;
    /** One owner's list: the banners, whatever the date filter (null for an admin viewing every owner). */
    alerts?: ProfileAlerts | null;
  }>(
    `/accounts/metrics${qs(params)}`
  );

/** One profile's metrics: its weekly series (every week of the span, oldest first) and its owner's other active profiles averaged. */
export type MetricCounts = {
  selfBids: number; bidderBids: number; selfInterviews: number; callerInterviews: number;
  /** The same rounds by type; they add up to selfInterviews + callerInterviews (absent from an older server). */
  intro?: number; tech?: number; hiring?: number; panel?: number; final?: number;
};

/** The profile Metrics tab's periods: the Statistics ones, plus everything since the profile was created. */
export type ProfileMetricPeriod = 'week' | 'month' | 'custom' | 'all';

/** Round types on the Metrics tab's Rounds card, in display order. */
export const ROUND_TYPES = ['intro', 'tech', 'hiring', 'panel', 'final', 'home_assessment'] as const;
export type RoundType = (typeof ROUND_TYPES)[number];
/** done = passed + rejected + held with no result yet; passRate = passed / (passed + rejected), null with none decided. */
export type RoundTypeStats = {
  done: number; passed: number; rejected: number; passRate: number | null;
  /** Done rounds by who took them (home assessments 0 / 0; absent from an older server). */
  self?: number; caller?: number;
};

/** One side of a Metrics tab comparison, measured over the compared window: per-week values are means over the
 * profiles averaged (only those with bids), rates and scores pooled. */
export type CompareStats = {
  profiles: number;
  /** Mean days the profiles existed in the window (one profile: its own). */
  days: number;
  bids: number;
  /** Passed + rejected rounds, home assessments left out. */
  decided: number;
  bidsPerWeek: number | null;
  interviewsPerWeek: number | null;
  tailoredResumesPerWeek: number | null;
  interviewsPerBid: number | null;
  passRate: number | null;
  tailorScore: ScoreStat;
  matchScore: ScoreStat;
};
export type ProfileCompare = { this: CompareStats | null; peers: CompareStats | null };
export type RoundsSummary = {
  byType: Record<RoundType, RoundTypeStats>;
  /** Held with no result yet, and still marked scheduled; every type. */
  awaiting: number;
  scheduled: number;
  /** Every type except home assessments. */
  passRate: number | null;
};

export type ProfileMetricDetail = ProfileMetricsRow & {
  period: ProfileMetricPeriod;
  /** The range measured (the current week or month runs to today) and its label ("Oct 2026", "All time"). */
  start: string;
  end: string;
  label: string;
  /** Every day of the range, oldest first, zeros included; `weekly` sums the same days. */
  daily: ({ day: string } & MetricCounts)[];
  weekly: ({ week: string } & MetricCounts)[];
  /** Rounds by type in the range (absent from an older server). */
  rounds?: RoundsSummary;
  passRate?: number | null;
  /** The owner's other active profiles, averaged (totals and rates; pass rate pooled over their rounds); no profile,
   * span or low-volume flag. */
  peers: (Omit<ProfileMetricsRow, 'accountId' | 'spanWeeks' | 'lowVolume'> & { passRate?: number | null }) | null;
  /** The compared window's first day (from the launch day on); null when the range ends before it. */
  comparedFrom?: string | null;
  /** This profile and the owner's other profiles over the compared window (absent from an older server). */
  compare?: ProfileCompare;
};

/** Every owner's active profiles over the period's compared window ("All profiles"); no names. */
export type MetricsBenchmark = {
  start: string; end: string; label: string; comparedFrom: string | null; regionTops?: BenchRegionTops;
} & CompareStats;

export const getMetricsBenchmark = (params: { period: ProfileMetricPeriod; date?: string; to?: string }) =>
  apiFetch<MetricsBenchmark>(`/accounts/metrics/benchmark${qs(params)}`);

export const getProfileMetric = (
  id: string,
  params: { period: ProfileMetricPeriod; date?: string; to?: string },
) => apiFetch<ProfileMetricDetail>(`/accounts/${id}/metrics${qs(params)}`);

export const getAccount = (id: string) =>
  apiFetch<Record<string, unknown>>(`/accounts/${id}`);

export const createAccount = (body: Record<string, unknown>) =>
  postJSON<Record<string, unknown>>('/accounts', body);

export const updateAccount = (id: string, body: Record<string, unknown>) =>
  putJSON<Record<string, unknown>>(`/accounts/${id}`, body);

export const deleteAccount = (id: string) => del<{ ok: boolean }>(`/accounts/${id}`);

/** Add or replace (by filename) one resume: extracted text is stored on the profile, the original file in S3. */
export const uploadAccountResume = (accountId: string, file: File, markdown: string) => {
  const form = new FormData();
  form.append('file', file);
  form.append('markdown', markdown);
  return apiFetch<Record<string, unknown>>(`/accounts/${accountId}/resumes`, { method: 'POST', body: form, timeoutMs: 120_000 });
};

/** Short-lived download link for a resume's original file (404 when only the text is stored). */
export const getAccountResumeFileUrl = (accountId: string, resumeId: string, interviewId?: string) =>
  apiFetch<{ url: string }>(`/accounts/${accountId}/resumes/${resumeId}/file${interviewId ? `?interviewId=${encodeURIComponent(interviewId)}` : ''}`);

/** The profile's resumes whose original file is stored (owner, admin or interview manager). */
export const listAccountResumeFiles = (accountId: string, interviewId?: string) =>
  apiFetch<{ resumes: { id: string; filename: string; uploadedAt: string | null }[] }>(
    `/accounts/${accountId}/resume-files${interviewId ? `?interviewId=${encodeURIComponent(interviewId)}` : ''}`,
  );

// ---------- profile records ----------

export interface Project {
  id: string;
  name: string;
  features: string;
  techStack: string[];
  challenges: string;
  myRole: string;
  impact: string;
  scale: string;
}

export interface Experience {
  id: string;
  companyName: string;
  roleTitle: string;
  period: string;
  summary: string;
  projects: Project[];
}

export interface Story {
  id: string;
  title: string;
  competencies: string[];
  situation: string;
  action: string;
  result: string;
  lesson: string;
}

/** Replaces the profile's experiences (owner or admin); the server cleans and returns the saved list. */
export const saveExperience = (id: string, experiences: Experience[]) =>
  putJSON<{ experiences: Experience[] }>(`/accounts/${id}/experience`, { experiences });

/** Replaces the profile's behavioural stories (owner or admin). */
export const saveStories = (id: string, stories: Story[]) =>
  putJSON<{ stories: Story[] }>(`/accounts/${id}/stories`, { stories });

// ---------- transactions ----------

export interface TransactionUserTotal {
  userId: string;
  name: string;
  email?: string | null;
  image?: string | null;
  income: number;
  outcome: number;
  net: number;
  count: number;
}

export interface TransactionPayerTotal {
  payerId: string;
  name: string;
  email?: string | null;
  image?: string | null;
  income: number;
  outcome: number;
  net: number;
  count: number;
}

export const listTransactions = (params?: TransactionListParams) =>
  apiFetch<{
    transactions: Record<string, unknown>[];
    pagination: Pagination;
    userTotals?: TransactionUserTotal[];
    payerTotals?: TransactionPayerTotal[];
    totalOutcome?: number;
    /** Sums over every row matching the filters, not just the current page. */
    totals?: { income: number; outcome: number; net: number; count: number };
  }>(`/transactions${qs(params)}`);

export const createTransaction = (body: Record<string, unknown>) =>
  postJSON<Record<string, unknown>>('/transactions', body);

export const updateTransaction = (id: string, body: Record<string, unknown>) =>
  putJSON<Record<string, unknown>>(`/transactions/${id}`, body);

export const deleteTransaction = (id: string) => del<{ ok: boolean }>(`/transactions/${id}`);

export const transactionSummary = (params?: { userId?: string; year?: number }) =>
  apiFetch<TransactionSummary>(`/transactions/summary${qs(params)}`);

export const transactionCardHints = () =>
  apiFetch<{ cards: { cardLast4: string; cardLabel: string }[] }>('/transactions/card-hints');

export type AlertKind = 'card_renewal' | 'weekly_plan' | 'daily_bids';

export type AlertAction = { key: string; label: string };

export type AlertResolution = 'none' | 'paid' | 'stopped' | 'opened';

export interface AppAlert {
  _id: string;
  kind: AlertKind;
  title: string;
  body: string;
  href: string;
  unread: boolean;
  periodKey: string;
  createdAt?: string;
  resolution?: AlertResolution;
  resolvedAt?: string | null;
  actions?: AlertAction[];
  meta?: Record<string, unknown>;
}

export const listAlerts = () => apiFetch<{ alerts: AppAlert[] }>('/alerts');

export const alertsUnreadCount = () => apiFetch<{ count: number }>('/alerts/unread-count');

export const markAllAlertsRead = () => postJSON<{ ok: boolean; updated?: number }>('/alerts/read-all', {});

export const runAlertAction = (id: string, action: string) =>
  postJSON<AppAlert>(`/alerts/${id}/actions/${action}`, {});

// ---------- weekly / daily plans (Goal vs Done) ----------

/** `bidsSelf` is the self total: the US / EU / LATAM sum, or a total saved
 *  before self bids were split by region. */
export interface Bids {
  bidsSelf: number;
  bidsSelfUs: number;
  bidsSelfEu: number;
  bidsSelfLatam: number;
  bidsBidder: number;
  /** Self bids typed per profile (profile id → count); empty or missing for days saved by region. */
  bidsSelfByProfile?: Record<string, number>;
}

/** One of the plan owner's profiles, for typing self bids per profile. */
export interface PlanProfile {
  id: string;
  name: string;
  region: string | null;
  archived: boolean;
}

export interface Counts extends Bids {
  interviewsSelf: number;
  interviewsCaller: number;
}

export type PlanItemKind = 'check' | 'count' | 'hours' | 'log' | 'text' | 'choice';

/** Counts and hours carry a target; checks, logs, text and choice don't. */
export const hasTarget = (kind: PlanItemKind): boolean => kind === 'count' || kind === 'hours';

/** A log item's line for one profile on one day. `profileId` null = the person's own work. */
export interface LogEntry {
  profileId: string | null;
  note: string;
}

/** A routine (every working day) or weekly goal. `target` is per day for routines, per week for goals. */
export interface PlanItem {
  id: string;
  text: string;
  kind: PlanItemKind;
  target: number | null;
  /** A choice item's options (2-6, each up to 40 characters); empty for the other kinds. */
  options: string[];
  archived: boolean;
  /** Who created it: the admin's items are locked for a person the admin plans. */
  addedBy: 'admin' | 'self';
  /** A daily to-do's days (0 = Mon .. 5 = Sat); null = every working day. Missing from an older server. */
  days?: number[] | null;
}

/** Saturday's bid targets: null = the week's even split over Mon–Sat; a number = Saturday gets it, Mon–Fri share the rest. */
export interface SatGoal {
  bidsSelf: number | null;
  bidsBidder: number | null;
}

/** One day's result for an item; `target` is frozen when saved. */
export interface ItemResult {
  done: boolean;
  value: number | null;
  target?: number | null;
  entries?: LogEntry[];
  /** A text item's answer, or a choice item's note. */
  text?: string | null;
  choice?: string | null;
}

/** One item's result as sent. `text` / `choice` not sent = keep stored; null or "" = clear. */
export interface ItemResultIn {
  done?: boolean;
  value?: number | null;
  entries?: LogEntry[];
  text?: string | null;
  choice?: string | null;
}

export interface ItemProgress {
  value: number;
  done: boolean;
  target: number | null;
  /** Day (YYYY-MM-DD) the item was marked done. */
  doneOn?: string | null;
}

export type StageCounts = Record<string, number>;

export interface InterviewStages {
  self: StageCounts;
  caller: StageCounts;
}

/** Interviews held that day, from the Interviews page (never typed). */
export interface DayInterviews {
  self: number;
  caller: number;
  stages: InterviewStages;
}

export interface DayItem extends PlanItem {
  scope: 'routine' | 'goal';
  result: ItemResult | null;
}

export interface DayPlan {
  date: string;
  exists: boolean;
  userId: string;
  /** The day's targets (derived from the week, or overridden). */
  targets: Counts;
  items: DayItem[];
  progress: Record<string, ItemProgress>;
  focus: string[];
  /** Catch-up target for self bids on the day; 0 = no goal. Missing from an older server. */
  pace?: number;
  /** Typed bids + interviews from the Interviews page. */
  done: Counts;
  /** Bidder bids counted by the system (read-only). */
  bidsBidderAuto: number;
  interviews: DayInterviews;
  /** The standup's two answers, one plain line per bullet; "" when not written. */
  notes: string;
  blockers: string;
  /** @deprecated "What is next?" was dropped; the backend still sends the old text. */
  next: string;
  /** When the standup was posted (UTC, no offset), and whether that was after its Chicago day. */
  submittedAt: string | null;
  late: boolean;
  /** Set once the day has been followed up. */
  loggedAt: string | null;
  submitted: boolean;
  /** The plan owner's profiles (archived included), by name. */
  profiles?: PlanProfile[];
  /** The day's self bids are Bid Track's counts (read-only, like bidder bids), not typed. */
  selfTracked?: boolean;
  /** Whether the day's week has a saved weekly plan (draft saves need one). */
  weekSaved: boolean;
  /**
   * Interview follow-ups for the standup, read-only: the companies followed up on that day, in the order done, and
   * how many rounds still wait for a follow-up or its answer. Missing from an older server.
   */
  followUps?: { doneToday: string[]; toDo: number };
  /** The day's rounds, in time order (AI interviews and home assessments left out). Missing from an older server. */
  todayInterviews?: TodayInterview[];
  /** How many of the day's rounds have an answer. Missing from an older server. */
  interviewsMarked?: { marked: number; total: number };
  /** The day's bids per region the person works in (self target null when unset). Missing from an older server. */
  bidsByRegion?: {
    region: 'US' | 'EU' | 'Latam'; self: number; selfTarget: number | null; bidder: number; total: number;
    /** `bidder` split by review status. Missing from an older server and on days before the release. */
    bidderApproved?: number; bidderPending?: number;
  }[];
  /** The day's bids over every region; a target is null when unset. Missing from an older server. */
  bidsTotals?: {
    self: number; selfTarget: number | null; bidder: number; bidderTarget: number | null; total: number; target: number | null;
    /** `bidder` split by review status. Missing from an older server and on days before the release. */
    bidderApproved?: number; bidderPending?: number;
  };
}

/**
 * One round of the day on Home. `state`: where the round stands (`unmarked` = ended with no answer yet;
 * `rescheduled` = moved to another day, see `rescheduledTo`). `steps`: the interview's rounds so far, ending with
 * this one as `today`.
 */
export interface TodayInterview {
  interviewId: string;
  roundId: string;
  companyName: string | null;
  profileName: string | null;
  stage: string;
  scheduledAt: string;
  endsAt: string | null;
  status: string;
  state: 'upcoming' | 'now' | 'unmarked' | 'completed' | 'passed' | 'rejected' | 'canceled' | 'rescheduled';
  rescheduledTo: string | null;
  who: { kind: 'self' | 'caller'; name: string | null; assigned: boolean; confirmed: boolean };
  steps: { stage: string; state: 'passed' | 'rejected' | 'canceled' | 'held' | 'today' }[];
}

/** The standup as posted: clean text (one plain line per bullet), up to 2,000 characters each. */
export interface StandupInput {
  notes: string;
  blockers: string;
}

export interface WeekDaySummary {
  date: string;
  logged: boolean;
  submitted: boolean;
  /** The standup was posted after its Chicago day. */
  late: boolean;
  goal: Counts;
  /** Catch-up target for self bids; 0 = no goal. Missing from an older server. */
  pace?: number;
  done: Counts;
  itemsDone: number;
  itemsTotal: number;
}

export type StandupMark = 'done' | 'partly' | 'not';
export interface WeekStandupGoal { text: string; mark: StandupMark; why: string }
/** The posted week standup; `late`: posted after the week's Saturday (Chicago). */
export interface WeekStandup { goals: WeekStandupGoal[]; extra: string; submittedAt: string; late: boolean }
export interface WeekStandupNumbers {
  bids: { weekday: number; weekdayGoal: number; saturday: number; saturdayGoal: number; bidder: number; bidderGoal: number };
  interviews: { done: number; goal: number; passed: number; rejected: number; waiting: number };
}
export interface WeekStandupInput { goals: { text: string; mark: StandupMark; why?: string }[]; extra?: string }

export interface WeekPlan {
  weekStart: string;
  /** A saved plan exists. */
  exists: boolean;
  /** No saved plan: the goal and items are copied from last week until saved. */
  draft: boolean;
  userId: string;
  goal: Counts;
  routines: PlanItem[];
  weeklyGoals: PlanItem[];
  progress: Record<string, ItemProgress>;
  recapNotes: string;
  done: Counts;
  stages: InterviewStages;
  days: WeekDaySummary[];
  /** @deprecated Every person plans their own week now; kept for one release. */
  plansOwnWeek: boolean;
  /** @deprecated Plans no longer splits the week into days; the day's target is `pace`. */
  dayBids?: Record<string, number>;
  /** Each routine's state per day of the week, as Home's grid. Missing from an older server. */
  routineDays?: DashboardRoutineRow[];
  /** Missing from an older server. */
  satGoal?: SatGoal | null;
  /** The week standup; null until posted. Missing from an older server. */
  standup?: WeekStandup | null;
  standupNumbers?: WeekStandupNumbers;
}

export interface TeamRow {
  userId: string;
  name: string | null;
  email: string | null;
  goal: Counts;
  satGoal: SatGoal | null;
  /** The week's note; "" when not written. */
  recapNotes: string;
  /** Self bids of the logged days, Mon-Fri and Saturday (Sunday's are only in `done`). */
  bidsWeekday: number;
  bidsSaturday: number;
  /** Mon-Fri daily targets of the days before today (all five in a past week, 0 in a future one). */
  planSoFar: number;
  /** Today's self bids and pace; null unless this week holds today and it is Mon-Sat. */
  today: { date: string; done: number; target: number } | null;
  /** @deprecated Nothing shows it since Plans became one page; the backend still sends it. */
  standupsPosted: number;
  done: Counts;
  itemsDone: number;
  itemsTotal: number;
  lastLoggedDate: string | null;
  hasWeeklyPlan: boolean;
  /** The marks of the posted week standup; null until posted. Missing from an older server. */
  standupGoals?: { text: string; mark: StandupMark }[] | null;
}

export const getDayPlan = (date: string, userId?: string) =>
  apiFetch<DayPlan>(`/daily-plans/${date}${qs({ userId })}`);

export const putDayPlan = (date: string, body: StandupInput) =>
  putJSON<DayPlan>(`/daily-plans/${date}`, body);

/** Draft save from Home: ticks, counts and focus only; never submits or posts. */
export interface DayProgressInput {
  results?: Record<string, ItemResultIn>;
  focus?: string[];
}
export const putDayProgress = (date: string, body: DayProgressInput) =>
  putJSON<DayPlan>(`/daily-plans/${date}?submit=false`, body);

export const deleteDayPlan = (date: string) => del<{ message: string }>(`/daily-plans/${date}`);

/** `today` (the viewer's date) judges `routineDays`' day states. */
export const getWeekPlan = (weekStart: string, userId?: string, today?: string) =>
  apiFetch<WeekPlan>(`/weekly-plans/${weekStart}${qs({ userId, today })}`);

/** Only the team note; the other fields of the week are kept. */
export const putWeekNote = (weekStart: string, recapNotes: string) =>
  putJSON<WeekPlan>(`/weekly-plans/${weekStart}`, { recapNotes });

/** Post or edit the own week standup (Saturday on); answers the week. */
export const putWeekStandup = (weekStart: string, body: WeekStandupInput) =>
  putJSON<WeekPlan>(`/weekly-plans/${weekStart}/standup`, body);

export interface TeamGoal { bidsSelf: number; bidsBidder: number; interviewsSelf: number }
export interface TeamWeekUser {
  userId: string;
  name: string | null;
  exists: boolean;
  goal: TeamGoal;
  /** Missing from an older server. */
  satGoal?: SatGoal | null;
}
export interface TeamWeekRowIn {
  userId: string;
  goal: TeamGoal;
  /** Sent only when edited. */
  satGoal?: SatGoal | null;
}

export const getTeamWeek = (weekStart: string) =>
  apiFetch<{ weekStart: string; users: TeamWeekUser[] }>(`/weekly-plans/team/${weekStart}`);

export const putTeamWeek = (weekStart: string, plans: TeamWeekRowIn[]) =>
  putJSON<{ results: { userId: string; ok: boolean; error: string | null }[] }>(`/weekly-plans/team/${weekStart}`, { plans });

export const getTeamReport = (weekStart: string) =>
  apiFetch<{ weekStart: string; users: TeamRow[] }>(`/reports/team${qs({ weekStart })}`);

export const askResumeJobScreening = (jobId: string, questions: string[], model?: string) =>
  postJSON<{ pairs: { question: string; answer: string }[] }>(`/resume/jobs/${jobId}/ask`, { questions, model });

// ---------- accounts lookup (filter dropdowns) ----------

export interface AccountLookup {
  _id: string;
  name: string;
  country?: string | null;
  region?: string | null;
  hasTemplate?: boolean;
  hasPrompt?: boolean;
  createdBy?: string;
  showInGenerate?: boolean;
  archived?: boolean;
  /** The profile's resume units (template + prompt), without their texts; missing from older backends. */
  units?: JobApplyPromptOption[];
  defaultPromptId?: string | null;
}

export const lookupAccounts = () =>
  apiFetch<{ accounts: AccountLookup[] }>('/accounts/lookup');

// ---------- users lookup (filter dropdowns; available to all authed users) ----------

export const lookupUsers = (params?: { excludeRole?: string }) =>
  apiFetch<{ users: { _id: string; name: string | null; email: string | null; role?: string; isActive?: boolean }[] }>(
    `/users/lookup${qs(params)}`
  );

// ---------- interviews ----------

export type CallType = 'self' | 'caller';

export interface InterviewListParams {
  page?: number;
  limit?: number;
  from?: string;
  to?: string;
  accountId?: string;
  /** The profile's region: one of PROFILE_REGIONS, or 'none' for no region. Omitted = every region. */
  region?: string;
  stage?: string;
  status?: string;
  creatorId?: string;
  /** Who takes the latest round: the owner ('self') or a caller. */
  callType?: CallType;
  /** Column to sort by; legacy 'asc' | 'desc' means latest round date. */
  sort?: 'latest' | 'company' | 'stage' | 'status' | 'asc' | 'desc';
  dir?: 'asc' | 'desc';
  /** Company or position contains this (case-insensitive). */
  q?: string;
}

export const listInterviews = (params?: InterviewListParams) =>
  apiFetch<{ interviews: Record<string, unknown>[]; pagination: Pagination }>(
    `/interviews${qs(params)}`
  );

/** One calendar row: a round with its interview's headline fields. */
export interface InterviewRoundRow {
  interviewId: string;
  roundId: string;
  stage: string;
  status: string | null;
  /** The recruiter's reason (canceled) or feedback (passed / rejected). */
  statusNote?: string | null;
  /** Why it was canceled / rejected: a key from the status's reason list. Missing on older rounds. */
  statusReason?: string | null;
  scheduledAt: string;
  endsAt: string | null;
  companyName: string | null;
  profileLabel: string | null;
  ownerId: string;
  ownerName: string | null;
  hasCaller: boolean;
  /** Caller rounds only: the assigned caller (null = not assigned yet, or a name typed before the caller list). */
  callerId?: string | null;
  /** Caller rounds only; "TBD" when no caller is assigned yet. */
  callerName?: string | null;
}

export const listInterviewRounds = (params: {
  from: string;
  to: string;
  creatorId?: string;
  accountId?: string;
  /** The profile's region: one of PROFILE_REGIONS, or 'none' for no region. Omitted = every region. */
  region?: string;
  stage?: string;
  status?: string;
  /** 'true': caller rounds only (the Callers calendar). */
  callerOnly?: string;
  /** One caller's rounds; 'unassigned' = no caller yet. */
  callerId?: string;
  /** Who takes the round: the owner ('self') or a caller. */
  callType?: CallType;
  /** Company or position contains this (case-insensitive). */
  q?: string;
}) => apiFetch<{ rounds: InterviewRoundRow[]; interviews: Record<string, Record<string, unknown>> }>(
  `/interviews/rounds${qs(params)}`,
);

/** Callers list: every user's caller rounds, one row per round, paginated (from / to optional, inclusive). */
export const listCallerRounds = (params: {
  from?: string;
  to?: string;
  /** The profile's region: one of PROFILE_REGIONS, or 'none' for no region. Omitted = every region. */
  region?: string;
  stage?: string;
  status?: string;
  callerId?: string;
  /** Only this user's interviews. */
  creatorId?: string;
  page: number;
  limit: number;
  dir: 'asc' | 'desc';
  /** Company or position contains this (case-insensitive). */
  q?: string;
}) => apiFetch<{ rounds: InterviewRoundRow[]; interviews: Record<string, Record<string, unknown>>; pagination: Pagination }>(
  `/interviews/caller-rounds${qs(params)}`,
);

export interface InterviewSummaryParams {
  /** Inclusive; YYYY-MM-DD or an ISO datetime. */
  from?: string;
  to?: string;
  accountId?: string;
  region?: string;
  stage?: string;
  /** Accepted but not applied: the breakdown always covers every status. */
  status?: string;
  creatorId?: string;
  /** Caller rounds only (the Caller interviews tab). */
  callerOnly?: boolean;
  callerId?: string;
  callType?: CallType;
  q?: string;
}

/** How many rounds match the filters, and how many per status (rounds, not interviews). */
export const getInterviewSummary = (params?: InterviewSummaryParams) =>
  apiFetch<{ total: number; byStatus: Record<'scheduled' | 'completed' | 'passed' | 'rejected' | 'canceled', number> }>(
    `/interviews/summary${qs(params)}`,
  );

export const getInterview = (id: string) =>
  apiFetch<Record<string, unknown>>(`/interviews/${id}`);

export type CallerMethod = 'video' | 'phone_hushed' | 'phone_slynumber';

/** Caller request on a round: a caller joins at the round's start time. */
export interface InterviewCaller {
  enabled: boolean;
  callerName?: string;
  /** From the caller list; null = not assigned yet, or a name typed before the list existed. */
  callerId?: string | null;
  /** Which list the caller is from: an external caller or a platform user. */
  callerKind?: 'external' | 'user';
  /** Round start (UTC ISO). */
  startsAt?: string | null;
  method?: CallerMethod | null;
  methodValue?: string;
  slackChannelTs?: string | null;
}

export interface CallerInput {
  enabled: boolean;
  callerName?: string;
  /** From the caller list ('' = not assigned). Left out = the round keeps its caller. */
  callerId?: string;
  method?: string;
  methodValue?: string;
}

/** One round as sent to the API (ISO UTC datetimes). */
export interface RoundInput {
  stage: string;
  scheduledAt: string;
  endsAt?: string;
  status?: string;
  interviewerName?: string;
  note?: string;
  transcript?: string;
  /** Why the round got its status: the recruiter's reason (canceled) or feedback (passed / rejected). */
  statusNote?: string;
  /** Canceled / rejected only: a key from that status's reason list. */
  statusReason?: string;
  caller?: CallerInput;
}

/** Why an interview has no linked resume. `fixed_resume` is no longer offered (forks replaced it); old links keep it. */
export type NoMatchReason = 'fixed_resume' | 'outside_app' | 'recruiter' | 'referral' | 'name_differs' | 'other';

/** The resume and job an interview came from, frozen when linked (for interview statistics). */
export interface InterviewResumeLink {
  /** fixed: a Job Applies fixed-resume fork. */
  kind: 'tailored' | 'fixed' | 'uploaded' | 'none';
  linkedBy: 'user' | 'auto';
  linkedAt?: string | null;
  resumeJobId?: string | null;
  appliedLogId?: string | null;
  resumeId?: string | null;
  matchedCompany?: string | null;
  source?: 'generator' | 'job_applies' | null;
  filename?: string | null;
  promptName?: string | null;
  resumeModel?: string | null;
  appliedAt?: string | null;
  /** Left out of list and calendar feeds; GET /interviews/{id} and the match preview have it. */
  jobDescription?: string | null;
  jobUrl?: string | null;
  score?: JobApplyTailoredMatch | null;
  reason?: NoMatchReason | null;
  reasonNote?: string | null;
}

/** One company-search result: a generated resume (`t:`) or an uploaded-resume application (`u:`). */
export interface ResumeMatch {
  matchId: string;
  kind: 'tailored' | 'fixed' | 'uploaded';
  company: string;
  appliedAt: string | null;
  filename?: string | null;
  source: 'generator' | 'job_applies';
  promptName?: string | null;
  jobUrl?: string | null;
  score?: JobApplyTailoredMatch | null;
}

/** What the form sends: the picked search result, or that none was found and why. */
export type ResumeLinkInput = { matchId: string } | { none: true; reason: NoMatchReason; note?: string };

export const searchResumeMatches = (accountId: string, q: string) =>
  apiFetch<{ matches: ResumeMatch[] }>(`/interviews/resume-matches${qs({ accountId, q })}`);

export const getResumeMatch = (accountId: string, matchId: string) =>
  apiFetch<InterviewResumeLink>(`/interviews/resume-matches/${encodeURIComponent(matchId)}${qs({ accountId })}`);

/** Who applied for the job: the profile's owner, or one of the owner's bidders. */
export type AppliedByInput = { kind: 'self' } | { kind: 'bidder'; bidderId: string };

export interface InterviewAppliedBy {
  kind: 'self' | 'bidder';
  bidderId?: string | null;
  /** The bidder's name when it was saved. */
  bidderName?: string | null;
}

export interface AppliedByOption {
  id: string;
  name: string;
  /** Assigned to the interview's profile. */
  onProfile: boolean;
}

/** The profile owner's active bidders, for "Applied by". */
export const getAppliedByOptions = (accountId: string) =>
  apiFetch<{ bidders: AppliedByOption[] }>(`/interviews/applied-by-options${qs({ accountId })}`);

export interface CreateInterviewBody {
  accountId: string;
  companyName: string;
  appliedPosition?: string;
  jobUrl?: string;
  round: RoundInput;
  resumeLink?: ResumeLinkInput;
  appliedBy?: AppliedByInput;
}

/** Application-level fields, or a status-only update of the current round. */
export type UpdateInterviewBody =
  | {
    accountId?: string; companyName?: string; appliedPosition?: string; jobUrl?: string; resumeLink?: ResumeLinkInput;
    appliedBy?: AppliedByInput; companyUrl?: string | null; companyResearch?: string;
  }
  | { status: string };

export const createInterview = (body: CreateInterviewBody) =>
  postJSON<Record<string, unknown>>('/interviews', body);

export const updateInterview = (id: string, body: UpdateInterviewBody) =>
  putJSON<Record<string, unknown>>(`/interviews/${id}`, body);

/** Reads the company's public website, summarizes it and saves the URL and summary on the interview. */
export const researchCompany = (ivId: string, url: string) =>
  postJSON<{ companyUrl: string; companyResearch: string }>(`/interviews/${ivId}/company-research`, { url }, { timeoutMs: 120_000 });

export const deleteInterview = (id: string) => del<{ ok: boolean }>(`/interviews/${id}`);

/** One round of an interview; each round owns its own script (transcript) and note. */
export interface InterviewStageEntry {
  id: string;
  /** Interviewers on this round with prep notes. Missing on older rounds. */
  interviewers?: RoundInterviewer[];
  interviewType?: 'phone' | 'video' | 'onsite' | 'other' | null;
  meetingUrl?: string;
  stage: string;
  at?: string;
  source?: string;
  scheduledAt?: string | null;
  status?: string | null;
  transcript?: string;
  note?: string;
  /** Why the round got its status: the recruiter's reason (canceled) or feedback (passed / rejected). */
  statusNote?: string;
  /** Why it was canceled / rejected: a key from the status's reason list. Missing on older rounds. */
  statusReason?: string | null;
  /** Every logged time change, oldest first. Missing on older rounds. */
  reschedules?: InterviewReschedule[] | null;
  interviewerName?: string | null;
  endsAt?: string | null;
  caller?: InterviewCaller | null;
  /** Caller rounds: the caller is lined up. Cleared when the round's time changes. */
  confirmed?: boolean;
  /** Each time the owner followed up with the company after the round, oldest first. Missing on older rounds. */
  followUps?: { at: string; by: string | null }[] | null;
  /** When the round got its current status. Missing on rounds from before the field existed. */
  statusAt?: string | null;
}

/** One interviewer on a round, with prep notes. */
export interface RoundInterviewer {
  id: string;
  name: string;
  roleTitle: string;
  linkedinUrl: string;
  notes: string;
  background: string;
}

/** One logged time change of a round. */
export interface InterviewReschedule {
  at: string;
  by: string | null;
  fromAt: string;
  toAt: string;
  reason: string;
  note?: string | null;
}

/**
 * `rescheduleReason` (+ `rescheduleNote`): sent with a changed `scheduledAt` to log the move as a reschedule; left
 * out, the new time is saved and nothing is logged.
 */
export type InterviewStageInput = Partial<RoundInput> & {
  rescheduleReason?: string;
  rescheduleNote?: string;
  interviewers?: RoundInterviewer[];
  interviewType?: 'phone' | 'video' | 'onsite' | 'other' | '' | null;
  meetingUrl?: string;
};

/**
 * One round that needs something from its owner. `need`: how a round whose time has passed went (`outcome`), a
 * follow-up with the company a week after a held round (`follow_up`), whether that follow-up was answered
 * (`heard_back`), or why a round was canceled / rejected (`reason`).
 */
export interface NeedsInputItem {
  interviewId: string;
  roundId: string;
  companyName: string | null;
  profileName: string | null;
  ownerId: string;
  ownerName: string | null;
  stage: string;
  status: string;
  scheduledAt: string;
  /** Not sent by every server version; without it the row shows the start time. */
  endsAt?: string | null;
  need: 'outcome' | 'follow_up' | 'heard_back' | 'reason';
  /** `heard_back` only: when the owner followed up. */
  followedUpAt?: string | null;
}

/** A normal user gets their own rounds; an admin everyone's, or one person's with `userId`. */
export const getNeedsInput = (userId?: string) =>
  apiFetch<{ items: NeedsInputItem[]; counts: Record<NeedsInputItem['need'], number> }>(
    `/interviews/needs-input${qs({ userId })}`,
  );

/**
 * An interview that is still open. `at`: its latest round's start (`upcoming` when ahead). `status`: `scheduled`,
 * `waiting` (held under 7 days ago), `no_result` (7+ days, see `days`), `followed_up` (see `followedUpAt`) or
 * `passed` with no later round set.
 */
export interface PipelineItem {
  interviewId: string;
  companyName: string | null;
  profileName: string | null;
  stage: string;
  at: string;
  upcoming: boolean;
  status: 'scheduled' | 'waiting' | 'no_result' | 'followed_up' | 'passed';
  days: number | null;
  followedUpAt: string | null;
}

/** Own interviews; an admin may pass `userId`. Soonest upcoming first, then most recent. */
export const getInterviewPipeline = (userId?: string) =>
  apiFetch<{ items: PipelineItem[] }>(`/interviews/pipeline${qs({ userId })}`);

/** Records "I followed up with the company" on a completed round. */
export const followUpInterviewStage = (id: string, stageId: string) =>
  apiFetch<Record<string, unknown>>(`/interviews/${id}/stages/${stageId}/follow-up`, { method: 'POST' });

/** `previousStatusNote`: the caller's feedback on the previous round, saved when it is marked passed. */
export const addInterviewStage = (
  id: string,
  body: RoundInput & { markPreviousPassed?: boolean; previousStatusNote?: string },
) =>
  postJSON<Record<string, unknown>>(`/interviews/${id}/stages`, body);

export const updateInterviewStage = (id: string, stageId: string, body: InterviewStageInput) =>
  apiFetch<Record<string, unknown>>(`/interviews/${id}/stages/${stageId}`, {
    method: 'PATCH',
    body: JSON.stringify(body),
  });

export const deleteInterviewStage = (id: string, stageId: string) =>
  del<Record<string, unknown>>(`/interviews/${id}/stages/${stageId}`);

/** Admin / interview manager: assign a caller round's caller ('' = not assigned yet), on anyone's interview. */
export const assignRoundCaller = (id: string, stageId: string, callerId: string) =>
  putJSON<Record<string, unknown>>(`/interviews/${id}/stages/${stageId}/caller`, { callerId });

// ---------- callers ----------

export type CallerColor = 'sky' | 'violet' | 'emerald' | 'amber' | 'rose' | 'teal' | 'indigo' | 'orange';

export type CallerLoginState = 'none' | 'temporary' | 'active' | 'closed';
export interface CallerLogin { state: CallerLoginState; lastLoginAt: string | null }

export interface Caller {
  _id: string;
  /** 'external' = a Caller doc; 'user' = a platform user who takes calls. */
  kind: 'external' | 'user';
  name: string;
  color: CallerColor;
  archived: boolean;
  /** External callers: Slack member ID ('' = none) and their team ('' = none). Always '' for users. */
  slackUserId: string;
  teamId: string;
  teamName: string;
  /** Desktop app login. Only sent to managers, for external callers (older servers never send it). */
  login?: CallerLogin;
}

/** Password a manager sees prefilled; a blank password on the server means this too. */
export const DEFAULT_CALLER_PASSWORD = '123456';

/** Everyone reads the list; `canManage` = Admin or interview manager (add, edit, delete). */
export const listCallers = (archived?: boolean) =>
  apiFetch<{ callers: Caller[]; canManage: boolean }>(`/callers${archived ? '?archived=1' : ''}`);
export const createCaller = (body: { name: string; color?: CallerColor; login?: boolean; password?: string }) => postJSON<Caller>('/callers', body);
/** Platform users (kind 'user') take a colour only. */
export const updateCaller = (
  id: string,
  body: { name?: string; color?: CallerColor; archived?: boolean; slackUserId?: string; teamId?: string },
) => putJSON<Caller>(`/callers/${id}`, body);
export const deleteCaller = (id: string) => del<void>(`/callers/${id}`);
export const setCallerLogin = (id: string, body: { action: 'set' | 'close' | 'reopen'; password?: string }) =>
  putJSON<Caller>(`/callers/${id}/login`, body);

// Caller teams (Admin / interview manager only).
export interface CallerTeam {
  _id: string;
  name: string;
  managerCallerId: string;
  channelId: string;
  reminderChannelId: string;
  dailyTime: string;
  timezone: string;
  memberIds: string[];
  archived: boolean;
}
export type CallerTeamInput = Pick<CallerTeam, 'name' | 'managerCallerId' | 'channelId' | 'reminderChannelId' | 'dailyTime' | 'timezone'>;
export const listCallerTeams = () => apiFetch<{ teams: CallerTeam[] }>('/callers/teams').then((r) => r.teams);
export const createCallerTeam = (body: CallerTeamInput) => postJSON<CallerTeam>('/callers/teams', body);
export const updateCallerTeam = (id: string, body: Partial<CallerTeamInput> & { archived?: boolean }) =>
  apiFetch<CallerTeam>(`/callers/teams/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
export const getCallerTeamsConnection = () =>
  apiFetch<{ connected: boolean; workspace: string | null }>('/callers/teams/connection');
export interface TeamTestResult { ok: boolean; error: string | null }
export const testCallerTeam = (id: string) =>
  postJSON<{ channel: TeamTestResult; reminderChannel: TeamTestResult }>(`/callers/teams/${id}/test`, {});

/** Per caller (platform users and external): rounds coming up, this week, pass rate (null = none decided), all rounds. A missing id = zeros. */
export type CallerOverview = Record<string, { upcoming: number; thisWeek: number; passRate: number | null; rounds: number }>;
export const getCallerOverview = () => apiFetch<{ overview: CallerOverview }>('/callers/overview').then((r) => r.overview);


// ---------- leaderboard ----------

export type LeaderboardMetric = 'earnings' | 'bids' | 'interviews' | 'conversion';

export interface LeaderboardRow {
  userId: string;
  name: string;
  image?: string | null;
  value: number;
  secondary: string;
  rank: number;
}

export interface InterviewStageBreakdownItem {
  label: string;
  count: number;
}

export interface ConsolidatedLeaderboardUser {
  userId: string;
  name: string;
  image?: string | null;
  bids: number;
  bidsPlan?: number;
  bidsTailor?: number;
  interviews: number;
  interviewsCanceled?: number;
  interviewBreakdown?: InterviewStageBreakdownItem[];
  conversion: number;
  qualifiesConversion: boolean;
  bidsTarget: number;
  interviewsTarget: number;
  prevBids: number;
  prevBidsPlan?: number;
  prevBidsTailor?: number;
  prevInterviews: number;
  prevInterviewsCanceled?: number;
  prevConversion: number;
  trend: Array<{ label: string; bids: number; interviews: number }>;
  rank_bids?: number;
  rank_interviews?: number;
  rank_conversion?: number;
}

export interface ConsolidatedLeaderboard {
  range: string;
  label: string;
  period: { from: string; to: string };
  conversionMinBids: number;
  champions: {
    bids: {
      userId: string;
      name: string;
      image?: string | null;
      value: number;
      bidsPlan?: number;
      bidsTailor?: number;
    } | null;
    interviews: {
      userId: string;
      name: string;
      image?: string | null;
      value: number;
      breakdown?: InterviewStageBreakdownItem[];
      canceled?: number;
    } | null;
    conversion: { userId: string; name: string; image?: string | null; value: number } | null;
  };
  users: ConsolidatedLeaderboardUser[];
  yourStats: {
    bids: number; bidsPlan?: number; bidsTailor?: number;
    interviews: number; interviewsCanceled?: number;
    interviewBreakdown?: InterviewStageBreakdownItem[];
    conversion: number;
    rankBids?: number; rankInterviews?: number; rankConversion?: number;
    bidsTarget: number; interviewsTarget: number;
    prevBids: number; prevInterviews: number; prevInterviewsCanceled?: number; prevConversion: number;
  } | null;
}

export const getLeaderboardConsolidated = (range: string = 'week', trendWeeks?: number) => {
  const params = new URLSearchParams({ range });
  if (trendWeeks) params.set('trendWeeks', String(trendWeeks));
  return apiFetch<ConsolidatedLeaderboard>(`/metrics/leaderboard/consolidated?${params.toString()}`);
};

// ---------- dashboard ----------

export interface DashboardPace {
  expected: number;
  behindBy: number;
  perDayNeeded: number | null;
  onTrack: boolean;
}

export interface DashboardPercentile {
  position: 'top' | 'bottom';
  percent: number;
}

export interface DashboardWeek {
  week: { start: string; end: string };
  bids: {
    self: number;
    bidder: number;
    total: number;
    target: number | null;
    pace: DashboardPace | null;
    percentile: DashboardPercentile | null;
    /** Mon–Sat, each day's bids and daily target. Missing from an older server. */
    byDay?: { date: string; done: number; target: number | null; self?: number; bidder?: number }[];
    /** Mon–Sat only (`total` above also counts Sunday); a target is the week's sum of the day targets, null when unset. Missing from an older server. */
    week?: { self: number; selfTarget: number | null; bidder: number; bidderTarget: number | null; total: number; target: number | null };
  };
  interviews: {
    /** Rounds held this week: `self` the owner took, `caller` a caller took. */
    done: number;
    self: number;
    caller: number;
    target: number | null;
    pace: DashboardPace | null;
    percentile: DashboardPercentile | null;
    /** This week's rounds by how they ended; `scheduled` = still to come. Missing from an older server. */
    outcomes?: {
      held: number; passed: number; rejected: number; noAnswer: number; waiting: number; canceled: number; scheduled: number;
    };
    /**
     * Mon–Sat. `scheduled` = not held yet: still to come on today or a later day, ended and never marked on a day
     * before today. Missing from an older server.
     */
    byDay?: { date: string; held: number; canceled: number; scheduled: number }[];
    /** Mon–Sat, each round in time order (`date` in the app timezone). Missing from an older server. */
    rounds?: {
      date: string; interviewId: string; companyName: string | null; stage: string; at: string;
      who: 'self' | 'caller'; callerName: string | null;
      status: 'scheduled' | 'waiting' | 'followed_up' | 'passed' | 'rejected' | 'no_answer' | 'canceled';
    }[];
  };
  stages: { key: string; label: string; count: number }[];
  streak: number;
  hasWeeklyPlan: boolean;
  /** `rows`: one line per routine with its Mon–Sat days. Missing from an older server. */
  routines: { done: number; expected: number; rows?: DashboardRoutineRow[] };
  weeklyGoals: {
    id: string;
    text: string;
    kind: PlanItemKind;
    value: number;
    target: number | null;
    done: boolean;
  }[];
}

/**
 * A routine's week. A day is `done`, `missed` (a past day not done), `short` (a counted routine under its target:
 * `value` / `target`), `today` (not done yet), `future`, or `off` (the routine was not shown that day).
 */
export interface DashboardRoutineRow {
  id: string;
  text: string;
  days: {
    date: string;
    state: 'done' | 'missed' | 'short' | 'today' | 'future' | 'off';
    value: number | null;
    target: number | null;
  }[];
  doneDays: number;
  totalDays: number;
}

export interface DashboardNetMonthly {
  /** `in` / `out`: money in and out as positive numbers. Missing from an older server. */
  months: { period: string; income: number; outcome: number; net: number; in?: number; out?: number }[];
  total: number;
}

/** The person's interviews this month. `passRate.value` / `teamRate` are percentages; `few` = too few decided rounds to tell. */
export interface DashboardMonthInterviews {
  pipeline: { stage: string; label: string; count: number }[];
  waitingForResult: number;
  followUpsDue: number;
  passRate: { value: number | null; passed: number; decided: number; few: boolean; teamRate: number | null };
}

/**
 * `today` is the real current date (day states and pace are judged against it); `weekOf` is any date in the wanted
 * week (absent = the week of `today`; a later week is refused).
 */
export const getDashboardWeek = (params: { userId?: string; today?: string; weekOf?: string }) =>
  apiFetch<DashboardWeek>(`/dashboard/week${qs(params)}`);

export const getDashboardMonthInterviews = (params: { userId?: string; today?: string }) =>
  apiFetch<DashboardMonthInterviews>(`/dashboard/month-interviews${qs(params)}`);

/** Admin: everyone's day at a glance, people who most need attention first. `pending` = their pending items. */
export interface TeamToday {
  day: string;
  people: {
    userId: string;
    name: string;
    /** `done`/`target` = own and bidder bids together; the parts are missing on an older server. */
    bids: { done: number; target: number | null; self?: number; selfTarget?: number | null; bidder?: number; bidderTarget?: number | null };
    todos: { done: number; total: number };
    /** Plans' vs-plan figures as of `day`: weekday self bids, the weekday targets of the days before it, the week's
     * self-bid goal (0 = none). Missing on an older server. */
    week?: { bidsWeekday: number; planSoFar: number; goal: number };
    pending: number;
    /** red = something overdue, amber = behind on bids or to-dos for the day, green = otherwise. */
    state: 'red' | 'amber' | 'green';
  }[];
}

export const getTeamToday = (day: string) => apiFetch<TeamToday>(`/dashboard/team-today${qs({ day })}`);

/** A profile that needs attention: no interview in the last 2 weeks, or no bids in 3 weeks. */
export interface PendingProfile {
  accountId: string;
  name: string;
  kind: 'no_interviews' | 'no_bids';
  idleDays: number;
  /** `idleDays` is a floor: the real number is at least that. */
  capped: boolean;
  bids: number | null;
  tailorScore: number | null;
}

/** A bidder that stopped bidding (`days` working days) or slowed down (`recent`: the last 3 working days; `before`: a day's average before them). */
export interface PendingBidder {
  bidderId: string;
  name: string;
  kind: 'not_bidding' | 'slowing';
  days: number | null;
  recent: number[] | null;
  before: number | null;
}

/** What waits on one person: their interviews that need input, and the flags on their profiles and bidders. */
export interface DashboardPending {
  interviews: NeedsInputItem[];
  profiles: PendingProfile[];
  bidders: PendingBidder[];
  counts: { interviews: number; profiles: number; bidders: number; total: number };
}

/** Own items; an admin may pass `userId`. */
export const getDashboardPending = (userId?: string) => apiFetch<DashboardPending>(`/dashboard/pending${qs({ userId })}`);

export const getDashboardNetMonthly = (params: { userId?: string; today?: string }) =>
  apiFetch<DashboardNetMonthly>(`/dashboard/net-monthly${qs(params)}`);

// ---------- statistics: interview rate ----------

export type StatsPeriod = 'week' | 'month' | 'custom';
export type StatsRegion = 'all' | 'Latam' | 'EU' | 'US';

/** One user's bids, interviews and bid→interview rate in the period and region. */
export interface InterviewRateRow {
  userId: string;
  name: string;
  image: string | null;
  /** Self bids and bidder bids (approved + pending), both from Bid Track. */
  bids: number;
  selfBids: number;
  bidderBids: number;
  interviews: number;
  /** Of `interviews`: rounds the user took, and rounds a caller took. */
  selfInterviews: number;
  callerInterviews: number;
  /** interviews / bids; null with no bids. */
  rate: number | null;
  /** Fewer than `minBids` bids: the rate is shown but not ranked. */
  lowVolume: boolean;
  /** 1 = best rate; null when not ranked. */
  rank: number | null;
  isMe: boolean;
}

/** Counts per user, per day of a week or per week of a month: bids (self, bidder) or interviews (self, caller). */
export interface PerUserChart {
  unit: 'day' | 'week' | 'month';
  /** Users with any in the period, oldest account first. `slot` = their place among all ranked users: their color. */
  users: { userId: string; name: string; slot: number; isMe: boolean }[];
  /** values: userId → part → count. */
  buckets: { label: string; start: string; end: string; values: Record<string, Record<string, number>> }[];
}

export interface InterviewRates {
  period: StatsPeriod;
  region: StatsRegion;
  start: string;
  end: string;
  label: string;
  minBids: number;
  rows: InterviewRateRow[];
  totals: {
    bids: number; selfBids: number; bidderBids: number; interviews: number; selfInterviews: number;
    callerInterviews: number; rate: number | null;
  };
  /** The first Bid Track record's day (YYYY-MM-DD): bidder bids before it are 0. Null with no records. */
  bidsRecordsStart: string | null;
  bidsChart: PerUserChart;
  interviewsChart: PerUserChart;
  /** Profiles with no region: counted under All only. */
  unassignedProfiles: number;
}

export const getInterviewRates = (params: { period: StatsPeriod; date: string; to?: string; region: StatsRegion }) =>
  apiFetch<InterviewRates>(`/metrics/interview-rates${qs(params)}`);

// ---------- statistics: resume compare ----------

/** One profile's resume for a job, in a user's cell. */
export interface CompareEntry {
  resumeJobId: string | null;
  profileName: string;
  kind: 'tailored' | 'fixed' | null;
  promptName?: string | null;
  score: { total: number; band: ScoreBand; missing: string[] } | null;
  /** A signed download link anyone can open, as a path on the API (prefix BASE_URL); null when the profile got the
   * interview without a resume for it. */
  link: string | null;
  interviewed: boolean;
}

export interface CompareRow {
  key: string;
  company: string;
  jobUrl: string;
  interviews: { userId: string; name: string; accountId: string; stage: string | null; date: string | null }[];
  /** userId → that user's resumes for this job (one per profile). */
  cells: Record<string, CompareEntry[]>;
}

export interface ResumeCompare {
  period: StatsPeriod;
  label: string;
  /** Columns: the viewer first, then everyone with a resume for one of the jobs. */
  users: { userId: string; name: string; isMe: boolean }[];
  rows: CompareRow[];
}

export const getResumeCompare = (params: { period: StatsPeriod; date: string; to?: string; region: StatsRegion; q?: string }) =>
  apiFetch<ResumeCompare>(`/metrics/resume-compare${qs(params)}`);

/** A held round awaiting its result is marked rejected (caller managers). */
export const rejectAwaitingRound = (interviewId: string, roundId: string) =>
  apiFetch<Record<string, unknown>>(`/interviews/${interviewId}/stages/${roundId}/reject`, { method: 'POST' });

export type DashboardCompareRange = 'week' | 'month' | '30d';

export interface DashboardCompareMetric {
  /** Everyone ranked, highest first; ties share a rank. */
  rows: {
    userId: string;
    name: string;
    image?: string | null;
    value: number;
    rank: number;
    /** Interviews only: the rounds the user took (self) and a caller took. */
    self?: number;
    caller?: number;
  }[];
  /** The viewed user's place; nulls when an admin views nobody. */
  subject: { rank: number | null; value: number | null; outOf: number };
}

export interface DashboardCompare {
  range: DashboardCompareRange;
  from: string;
  to: string;
  subjectId: string;
  metrics: {
    bids: DashboardCompareMetric;
    interviews: DashboardCompareMetric;
    earnings: DashboardCompareMetric;
  };
}

export const getDashboardCompare = (params: { range: DashboardCompareRange; userId?: string; today?: string }) =>
  apiFetch<DashboardCompare>(`/dashboard/compare${qs(params)}`);

export interface DashboardTeamStats {
  bids: number;
  bidsSelf: number;
  bidsBidder: number;
  interviews: number;
  interviewsSelf: number;
  interviewsCaller: number;
  earnings: number;
  goalBidsPct: number | null;
  goalInterviewsPct: number | null;
  logged: number;
  workingDays: number;
}

export interface DashboardTeam {
  range: DashboardCompareRange;
  from: string;
  to: string;
  totals: DashboardTeamStats;
  /** Active non-admin users, by bids (high first). */
  users: (DashboardTeamStats & { userId: string; name: string; image?: string | null; streak: number })[];
}

/** Admins only. */
export const getDashboardTeam = (params: { range: DashboardCompareRange; today?: string }) =>
  apiFetch<DashboardTeam>(`/dashboard/team${qs(params)}`);

export type AiUsageBucket = 'hour' | 'day';

export interface AiUsageTotals {
  costUsd: number;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  /** Part of costUsd rebuilt from older records with an estimated per-step split. */
  estimatedCostUsd: number;
  /** Calls on models without a catalog price (counted at $0). */
  unpricedCalls: number;
}

export interface AiUsageReport {
  from: string;
  to: string;
  tz: string;
  bucket: AiUsageBucket;
  totals: AiUsageTotals;
  /** One point per bucket, labelled in `tz` ("2026-10-14T13:00" or "2026-10-14"); cost split four ways. */
  series: {
    bucket: string;
    costUsd: number;
    calls: number;
    byFeature: Record<string, number>;
    byModel: Record<string, number>;
    byUser: Record<string, number>;
    /** By provider: "anthropic" (Claude) / "openai". */
    byProvider: Record<string, number>;
  }[];
  /** user x feature x model, most expensive first. userId null = unattributed. */
  rows: {
    userId: string | null;
    userName: string;
    feature: string;
    model: string;
    provider: string;
    calls: number;
    inputTokens: number;
    outputTokens: number;
    costUsd: number;
    estimated: boolean;
  }[];
  /** Everything present in the period, ignoring the filters. User id "unattributed" = no user. */
  options: { users: { id: string; name: string }[]; features: string[]; models: string[]; providers: string[] };
}

export interface AiUsageParams {
  from: string;
  to: string;
  tz: string;
  userId?: string[];
  feature?: string[];
  model?: string[];
  provider?: string[];
}

/** Admins only. List filters repeat the key (?feature=a&feature=b), which `qs` doesn't do. */
export const getAiUsage = (params: AiUsageParams) => {
  const search = new URLSearchParams({ from: params.from, to: params.to, tz: params.tz });
  for (const key of ['userId', 'feature', 'model', 'provider'] as const) {
    for (const value of params[key] ?? []) search.append(key, value);
  }
  return apiFetch<AiUsageReport>(`/ai-usage?${search.toString()}`);
};

export interface LeaderboardResponse {
  metric: LeaderboardMetric;
  range: number;
  rows: LeaderboardRow[];
  yourRank: {
    rank: number | null;
    value: number | null;
    secondary: string | null;
    outOf: number;
    optedIn: boolean;
  };
}

export const getLeaderboard = (params: {
  metric?: LeaderboardMetric;
  range?: number;
  limit?: number;
}) => apiFetch<LeaderboardResponse>(`/metrics/leaderboard${qs(params)}`);

// ---------- skills (admin CRUD; list available to any auth user) ----------

export interface Skill {
  _id: string;
  title: string;
  minInterviews: number;
  maxInterviews: number;
  systemPrompt: string;
  createdBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface SkillInput {
  title: string;
  minInterviews: number;
  maxInterviews: number;
  systemPrompt: string;
}

export const listSkills = () => apiFetch<{ skills: Skill[] }>('/skills');

export const createSkill = (body: SkillInput) => postJSON<Skill>('/skills', body);

export const updateSkill = (id: string, body: Partial<SkillInput>) =>
  apiFetch<Skill>(`/skills/${id}`, { method: 'PATCH', body: JSON.stringify(body) });

export const deleteSkill = (id: string) => del<{ ok: boolean }>(`/skills/${id}`);

// ---------- global prompt (admin edits; any auth user reads) ----------

export interface GlobalPrompt {
  _id: string;
  key: string;
  systemPrompt: string;
  createdAt?: string;
  updatedAt?: string;
}

export const getGlobalPrompt = () => apiFetch<GlobalPrompt>('/global-prompt');

export const updateGlobalPrompt = (systemPrompt: string) =>
  putJSON<GlobalPrompt>('/global-prompt', { systemPrompt });

// ---------- AI review runs ----------

export interface AiReviewRun {
  _id: string;
  interviewIds: string[];
  skillId?: string | null;
  customPrompt?: string | null;
  output: string;
  model: string;
  promptTokens: number;
  completionTokens: number;
  ranBy: string;
  createdAt?: string;
  updatedAt?: string;
}

export const listAiReviewRuns = (limit = 50) =>
  apiFetch<{ runs: AiReviewRun[] }>(`/ai-review/runs${qs({ limit })}`);

export const getAiReviewRun = (id: string) =>
  apiFetch<AiReviewRun>(`/ai-review/runs/${id}`);

// ---------- AI review SSE stream ----------

export interface StreamAiReviewOpts {
  interviewIds: string[];
  skillId?: string;
  customPrompt?: string;
  onDelta: (text: string) => void;
  onDone: (runId: string) => void;
  onError: (err: { message: string; status?: number }) => void;
}

/**
 * Open an SSE connection to /ai-review/stream. Token is passed via query
 * string because the browser EventSource API cannot set Authorization headers.
 * Returns the EventSource so callers can `.close()` it on unmount/abort.
 */
export function streamAiReview(opts: StreamAiReviewOpts): EventSource {
  const token = getToken();
  if (!token) {
    opts.onError({ message: 'Not authenticated' });
    // Return a closed EventSource-like stub so the caller's close() is safe.
    return new EventSource('about:blank');
  }
  const params = new URLSearchParams();
  for (const id of opts.interviewIds) params.append('interviewIds', id);
  if (opts.skillId) params.set('skillId', opts.skillId);
  if (opts.customPrompt) params.set('customPrompt', opts.customPrompt);
  params.set('token', token);

  const es = new EventSource(`${BASE_URL}/ai-review/stream?${params.toString()}`);

  es.onmessage = (ev) => {
    try {
      const payload = JSON.parse(ev.data);
      if (typeof payload.delta === 'string') opts.onDelta(payload.delta);
    } catch {
      // ignore non-JSON keepalives
    }
  };
  es.addEventListener('done', (ev) => {
    try {
      const payload = JSON.parse((ev as MessageEvent).data);
      opts.onDone(payload.runId);
    } catch {
      opts.onDone('');
    } finally {
      es.close();
    }
  });
  es.addEventListener('error', (ev) => {
    try {
      const payload = JSON.parse((ev as MessageEvent).data);
      opts.onError({ message: payload.message || 'Stream error' });
    } catch {
      // EventSource fires a generic error event without data on connection drop;
      // surface a message and close to disable auto-reconnect.
      opts.onError({ message: 'Connection lost' });
    } finally {
      es.close();
    }
  });

  return es;
}

// ---------- resume ----------

export interface ResumeApplication {
  _id: string;
  userId: string;
  accountId: string;
  companyName: string;
  jobDescription: string;
  s3Key?: string | null;
  s3Url?: string | null;
  createdAt: string;
}

export interface ScreeningPair {
  question: string;
  answer: string;
}

export type LlmProvider = 'free' | 'openai' | 'anthropic';
export type ModelTask = 'resume' | 'cover_letter' | 'screening' | 'judge';
export type ModelTier = 'budget' | 'balanced' | 'premium';

export interface ModelProviderInfo {
  id: LlmProvider;
  label: string;
}

/** One selectable model from GET /resume/models (only models the server can run right now). */
export interface ModelOption {
  id: string;
  label: string;
  provider: LlmProvider;
  tier: ModelTier;
  bestFor: string;
  /** Typical cost of one run in USD; null when the price is unknown. */
  estCostUsd: number | null;
  isDefault: boolean;
  /** First suggestion for its provider and task. */
  recommended: boolean;
  /** Short label such as "Best value", "Max quality", "Older generation". */
  tag: string;
}

/** Sizes the backend enforces (its settings): the longest resume prompt. */
export const getResumeLimits = () => apiFetch<{ promptMaxChars: number }>('/resume/limits');

export interface ModelList {
  task: ModelTask;
  defaultId: string | null;
  providers: ModelProviderInfo[];
  models: ModelOption[];
}

export function listResumeModels(task: ModelTask) {
  return apiFetch<ModelList>(`/resume/models${qs({ task })}`);
}

/** The cheap resume models Job Applies tailors with (the server rejects others there). */
export const listJobAppliesResumeModels = () => apiFetch<ModelList>('/job-applies/resume-models');

export interface CoverLetterVersion {
  text: string;
  provider: string;
  model: string;
  createdAt: string;
}

export interface CoverLetterRegenResult {
  coverLetterText: string;
  coverLetterLlmProvider: LlmProvider | null;
  coverLetterLlmModel: string | null;
  coverLetterLlmFallbackUsed: boolean | null;
  coverLetterLlmFallbackReason: string | null;
  estimatedCostUsd: number | null;
  coverLetterHistory: CoverLetterVersion[];
}

/** Writes the job's cover letter again: up to four sequential model calls of up to 5 minutes each,
 *  so the timeout is generous. The server finishes and saves even if the client gives up first. */
export function regenerateCoverLetter(jobId: string, body: { model?: string; hook?: string }) {
  return postJSON<CoverLetterRegenResult>(`/resume/jobs/${jobId}/cover-letter`, body, { timeoutMs: 600_000 });
}

export function generateScreeningAnswers(body: {
  accountId: string;
  jobDescription?: string;
  questions: string[];
  model?: string;
}) {
  return postJSON<{ pairs: ScreeningPair[] }>('/resume/screening-answers', body);
}

export function listResumeHistory(accountId?: string) {
  return apiFetch<{ applications: ResumeApplication[] }>(
    `/resume/history${qs({ accountId })}`
  );
}

// ---------- async resume jobs ----------

export type ResumeJobStatus = 'queued' | 'in_progress' | 'completed' | 'failed';
export type ResumeJobStep =
  | 'queued'
  | 'generating_resume'
  | 'rendering_pdf'
  | 'uploading'
  | 'generating_answers'
  | 'done';

export interface ResumeJob {
  _id: string;
  /** Where it was queued from; Job Applies tailoring is tagged and not auto-downloaded. */
  source?: 'generator' | 'job_applies';
  /** Job Applies: the job row and run it was tailored for (run fields null once the run expired). */
  jobApplyRowId?: string | null;
  jobApplyRunId?: string | null;
  jobApplyRunName?: string | null;
  /** Tailored on the Jobs page: the day it belongs to (no Auto apply run link then). */
  jobsDay?: string | null;
  userId: string;
  accountId: string;
  profileName: string;
  companyName: string;
  jobUrl?: string | null;
  status: ResumeJobStatus;
  step: ResumeJobStep;
  pdfFilename?: string | null;
  s3Url?: string | null;
  errorMessage?: string | null;
  executionMs?: number | null;
  hasPdf?: boolean;
  screeningQuestions: string[];
  screeningPairs: ScreeningPair[];
  jobDescription?: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  reasoningTokens?: number | null;
  resumeLlmProvider?: LlmProvider | null;
  resumeLlmModel?: string | null;
  resumeLlmFallbackUsed?: boolean | null;
  resumeLlmFallbackReason?: string | null;
  screeningLlmProvider?: LlmProvider | null;
  screeningLlmModel?: string | null;
  screeningLlmFallbackUsed?: boolean | null;
  screeningLlmFallbackReason?: string | null;
  matchSnippet?: string;
  /** Job Applies: the score shown beside it there (this resume vs its job); null for others or until scored. */
  matchScore?: JobApplyTailoredMatch | null;
  /** Job Applies fixed-resume fork: the profile's uploaded resume (this id) copied for the job; not a generation. */
  fixedFrom?: string | null;
  coverLetterText?: string | null;
  coverLetterLlmProvider?: LlmProvider | null;
  coverLetterLlmModel?: string | null;
  coverLetterLlmFallbackUsed?: boolean | null;
  coverLetterLlmFallbackReason?: string | null;
  coverLetterHistory?: CoverLetterVersion[];
  coverLetterHook?: string | null;
  resumeModelId?: string | null;
  coverLetterModelId?: string | null;
  screeningModelId?: string | null;
  /** Running total of model spend for this job; null when no priced model ran. */
  estimatedCostUsd?: number | null;
  createdAt?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export function enqueueResumeJob(body: {
  accountId: string;
  company: string;
  jobDescription: string;
  jobUrl?: string;
  questions?: string[];
  promptBody?: string;
  generateCoverLetter?: boolean;
  /** Catalog ids from listResumeModels; omit to let the server choose. */
  resumeModel?: string;
  coverLetterModel?: string;
  screeningModel?: string;
  coverLetterHook?: string;
  /** The profile's resume unit to generate with; omitted = its default unit. */
  promptId?: string;
}) {
  return postJSON<{ jobId: string; status: ResumeJobStatus }>('/resume/generate', body);
}

export function listResumeJobs(params?: {
  /** Only resumes not tied to a Jobs-page run. */
  older?: boolean;
  accountId?: string;
  company?: string;
  q?: string;
  page?: number;
  limit?: number;
}) {
  return apiFetch<{ jobs: ResumeJob[]; pagination: Pagination }>(
    `/resume/jobs${qs(params)}`
  );
}

export function getResumeJob(id: string) {
  return apiFetch<ResumeJob>(`/resume/jobs/${id}`);
}

/** A resume an interview links to answers 409 naming the interview(s) unless `force`. */
export function deleteResumeJob(id: string, force = false) {
  return del<{ ok: boolean }>(`/resume/jobs/${id}${force ? '?force=true' : ''}`);
}

export function retryResumeJob(id: string) {
  return postJSON<{ jobId: string; status: ResumeJobStatus }>(`/resume/jobs/${id}/retry`, {});
}

function _sanitizeFolderPath(path: string): string {
  // Preserve '/' as a folder separator. Sanitize each segment for FS-unsafe
  // chars. Drop empty segments. Fallback to 'company' if everything strips out.
  const segs = (path || '')
    .split('/')
    .map((s) => s.replace(/[\\\x00-\x1f<>:"|?*]+/g, '_').trim().replace(/^[. ]+|[. ]+$/g, ''))
    .filter(Boolean);
  return segs.length ? segs.join('/') : 'company';
}

/** `X-Folder` arrives percent-encoded (headers are Latin-1, company names aren't); a bad escape is kept as sent. */
function _folderFromHeader(res: Response): string | null {
  const raw = res.headers.get('X-Folder');
  if (!raw) return null;
  try { return decodeURIComponent(raw); } catch { return raw; }
}

function _filenameFromCD(cd: string | null, fallback: string): string {
  if (!cd) return fallback;
  // Prefer the RFC 5987 `filename*=UTF-8''...` (the real name) over the plain-ASCII `filename=` fallback.
  const star = /filename\*=UTF-8''([^;]+)/i.exec(cd);
  if (star) {
    try { return decodeURIComponent(star[1].trim()); } catch { /* fall through */ }
  }
  const m = /filename="?([^";]+)"?/i.exec(cd);
  return m?.[1] || fallback;
}

function _saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** Single-job download.
 *  - File System Access API (Chromium): writes `<picked-dir>/<company>/Resume.pdf` directly to disk.
 *  - Fallback (Firefox/Safari): backend returns a ZIP containing `<company>/Resume.pdf`. */
export async function downloadResumeJob(job: ResumeJob): Promise<void> {
  const token = getToken();
  const baseHeaders: Record<string, string> = {};
  if (token) baseHeaders.Authorization = `Bearer ${token}`;

  // FSA path — only if the browser supports it AND the user grants a dir.
  const fsa = await import('../lib/downloadDir');
  if (fsa.isFsaSupported()) {
    const dir = await fsa.getDownloadDir();
    if (!dir && fsa.lastPickError() === 'blocked') {
      throw new Error("Chrome blocked that folder (system files protected). Pick a normal folder — e.g. Documents/Resumes — and try again.");
    }
    if (!dir && fsa.lastPickError() === 'dead') {
      throw new Error("That folder no longer exists on disk. Pick a different folder and try again.");
    }
    if (dir) {
      const res = await fetch(`${BASE_URL}/resume/jobs/${job._id}/download?format=pdf`, { headers: baseHeaders, cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const folder = _sanitizeFolderPath(_folderFromHeader(res) || `${job.profileName || 'profile'}/${job.companyName || 'company'}`);
      const blob = await res.blob();
      try {
        await fsa.writeToFolder(dir, folder, 'Resume.pdf', blob);
      } catch (err) {
        if (!fsa.isStaleHandleError(err)) throw err;
        fsa.resetDownloadDir();
        const fresh = await fsa.getDownloadDir();
        if (!fresh) throw new Error('Pick a folder to save to and try again.');
        await fsa.writeToFolder(fresh, folder, 'Resume.pdf', blob);
      }
      return;
    }
  }

  // Fallback — server-built zip.
  const res = await fetch(`${BASE_URL}/resume/jobs/${job._id}/download`, { headers: baseHeaders, cache: 'no-store' });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      message = data.error || data.detail || message;
    } catch { /* ignore */ }
    throw new Error(message);
  }
  const blob = await res.blob();
  const filename = _filenameFromCD(res.headers.get('Content-Disposition'), `${job.companyName || 'resume'}.zip`);
  _saveBlob(blob, filename);
}

/** Bulk download.
 *  - FSA: writes each `<picked-dir>/<company>/Resume.pdf` straight to disk
 *    (no zip). Fetches per-job PDF bytes in parallel (cap 5 concurrent).
 *  - Fallback: backend builds one ZIP with all folders inside. */
export async function bulkDownloadResumeJobs(jobIds: string[]): Promise<void> {
  if (!jobIds.length) return;
  const token = getToken();
  const baseHeaders: Record<string, string> = {};
  if (token) baseHeaders.Authorization = `Bearer ${token}`;

  const fsa = await import('../lib/downloadDir');
  if (fsa.isFsaSupported()) {
    const dir = await fsa.getDownloadDir();
    if (!dir && fsa.lastPickError() === 'blocked') {
      throw new Error("Chrome blocked that folder (system files protected). Pick a normal folder — e.g. Documents/Resumes — and try again.");
    }
    if (!dir && fsa.lastPickError() === 'dead') {
      throw new Error("That folder no longer exists on disk. Pick a different folder and try again.");
    }
    if (dir) {
      // Modest concurrency — large bulks shouldn't stampede the backend.
      // currentDir is captured in closure + swapped if a stale-handle error
      // surfaces mid-bulk; one re-prompt covers all workers via shared ref.
      let currentDir: typeof dir | null = dir;
      let recoveryPromise: Promise<typeof dir | null> | null = null;
      const recoverDir = async () => {
        if (!recoveryPromise) {
          recoveryPromise = (async () => {
            fsa.resetDownloadDir();
            const fresh = await fsa.getDownloadDir();
            currentDir = fresh;
            return fresh;
          })();
        }
        return recoveryPromise;
      };
      const queue = [...jobIds];
      const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
        while (queue.length) {
          const id = queue.shift();
          if (!id) break;
          const res = await fetch(`${BASE_URL}/resume/jobs/${id}/download?format=pdf`, { headers: baseHeaders, cache: 'no-store' });
          if (!res.ok) continue;
          const folder = _sanitizeFolderPath(_folderFromHeader(res) || 'company');
          const blob = await res.blob();
          try {
            if (!currentDir) break;
            await fsa.writeToFolder(currentDir, folder, 'Resume.pdf', blob);
          } catch (err) {
            if (!fsa.isStaleHandleError(err)) throw err;
            const fresh = await recoverDir();
            if (!fresh) break;
            await fsa.writeToFolder(fresh, folder, 'Resume.pdf', blob);
          }
        }
      });
      await Promise.all(workers);
      return;
    }
  }

  // Fallback — one big zip.
  const res = await fetch(`${BASE_URL}/resume/jobs/bulk-download`, {
    method: 'POST',
    cache: 'no-store',
    headers: { ...baseHeaders, 'Content-Type': 'application/json' },
    body: JSON.stringify({ jobIds }),
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    try { const data = await res.json(); message = data.error || data.detail || message; } catch { /* ignore */ }
    throw new Error(message);
  }
  const blob = await res.blob();
  const filename = _filenameFromCD(res.headers.get('Content-Disposition'), 'resumes.zip');
  _saveBlob(blob, filename);
}

// ---------- resume prompt evaluator ----------

export type EvalRole = 'fullstack' | 'frontend' | 'backend' | 'ai' | 'ml' | 'llm' | 'data' | 'test' | 'senior_swe' | 'staff_swe';
export const EVAL_ROLES: EvalRole[] = ['fullstack', 'frontend', 'backend', 'ai', 'ml', 'llm', 'data', 'test', 'senior_swe', 'staff_swe'];

/** A sample posting in the shared library; seeds carry a `seedKey`. */
export interface EvalJobDescription {
  _id: string;
  role: EvalRole;
  title: string;
  company: string;
  text: string;
  seedKey?: string | null;
  createdBy?: string | null;
  archived: boolean;
  archivedAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface JudgeVerdict {
  /** 0-100 fit for the posting; location and work authorization are ignored by the judge. */
  matchScore: number;
  /** 0-100: reads like a real engineer's own resume. */
  believabilityScore: number;
  matchNotes: string[];
  believabilityNotes: string[];
  missingRequirements: string[];
  redFlags: string[];
  strengths: string[];
  summary: string;
  /** Rules judge only: the parts behind each score. */
  matchParts?: ScorePart[];
  believabilityParts?: ScorePart[];
}

/** One part of a rules-judge score: 0-100 on its own, `weight` points of the total. */
export interface ScorePart {
  key: string;
  label: string;
  score: number;
  weight: number;
  detail: string;
}

/** `llm` asks a judge model per resume; `rules` scores the way Job Applies does, with one cached JD reading. */
export type JudgeMode = 'llm' | 'rules';

/** `single`: one resume unit on every JD. `profile`: each JD gets the unit Job Applies would pick, or an override. */
export type PromptMode = 'single' | 'profile';
/** How a row's unit was chosen: by the Job Applies routing, by hand, or the run's one unit. */
export type UnitPick = 'auto' | 'manual' | 'single';

/** A resume unit as a run used it. `body` (the prompt text the run froze) is left out of the runs list. */
export interface EvalUnit {
  id: string;
  name: string;
  roles: string[];
  body?: string;
  templateName: string;
  /** The run's prompt differs from the unit's saved prompt. */
  edited: boolean;
}

/** A profile's unit as the eval form lists it. */
export interface EvalRouteUnit {
  id: string;
  name: string;
  roles: PromptRole[];
  body: string;
  templateName: string;
  hasTemplate: boolean;
}

export interface EvalRoute {
  jdId: string;
  unitId: string;
  unitName: string;
  pick: Exclude<UnitPick, 'single'>;
  reason: string;
}

export type PromptEvalRowStatus = 'pending' | 'generating' | 'judging' | 'done' | 'failed';
export type PromptEvalRunStatus = 'running' | 'done' | 'failed' | 'stopped';
export type PromptEvalPromptSource = 'custom' | 'profile' | 'global' | 'none';

export interface PromptEvalRow {
  jdId: string;
  role: EvalRole;
  jdTitle: string;
  jdCompany: string;
  /** The resume unit that generated this row; missing on runs from before units. */
  unitId?: string | null;
  unitName?: string | null;
  unitPick?: UnitPick | null;
  unitReason?: string | null;
  status: PromptEvalRowStatus;
  error?: string | null;
  genModelId?: string | null;
  genProvider?: LlmProvider | null;
  genModel?: string | null;
  genFallbackUsed: boolean;
  /** The resume came from a cache (Redis or Mongo): identical prompt + JD + model, no model call. */
  genCached: boolean;
  genInputTokens?: number | null;
  genOutputTokens?: number | null;
  genCostUsd?: number | null;
  judgeModelId?: string | null;
  judgeProvider?: LlmProvider | null;
  judgeModel?: string | null;
  judgeFallbackUsed: boolean;
  judgeCached: boolean;
  judgeInputTokens?: number | null;
  judgeOutputTokens?: number | null;
  judgeCostUsd?: number | null;
  /** Only on GET /runs/{id}; the list leaves these out. */
  resumeText?: string | null;
  resumeHtml?: string | null;
  verdict?: JudgeVerdict | null;
  durationMs?: number | null;
}

export interface PromptEvalRoleScore {
  match: number | null;
  believability: number | null;
  n: number;
}

export interface PromptEvalRun {
  _id: string;
  userId: string;
  accountId: string;
  accountName: string;
  label?: string | null;
  /** The custom prompt text the run actually used (snapshot). */
  promptBody: string;
  promptSource: PromptEvalPromptSource;
  resumeModelId?: string | null;
  judgeModelId?: string | null;
  /** Missing on runs made before the rules judge existed. */
  judgeMode?: JudgeMode;
  /** Missing on runs made before resume units: read as `single` on the default unit. */
  promptMode?: PromptMode;
  units?: EvalUnit[];
  /** JD id -> unit id picked by hand. */
  unitOverrides?: Record<string, string>;
  status: PromptEvalRunStatus;
  error?: string | null;
  startedAt: string;
  finishedAt?: string | null;
  durationMs?: number | null;
  rows: PromptEvalRow[];
  counts: { total: number; done: number; failed: number };
  avgMatch?: number | null;
  avgBelievability?: number | null;
  roleScores: Partial<Record<EvalRole, PromptEvalRoleScore>>;
  /** By unit id. */
  unitScores?: Record<string, PromptEvalRoleScore>;
  totalCostUsd: number;
  cachedRows: number;
  cachedJudgeRows: number;
  createdAt: string;
  updatedAt: string;
}

export const listEvalJds = (params?: { role?: EvalRole; includeArchived?: boolean }) =>
  apiFetch<{ roles: EvalRole[]; jds: EvalJobDescription[] }>(`/resume/eval/jds${qs(params)}`);

export const createEvalJd = (body: { role: EvalRole; title: string; company: string; text: string }) =>
  postJSON<EvalJobDescription>('/resume/eval/jds', body);

export const updateEvalJd = (id: string, body: Partial<{ role: EvalRole; title: string; company: string; text: string }>) =>
  putJSON<EvalJobDescription>(`/resume/eval/jds/${id}`, body);

export const archiveEvalJd = (id: string) => postJSON<EvalJobDescription>(`/resume/eval/jds/${id}/archive`, {});

export const unarchiveEvalJd = (id: string) => postJSON<EvalJobDescription>(`/resume/eval/jds/${id}/unarchive`, {});

/** Starts a run (202). `promptBody` undefined = the saved profile/global prompt; a string (even '') is used as is. */
export const createPromptEvalRun = (body: {
  accountId: string;
  promptBody?: string;
  resumeModel?: string;
  judgeModel?: string;
  judgeMode?: JudgeMode;
  promptMode?: PromptMode;
  /** Single mode: the unit to test; undefined = the default unit. */
  unitId?: string;
  /** Profile mode: prompt text per unit id for this run (missing = the saved prompt). */
  unitPrompts?: Record<string, string>;
  unitOverrides?: Record<string, string>;
  roles?: EvalRole[];
  jdIds?: string[];
  label?: string;
}) => postJSON<{ runId: string; status: PromptEvalRunStatus; jdCount: number }>('/resume/eval/runs', body);

/** Which unit each JD would get in a whole-profile run, and why. Keyword based: no model call, no cost. */
export const routeEvalJds = (body: { accountId: string; jdIds: string[]; overrides?: Record<string, string> }) =>
  postJSON<{ defaultUnitId: string; units: EvalRouteUnit[]; routes: EvalRoute[] }>('/resume/eval/route', body);

export const listPromptEvalRuns = (params?: { accountId?: string; page?: number; limit?: number }) =>
  apiFetch<{ runs: PromptEvalRun[]; pagination: Pagination }>(`/resume/eval/runs${qs(params)}`);

export const getPromptEvalRun = (id: string) => apiFetch<PromptEvalRun>(`/resume/eval/runs/${id}`);

export const deletePromptEvalRun = (id: string) => del<{ ok: boolean }>(`/resume/eval/runs/${id}`);

/**
 * Stop a running eval: rows that finished keep their scores, the rest are marked failed, and the run closes as
 * `stopped`. A run that is not running comes back unchanged (`status` tells which happened).
 */
export const stopPromptEvalRun = (id: string) => postJSON<PromptEvalRun>(`/resume/eval/runs/${id}/stop`, {});

// ---------- job applies ----------

export type JobApplyRunStatus = 'queued' | 'running' | 'screened' | 'done' | 'failed' | 'cancelled';
export type JobApplyRowStatus =
  | 'pending'
  | 'fetched'
  | 'extracted'
  | 'scored'
  | 'excluded'
  | 'fetch_failed'
  | 'llm_failed'
  | 'unassigned';
/** Where screening put a job: worth applying to (valid; scored) or why not. A 'check' job is scored once approved. */
export type JobApplyScreenBucket =
  | 'valid'
  | 'check'
  | 'closed'
  | 'not_fetched'
  | 'read_failed'
  | 'not_job'
  | 'clearance'
  | 'invalid_role'
  | 'onsite'
  | 'too_old'
  | 'other_location';
export type JobApplyView = 'all' | 'suggested' | 'excluded' | 'failed';
export type ScoreBand = 'strong' | 'good' | 'fair' | 'weak';

export interface JobApplyCounts {
  total: number;
  fetched: number;
  extracted: number;
  scored: number;
  excluded: number;
  failed: number;
}

export interface JobApplyProfile {
  accountId: string;
  name: string;
  country?: string | null;
  region?: string | null;
  /** The HTML template tailored resumes are written into; without one the profile can't be tailored. */
  hasTemplate?: boolean;
  templateName?: string | null;
  /** The profile's resume prompts (no text) and its default, for the Prompt column. */
  prompts?: JobApplyPromptOption[];
  defaultPromptId?: string | null;
}

/** A job role a resume prompt is written for. */
export type PromptRole = 'fullstack' | 'frontend' | 'backend' | 'devops' | 'data' | 'ml' | 'mobile' | 'qa';

/** A profile's resume unit: an HTML template, the prompt written for it, and the job roles it is meant for. */
export interface ResumePrompt {
  id: string;
  name: string;
  /** Job roles this unit is for; none = all roles (general). */
  roles: PromptRole[];
  /** Before units had several roles: read as `[role]`. */
  role?: PromptRole | null;
  body: string;
  /** The unit's HTML template; empty / null = none. */
  templateHtml?: string | null;
  templateName?: string | null;
  pageFormat?: string;
  updatedAt?: string;
  /** Last saved change; null for an older profile without saved units, absent from an older server. */
  editedAt?: string | null;
}

/** A profile's resume unit as Job Applies lists it (no prompt text or template HTML). */
export interface JobApplyPromptOption {
  id: string;
  name: string;
  roles: PromptRole[];
  role?: PromptRole | null;
  hasTemplate?: boolean;
  templateName?: string | null;
}

export interface JobApplyRunSummary {
  worth: number;
  closed: number;
  markets: { US: number; UKEU: number; LATAM: number };
  toApply: number;
  applied: number;
  tailoring: number;
}

export interface JobApplyRun {
  _id: string;
  /** Uploaded file name, or the Google Sheet's title. */
  fileName: string;
  /** Google Sheets link when the run came from one. */
  sourceUrl?: string | null;
  /** Scraper day (YYYY-MM-DD) when the run came from one. */
  sourceDay?: string | null;
  status: JobApplyRunStatus;
  /** 'screen': fetching and checking jobs (then waits at 'screened'); 'score': scoring the picked profiles. */
  phase: 'screen' | 'score';
  /** Location group key → profile ids its jobs are scored against; '*' = every group. */
  assignments: Record<string, string[]>;
  /** Created with profiles up front: scored right after screening, every group against every profile. */
  autoStart?: boolean;
  screenedAt?: string | null;
  threshold: number;
  maxAgeDays: number;
  counts: JobApplyCounts;
  suggested: number;
  /** Failed jobs a retry can help (closed jobs excluded). */
  retryable?: number;
  /** Only on GET /job-applies/runs: the numbers its card shows (per job); null when they couldn't be computed. */
  summary?: JobApplyRunSummary | null;
  createdAt: string;
  finishedAt?: string | null;
  error?: string | null;
  notes?: string[];
  /** When this run's results are deleted (7 days after upload). Applied history is kept permanently. */
  expiresAt?: string | null;
  /** Only on GET /job-applies/runs/{id}: resumes marked applied in this run. */
  appliedInRun?: number;
  /** Only when requested with appliedSince: applications since that moment (e.g. local midnight). */
  appliedSince?: number;
  /** Only on GET /job-applies/runs/{id}: suggested jobs with at least one application still to go. */
  toApply?: number;
  /** Only on GET /job-applies/runs/{id}: applications (job × profile) by state, and what's left per profile. */
  applications?: JobApplyApplicationCounts;
  /** Only on GET /job-applies/runs/{id}: jobs in the Excluded tab (failed a check, or no profile can take them). */
  excludedCount?: number;
  /** Only on GET /job-applies/runs/{id}: this run's tailored resumes by status. */
  tailoring?: { queued: number; inProgress: number; ready: number; failed: number };
  selection: { accountId: string; resumeIds: string[] }[];
  /** Only on GET /job-applies/runs/{id}. */
  profiles?: JobApplyProfile[];
  /** Only on GET /job-applies/runs/{id}: each selected resume with its parse-health badge. */
  resumes?: JobApplyResumeHealth[];
}

export type JobApplyApplicationState = 'applied' | 'ready' | 'tailoring' | 'needsResume';

/** One profile applying to one job. */
export interface JobApplyApplication {
  accountId: string;
  state: JobApplyApplicationState;
}

export interface JobApplyApplicationCounts {
  /** Jobs with at least one application to go. */
  jobs: number;
  /** Applications not applied yet (ready + tailoring + needsResume). */
  toGo: number;
  /** Applications with a resume to send that aren't in your saved sheet yet. */
  toExport?: number;
  /** Applications with a resume to send already in a sheet: they can still be exported to another sheet. */
  exportedReady?: number;
  /** Applications to go whose uploaded resume scores at or above the minimum score: no tailoring needed. */
  noTailorNeeded?: number;
  /** Applications to go with no uploaded resume, or only ones below the minimum score: they need a tailored one. */
  tailorNeeded?: number;
  applied: number;
  /** Has a resume to apply with: the tailored one when done, else an uploaded one at or above the minimum score. */
  ready: number;
  /** Ready applications sending a template resume at or above the minimum score. */
  readyTemplate?: number;
  /** Ready applications sending a tailored resume. */
  readyTailored?: number;
  tailoring: number;
  needsResume: number;
  byProfile: { accountId: string; name: string; toGo: number; ready: number }[];
}

export interface JobApplyResumeHealth {
  accountId: string;
  resumeId: string;
  filename: string;
  health: { score: number; issues: string[] };
  /** The original file is stored (S3) and can be downloaded. */
  hasFile?: boolean;
}

/** The file applied with: an uploaded resume (resumeId) or the job's tailored resume (tailoredJobId). */
export interface JobApplyAppliedMark {
  accountId: string;
  resumeId?: string | null;
  tailoredJobId?: string | null;
  at: string | null;
}

export interface JobApplyTailored {
  jobId: string;
  accountId: string;
  status: ResumeJobStatus;
  step: ResumeJobStep;
  hasPdf: boolean;
  error?: string | null;
  /** The tailored resume scored against this job, the way uploaded resumes are; null until scored. */
  match?: JobApplyTailoredMatch | null;
  /** This profile's best uploaded resume on this job (even below the threshold), to compare with. */
  uploadedScore?: number | null;
  /** The resume unit (prompt) and HTML template it was tailored with. */
  promptName?: string | null;
  templateName?: string | null;
  /** A fixed-resume fork: the best uploaded resume (this id), copied for the job instead of tailoring. */
  fixedFrom?: string | null;
}

export interface JobApplyTailoredMatch {
  total: number;
  band: ScoreBand;
  knockouts: string[];
  /** The job's terms the resume doesn't show, heaviest first. */
  missing: string[];
}

export interface JobApplyPreviousApplication {
  appliedAt: string | null;
  profileName: string;
  filename: string;
  accountId?: string | null;
}

export type JobApplyAppliedFilter = 'any' | 'yes' | 'no';

export interface JobApplyGate {
  name: string;
  result: 'pass' | 'fail' | 'unknown';
  reason: string;
}

export interface JobApplySuggestion {
  accountId: string;
  resumeId: string;
  filename: string;
  total: number;
  band: ScoreBand;
  knockouts: string[];
}

/** One uploaded resume's score on a job (every resume, not just each profile's best). */
export interface JobApplyResumeScore {
  accountId: string;
  resumeId: string;
  filename: string;
  total: number;
  band: ScoreBand;
}

export interface JobApplyRow {
  _id: string;
  rowIndex: number;
  url: string | null;
  title: string;
  company: string;
  /** Employee-count text from the company-size lookup (e.g. '51-200 employees'); null when unknown. */
  companySize?: string | null;
  companySizeMin?: number | null;
  status: JobApplyRowStatus;
  statusReason?: string | null;
  screen?: JobApplyScreenBucket | null;
  /** Normalised allowed locations, e.g. 'GB', 'EU+US', 'none'. */
  groupKey?: string | null;
  /** Candidate markets the job is open to: 'US', 'UKEU', 'LATAM'. */
  markets?: string[];
  forceInclude?: boolean;
  /** A person moved it out of Worth applying: it is in Invalid role (even if approved) and is not scored. */
  markedInvalid?: boolean;
  jdSource?: 'sheet' | 'ats_api' | 'html' | 'browser' | 'manual' | 'scraper' | null;
  /** false: read from the page's text only (no job-site API or posting data), so it needs a check. */
  jdStructured?: boolean | null;
  postedDate?: string | null;
  workMode?: 'remote' | 'hybrid' | 'onsite' | 'unknown' | null;
  allowedLocations: { kind: 'country' | 'region'; value: string }[];
  timezoneNote?: string | null;
  extractionSource?: 'llm' | 'rules' | 'cache' | 'human' | null;
  /** A person corrected this job's info (shared by everyone who uses the link). */
  humanEdited?: boolean;
  gates: JobApplyGate[];
  profileGates: { accountId: string; gates: JobApplyGate[] }[];
  topScore: number | null;
  suggestions: JobApplySuggestion[];
  /** Every uploaded resume's score, best first within each profile. */
  resumeScores?: JobApplyResumeScore[];
  /** Resumes marked applied for this job in this run. */
  appliedResumes: JobApplyAppliedMark[];
  /** Every application for this job is applied (or, with none, something was marked). */
  applied: boolean;
  /** One per profile this job is for (job × profile), with its state. */
  applications: JobApplyApplication[];
  /** Applications to this URL recorded in earlier runs. */
  previouslyApplied: JobApplyPreviousApplication[];
  /** Tailored resumes for this job, at most one per profile. */
  tailored: JobApplyTailored[];
  /** Profiles this job is open to (passes their location / work-authorization checks). */
  openProfiles: string[];
  /** Profiles whose row for this job is already in the exported Google Sheet. */
  exportedProfiles: string[];
  /** Profiles without uploaded resumes this job is open to (apply with a tailored resume). */
  tailorOnly: string[];
  /** The job's roles (strongest first, up to 3), read from its title and skills; `reason` explains them. */
  jobRole?: { roles: PromptRole[]; reason: string };
  /** Per profile: the suggested prompt for this job and the user's choice (null = none / no longer exists). */
  prompt?: Record<string, { suggestedId: string | null; chosenId: string | null }>;
}

export interface JobApplyComponent {
  score: number;
  weight: number;
  detail: string;
}

export interface JobApplyTermHit {
  term: string;
  tier: 'required' | 'core' | 'mentioned' | 'preferred' | 'context';
  weight: number;
  credit: number;
  match: 'exact' | 'variant' | 'fuzzy' | 'missing';
  where: 'recent' | 'skills' | 'old' | 'none';
}

export interface JobApplyResumeScore extends JobApplySuggestion {
  components: Record<string, JobApplyComponent>;
  terms: JobApplyTermHit[];
  uploadedAt?: string | null;
}

export interface JobApplyRowDetail extends JobApplyRow {
  scores: JobApplyResumeScore[];
  extraction: Record<string, unknown> | null;
  jdText: string | null;
  /** Who last corrected this job's URL; null when nobody did. */
  info: { editedBy: string; editedAt: string; /** false: this job was read before the correction (sync the run). */ applied: boolean } | null;
}

export interface JobApplyWorkAuth {
  restricted: boolean;
  /** ISO-2 codes the hire must be authorized to work in; empty with `restricted`: limited, countries not stated. */
  countries: string[];
  note?: string | null;
}

/** What a person corrected; only the fields sent change. null clears postedDate / workAuthorization / timezoneNote. */
export interface JobApplyInfoPatch {
  title?: string;
  company?: string;
  workMode?: 'remote' | 'hybrid' | 'onsite' | 'unknown';
  allowedLocations?: { kind: 'country' | 'region'; value: string }[];
  postedDate?: string | null;
  clearance?: 'required' | 'preferred' | 'none';
  workAuthorization?: JobApplyWorkAuth | null;
  timezoneNote?: string | null;
  jdText?: string;
}

/** The job sheet: an uploaded .xlsx/.csv, or a Google Sheets link shared as "Anyone with the link". */
/** A sheet to read (preview or run); /sheet-preview takes only these. */
export type JobSheetSource = { file: File } | { sheetUrl: string };
export type JobApplySource = JobSheetSource | { day: string };

/** What a run started from a scraper day took from it (`alreadyApplied`: left out, newest first, at most 200). */
export interface JobApplyFromDay {
  approved: number;
  withText: number;
  alreadyApplied: { url: string; company: string; title: string; appliedAt: string | null }[];
  alreadyAppliedCount: number;
}

/** Without `selection` the run checks the jobs and waits at 'screened' for profiles per location group. */
export const createJobApplyRun = (
  source: JobApplySource,
  opts: { maxAgeDays: number; selection?: { accountId: string; resumeIds: string[] }[]; threshold?: number },
) => {
  const form = new FormData();
  if ('file' in source) form.append('file', source.file);
  else if ('day' in source) form.append('day', source.day);
  else form.append('sheetUrl', source.sheetUrl);
  if (opts.selection) form.append('selection', JSON.stringify(opts.selection));
  if (opts.threshold !== undefined) form.append('threshold', String(opts.threshold));
  form.append('maxAgeDays', String(opts.maxAgeDays));
  return apiFetch<{ runId: string; status: JobApplyRunStatus; total: number; fromDay?: JobApplyFromDay }>('/job-applies/runs', {
    method: 'POST',
    body: form,
    timeoutMs: 120_000,
  });
};

export const listJobApplyRuns = () => apiFetch<{ runs: JobApplyRun[] }>('/job-applies/runs');

export const getJobApplyRun = (id: string, appliedSince?: string) =>
  apiFetch<JobApplyRun>(`/job-applies/runs/${id}${qs({ appliedSince })}`);

export const listJobApplyRows = (
  id: string,
  params: {
    view?: JobApplyView;
    applied?: JobApplyAppliedFilter;
    accountId?: string;
    minScore?: number;
    page?: number;
    limit?: number;
    screen?: JobApplyScreenBucket;
    /** Only companies with at most this many employees (50, 200, 1000, 5000); unknown sizes always pass. */
    maxEmployees?: number;
  } = {},
) => apiFetch<{ rows: JobApplyRow[]; pagination: Pagination }>(`/job-applies/runs/${id}/rows${qs(params)}`);

export const getJobApplyRow = (rowId: string) => apiFetch<JobApplyRowDetail>(`/job-applies/rows/${rowId}`);

/** Correct a job's parsed info and/or description. Saved for the URL, so everyone sees it. */
export const updateJobApplyRowInfo = (rowId: string, patch: JobApplyInfoPatch) =>
  apiFetch<JobApplyRowDetail>(`/job-applies/rows/${rowId}/info`, { method: 'PUT', body: JSON.stringify(patch) });

/** Change a job's link. A job from a scraper day gets the new link there too. */
export const updateJobApplyRowUrl = (rowId: string, url: string) =>
  apiFetch<JobApplyRowDetail>(`/job-applies/rows/${rowId}/url`, { method: 'PUT', body: JSON.stringify({ url }) });

/** Re-read the run's jobs whose link was corrected by someone after they were read (no fetch, no AI call). */
export const syncJobApplyRunInfo = (runId: string) => postJSON<{ updated: number }>(`/job-applies/runs/${runId}/sync-info`, {});

/** Drop the correction and read the job again with the AI (the run goes back to checking). */
export const resetJobApplyRowInfo = (rowId: string) => del<{ ok: boolean }>(`/job-applies/rows/${rowId}/info`);

export const updateJobApplyRun = (id: string, body: { threshold?: number; maxAgeDays?: number }) =>
  apiFetch<JobApplyRun>(`/job-applies/runs/${id}`, { method: 'PATCH', body: JSON.stringify(body) });

export interface JobApplyScreeningGroup {
  /** Candidate market: 'US', 'UKEU', 'LATAM', or 'none' (no stated location). */
  key: string;
  jobs: number;
  /** Profile ids whose country/region fits this group. */
  fits: string[];
}

export interface JobApplyScreeningProfile {
  id: string;
  name: string;
  country: string | null;
  region: string | null;
  resumes: number;
}

export interface JobApplyScreening {
  total: number;
  /** Jobs that will be scored: Worth applying (passed every check, or approved). */
  worth: number;
  /** Jobs that need a check: not scored until approved. */
  check: number;
  buckets: Record<JobApplyScreenBucket, number>;
  maxAgeDays: number;
  groups: JobApplyScreeningGroup[];
  /** Jobs open only to candidates outside the markets, per location group (counted, not scored). */
  others: { key: string; jobs: number }[];
  /** Each worthwhile job once, by the set of markets it's in ('none' = no stated location). */
  combos?: { markets: string[]; jobs: number }[];
  profiles: JobApplyScreeningProfile[];
}

export const getJobApplyScreening = (id: string) => apiFetch<JobApplyScreening>(`/job-applies/runs/${id}/screening`);

export const startJobApplyRun = (
  id: string,
  body: {
    assignments: Record<string, string[]>;
    selection: { accountId: string; resumeIds: string[] }[];
    threshold: number;
  },
) => postJSON<JobApplyRun>(`/job-applies/runs/${id}/start`, body);

/**
 * Approve a job (`include: true`) so it moves to Worth applying whatever the checks said, or undo the approval.
 * Only jobs that were read can be approved; the server answers 400 otherwise.
 */
export const setJobApplyRowInclude = (rowId: string, include: boolean) =>
  apiFetch<JobApplyRow>(`/job-applies/rows/${rowId}/include`, { method: 'PUT', body: JSON.stringify({ include }) });

/**
 * Move a Worth applying job to Invalid role (`invalid: true`), or back. Only before scoring starts, and only from
 * Worth applying; the server answers 409 / 400 otherwise. Shared per job link, like an approval.
 */
export const setJobApplyRowInvalid = (rowId: string, invalid: boolean) =>
  apiFetch<JobApplyRow>(`/job-applies/rows/${rowId}/invalid`, { method: 'PUT', body: JSON.stringify({ invalid }) });

/** Choose the resume prompt a profile tailors this job with; choosing the suggested one clears the choice. */
export const setJobApplyRowPrompt = (rowId: string, body: { accountId: string; promptId: string }) =>
  apiFetch<JobApplyRow>(`/job-applies/rows/${rowId}/prompt`, { method: 'PUT', body: JSON.stringify(body) });

export const cancelJobApplyRun = (id: string) => postJSON<JobApplyRun>(`/job-applies/runs/${id}/cancel`, {});

/** Remove the run's tailored resumes still waiting in the queue; ones already generating finish. */
export const cancelJobApplyTailoring = (id: string) =>
  postJSON<{ cancelled: number }>(`/job-applies/runs/${id}/cancel-tailoring`, {});

export const retryJobApplyRun = (id: string) => postJSON<{ reset: number }>(`/job-applies/runs/${id}/retry-failed`, {});

export const deleteJobApplyRun = (id: string) => del<{ ok: boolean }>(`/job-applies/runs/${id}`);

/** Mark or unmark one resume as applied for one job (also recorded in the permanent applied log). */
export const setJobApplyResumeApplied = (
  rowId: string,
  body: { accountId: string; resumeId?: string; tailoredJobId?: string; applied: boolean },
) =>
  apiFetch<{ _id: string; appliedResumes: JobApplyAppliedMark[] }>(`/job-applies/rows/${rowId}/applied`, {
    method: 'PUT',
    body: JSON.stringify(body),
  });

export interface JobApplyMarkRef {
  rowId: string;
  accountId: string;
  resumeId?: string;
  tailoredJobId?: string;
}

/**
 * Mark the top suggestion applied for the given jobs, or with `all` for every job still to apply to (all pages;
 * `accountId` limits it to that profile's best resume). Returns the marks made so they can be undone.
 */
export const markTopJobApplied = (runId: string, body: { rowIds?: string[]; all?: boolean; accountId?: string }) =>
  postJSON<{ marked: number; marks: JobApplyMarkRef[] }>(`/job-applies/runs/${runId}/mark-top-applied`, body);

/** Undo a bulk mark: removes exactly these marks. */
export const unmarkJobApplied = (runId: string, marks: JobApplyMarkRef[]) =>
  postJSON<{ unmarked: number }>(`/job-applies/runs/${runId}/unmark-applied`, { marks });

/** Queue a tailored resume for one job (default: the best-scoring profile). Blank models = server default. */
export const tailorJobApplyRow = (
  rowId: string,
  body: { accountId?: string; coverLetter?: boolean; resumeModel?: string; coverLetterModel?: string } = {},
) => postJSON<{ tailored: JobApplyTailored }>(`/job-applies/rows/${rowId}/tailor`, body);

/**
 * Queue a tailored resume for each job still to apply to (or only the `rowIds` given) × each chosen profile it's
 * open to (skipping ones that already have one), up to the daily cap. `dryRun` only returns the counts.
 */
export const tailorAllJobApplies = (
  runId: string,
  body: {
    accountIds?: string[];
    rowIds?: string[];
    coverLetter?: boolean;
    /** One of listJobAppliesResumeModels; omit for the server's default. */
    resumeModel?: string;
    coverLetterModel?: string;
    dryRun?: boolean;
    /** Company-size filter; the server applies it only when `rowIds` is absent. */
    maxEmployees?: number;
  } = {},
) =>
  postJSON<{ queued: number; skippedCap: number; skipped: number }>(`/job-applies/runs/${runId}/tailor-all`, body);

/** Download a generated (tailored) resume PDF by its generation job id. */
export async function downloadTailoredResume(jobId: string, filename: string, interviewId?: string): Promise<void> {
  const token = getToken();
  // no-store: a remade PDF (restore-pdf) must not be shadowed by a cached "missing" answer.
  const res = await fetch(`${BASE_URL}/resume/jobs/${jobId}/download?format=pdf${interviewId ? `&interviewId=${encodeURIComponent(interviewId)}` : ''}`, {
    cache: 'no-store',
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!res.ok) {
    let message = `HTTP ${res.status}`;
    let data: unknown = null;
    try { data = await res.json(); const d = data as { error?: string; detail?: string }; message = d.error || d.detail || message; } catch { /* ignore */ }
    // 410: the file is missing from storage (POST /resume/jobs/{id}/restore-pdf makes it again).
    throw new ApiError(res.status, data, message);
  }
  _saveBlob(await res.blob(), filename);
}

/** Makes a completed resume's missing PDF again: regenerated from its stored job description and prompt, or a fixed
 * resume copied again from the profile's file. Takes about a minute; download it afterwards. */
export const restoreResumePdf = (jobId: string) =>
  postJSON<{ jobId: string; kind: 'regenerated' | 'copied'; filename: string }>(`/resume/jobs/${jobId}/restore-pdf`, {});


/** A resume to download from Tailor & apply, and where it goes (`<Profile>/<Company>` + `Resume.pdf`). */
export type JobApplyDownloadFile =
  | { kind: 'tailored'; tailoredJobId: string; folder: string; filename: string }
  | { kind: 'uploaded'; rowId: string; accountId: string; resumeId: string; folder: string; filename: string };

export interface JobApplyDownloadRequest {
  /** Selected jobs: each profile's tailored resume when ready, else its highest template resume at or above the minimum. */
  rowIds?: string[];
  /** Only this profile's resumes on those jobs. */
  accountId?: string;
  /** rowId -> the profiles to take on that job (also selects the row). */
  rowProfiles?: Record<string, string[]>;
  /** Tailored resumes picked by hand. */
  tailoredJobIds?: string[];
  /** Exactly these files (a single download). */
  files?: ({ kind: 'tailored'; tailoredJobId: string } | { kind: 'uploaded'; rowId: string; accountId: string; resumeId: string })[];
}

/**
 * Download resumes from Tailor & apply the way the Resume page does: `<Profile>/<Company>/Resume.pdf` into a folder
 * the user picks (Chrome / Edge), else one zip with the same folders. Returns how many resumes were saved and how many
 * applications were skipped because they have no resume to send yet (below the minimum score, not tailored).
 */
export async function downloadJobApplyResumes(
  runId: string,
  body: JobApplyDownloadRequest,
): Promise<{ downloaded: number; skipped: number }> {
  return downloadJobApplyResumesAcross([{ runId, body }]);
}

/**
 * The same download for jobs of several runs into one folder. A `<Profile>/<Company>`
 * folder another run already uses gets " (2)"; without folder access each run is its own zip.
 */
export async function downloadJobApplyResumesAcross(
  parts: { runId: string; body: JobApplyDownloadRequest }[],
): Promise<{ downloaded: number; skipped: number }> {
  const plans = await Promise.all(parts.map((p) =>
    postJSON<{ files: JobApplyDownloadFile[]; skipped: number }>(`/job-applies/runs/${p.runId}/download-files`, p.body)));
  const taken = new Set<string>();
  const plan = {
    skipped: plans.reduce((n, p) => n + p.skipped, 0),
    files: plans.flatMap((p) => p.files.map((f) => {
      let folder = f.folder;
      for (let k = 2; taken.has(folder); k++) folder = `${f.folder} (${k})`;
      taken.add(folder);
      return { ...f, folder };
    })),
  };
  if (!plan.files.length) return { downloaded: 0, skipped: plan.skipped };
  const token = getToken();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};

  const fsa = await import('../lib/downloadDir');
  if (fsa.isFsaSupported()) {
    const dir = await fsa.getDownloadDir();
    if (!dir && fsa.lastPickError() === 'blocked') {
      throw new Error("Chrome blocked that folder (system files protected). Pick a normal folder — e.g. Documents/Resumes — and try again.");
    }
    if (!dir && fsa.lastPickError() === 'dead') {
      throw new Error("That folder no longer exists on disk. Pick a different folder and try again.");
    }
    if (dir) {
      // Same as the Resume page: a few at a time, and one re-prompt if the folder handle goes stale mid-way.
      let currentDir: typeof dir | null = dir;
      let recovery: Promise<typeof dir | null> | null = null;
      const recoverDir = () =>
        (recovery ??= (async () => {
          fsa.resetDownloadDir();
          currentDir = await fsa.getDownloadDir();
          return currentDir;
        })());
      let downloaded = 0;
      const queue = [...plan.files];
      const workers = Array.from({ length: Math.min(5, queue.length) }, async () => {
        for (let f = queue.shift(); f; f = queue.shift()) {
          const url =
            f.kind === 'tailored'
              ? `${BASE_URL}/resume/jobs/${f.tailoredJobId}/download?format=pdf`
              : `${BASE_URL}/job-applies/rows/${f.rowId}/resume-file?${new URLSearchParams({ accountId: f.accountId, resumeId: f.resumeId })}`;
          const res = await fetch(url, { headers, cache: 'no-store' });
          if (!res.ok) continue;
          const blob = await res.blob();
          const folder = _sanitizeFolderPath(f.folder);
          try {
            if (!currentDir) break;
            await fsa.writeToFolder(currentDir, folder, f.filename, blob);
          } catch (err) {
            if (!fsa.isStaleHandleError(err)) throw err;
            const fresh = await recoverDir();
            if (!fresh) break;
            await fsa.writeToFolder(fresh, folder, f.filename, blob);
          }
          downloaded += 1;
        }
      });
      await Promise.all(workers);
      return { downloaded, skipped: plan.skipped };
    }
  }

  // Fallback: one zip with the same folders (per run).
  for (const [i, { runId, body }] of parts.entries()) {
    if (!plans[i].files.length) continue;
    const res = await fetch(`${BASE_URL}/job-applies/runs/${runId}/download-zip`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      let message = `HTTP ${res.status}`;
      try { const data = await res.json(); message = data.error || data.detail || message; } catch { /* ignore */ }
      throw new Error(message);
    }
    _saveBlob(await res.blob(), _filenameFromCD(res.headers.get('Content-Disposition'), 'resumes.zip'));
  }
  return { downloaded: plan.files.length, skipped: plan.skipped };
}

export interface JobSheetPreview {
  title: string;
  /** Unique jobs (links after cleaning and de-duplication). */
  total: number;
  withDescription: number;
  urlOnly: number;
  /** Links found in the sheet, before de-duplication. */
  links?: number;
  duplicates?: number;
  /** Links whose URL was cleaned (tracking params, apply pages…). */
  cleaned?: number;
  /** Link-only jobs on sites that block automated access (LinkedIn, Indeed, Glassdoor…). */
  blocked?: number;
}

/** Read a job sheet (link or file) without starting a run: job counts, or a 400 explaining the problem. */
export const previewJobSheet = (source: JobSheetSource) => {
  const form = new FormData();
  if ('file' in source) form.append('file', source.file);
  else form.append('sheetUrl', source.sheetUrl);
  return apiFetch<JobSheetPreview>('/job-applies/sheet-preview', { method: 'POST', body: form, timeoutMs: 60_000 });
};

export interface JobApplyExportResult {
  /** Rows that would be / were added: applications with a resume to send. */
  ready: number;
  /** Of those rows: sending a template resume at or above the minimum score / a tailored resume. */
  readyTemplate?: number;
  readyTailored?: number;
  added: number;
  /** Applications waiting for their tailored resume: a later export adds them. */
  waiting: number;
  /** Of those: nothing tailored yet (no template at or above the minimum score) / being tailored now. */
  needsTailoring?: number;
  tailoring?: number;
  alreadyExported: number;
  /** Matching uploaded resumes whose original PDF isn't stored (no link possible). */
  noFile: number;
  sheetTitle: string;
  tab: string;
  sheetUrl: string;
  serviceAccount: string | null;
}

export interface JobApplyChecksExport {
  tab: string;
  jobs: number;
  sheetTitle: string;
  sheetUrl: string;
  serviceAccount: string | null;
}

/**
 * Write every job in the run with what the checks found to the run's own "Checks · …" tab of the shared Google
 * Sheet (replacing what an earlier export wrote there). Available once the jobs are checked; `dryRun` only counts.
 */
export const exportJobApplyChecks = (runId: string, body: { sheetUrl?: string; dryRun?: boolean } = {}) =>
  postJSON<JobApplyChecksExport>(`/job-applies/runs/${runId}/export-checks`, body, { timeoutMs: 120_000 });

/**
 * Append the run's applications with a resume to send (one row per job × profile: Profile, Company Name, Job Title,
 * Job URL, Download Resume, Match Score, Band) to today's "Apply · <date>" tab of the shared Google Sheet. Without `sheetUrl` the last one
 * used is reused; `dryRun` only counts and checks access.
 */
export interface JobApplyExportScope {
  /** rowId -> the profiles to export on that job; only these jobs are exported, whatever their view. */
  rowProfiles?: Record<string, string[]>;
  /** Re-export what was applied (only applied profiles) instead of what is still to apply. */
  appliedOnly?: boolean;
}

export const exportJobApplySheet = (runId: string, body: { sheetUrl?: string; dryRun?: boolean } & JobApplyExportScope = {}) =>
  postJSON<JobApplyExportResult>(`/job-applies/runs/${runId}/export-sheet`, body, { timeoutMs: 120_000 });

// ---------- bidders ----------

export interface Bidder {
  _id: string;
  name: string;
  country: string | null;
  profileId: string | null;
  profileName: string | null;
  rate: number;
  screenshotFolderUrl: string;
  folder: string | null;
  status: 'invited' | 'active' | 'archived';
  username: string | null;
  inviteExpiresAt: string | null;
  registeredAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export type BidderInput = Pick<Bidder, 'name' | 'country' | 'profileId' | 'rate'>;

export interface BidderInvite {
  code: string;
  expiresAt: string;
}

export interface BidderLiveCount {
  today: number | null;
  week: number | null;
  error: string | null;
}

export interface BidReport {
  kind: 'daily' | 'weekly';
  periodKey: string;
  periodStart: string;
  periodEnd: string;
  count: number | null;
  rate: number;
  amount: number | null;
  /** Bid-record days only; null for days still counted by Backblaze folders. */
  pending?: number | null;
  rejected?: number | null;
  error: string | null;
}

export const listBidders = (archived = false) =>
  apiFetch<{ bidders: Bidder[] }>(`/bidders${qs({ archived })}`);

export const createBidder = (body: BidderInput) =>
  postJSON<{ bidder: Bidder; invite: BidderInvite }>('/bidders', body);

export const newBidderInvite = (id: string) => postJSON<BidderInvite>(`/bidders/${id}/invite`, {});

export const resetBidderLogin = (id: string) => postJSON<BidderInvite>(`/bidders/${id}/reset-login`, {});

export const updateBidder = (id: string, body: BidderInput) => putJSON<Bidder>(`/bidders/${id}`, body);

export const archiveBidder = (id: string) => del<null>(`/bidders/${id}`);

/** Undo an archive. A registered bidder signs in to the extension again; an unregistered one needs a new code. */
export const restoreBidder = (id: string) => postJSON<Bidder>(`/bidders/${id}/restore`, {});

export const bidderLiveCounts = () => apiFetch<Record<string, BidderLiveCount>>('/bidders/live-counts');

export const bidderReports = (id: string, kind: 'daily' | 'weekly', limit = 30) =>
  apiFetch<{ reports: BidReport[] }>(`/bidders/${id}/reports${qs({ kind, limit })}`);

// ---------- bid review ----------

export type BidStatus = 'pending' | 'approved' | 'rejected';

export type RejectReason = 'no_submission' | 'wrong_profile' | 'not_job_page' | 'duplicate' | 'incomplete' | 'other';

/** Reject reasons in display order; `key` is the shortcut digit in the focus viewer. */
export const REJECT_REASONS: { value: RejectReason; label: string; key: '1' | '2' | '3' | '4' | '5' | '6' }[] = [
  { value: 'no_submission', label: 'No submission', key: '1' },
  { value: 'wrong_profile', label: 'Wrong profile/resume', key: '2' },
  { value: 'not_job_page', label: 'Not a job page', key: '3' },
  { value: 'duplicate', label: 'Duplicate', key: '4' },
  { value: 'incomplete', label: 'Incomplete', key: '5' },
  { value: 'other', label: 'Other', key: '6' },
];

export interface BidReviewItem {
  id: string;
  /** "self": the owner's own apply from the extension (read-only, never reviewed). */
  kind?: 'bidder' | 'self';
  bidderId: string;
  bidderName: string;
  jobUrl: string | null;
  jobTitle: string | null;
  firstAt: string;
  submittedAt: string | null;
  screenshotCount: number;
  missingUploads: number;
  status: BidStatus;
  reviewedByName: string | null;
  reviewedAt: string | null;
  note: string | null;
  changedSinceReview: boolean;
  /** Host of jobUrl without `www.`. */
  jobDomain: string | null;
  /** Seconds from the first to the last screenshot. */
  durationSec: number;
  /** The bidder's assigned profile; null if none. */
  profileName: string | null;
  resumeNames: string[];
  /** Newest completed tailored resume for this job URL on that profile. */
  tailoredResumeName: string | null;
  rejectReason: RejectReason | null;
  /** Signed link to the Submit screenshot (else the last uploaded step); null if none. */
  thumbUrl: string | null;
}

export interface BidDaySummary {
  name: string;
  approved: number;
  pending: number;
  rejected: number;
  /** Backblaze job folders in the window with no bid record; null if the folder couldn't be read. */
  foldersWithoutRecord: number | null;
}

export interface BidDay {
  /** Period key of the window's end cutoff (not necessarily today's date); null for a `week` query. */
  day: string | null;
  /** Period key of the pay week's cutoff for a `week` query; null for a day. */
  week?: string | null;
  start: string;
  end: string;
  /** IANA key of the report time zone (BID_REPORT_TIMEZONE), e.g. `America/Chicago`. */
  timezone: string;
  bids: BidReviewItem[];
  /** Per bidder id; counts ignore the status filter. */
  summary: Record<string, BidDaySummary>;
}

export interface BidScreenshot {
  key: string;
  step: string | number | null;
  trigger: string | null;
  /** True for the Submit screenshot (`trigger === 'submit'`). */
  isSubmit: boolean;
  capturedAt: string;
  /** Short-lived signed link; null while the upload is unconfirmed. */
  url: string | null;
  /** Files attached on the page at this step; empty unless the bidder allowed recording them in the extension. */
  attachments: BidAttachment[];
}

/** A file the bidder had attached on the job page at a capture. */
export interface BidAttachment {
  /** Full location on the bidder's computer; null when it couldn't be looked up. */
  path: string | null;
  /** Which file and why, for when path is null. */
  name: string;
  pathError: string | null;
}

/** `day` and `week` are exclusive; neither means the open daily window. */
/** `self`: the owner's own applies from the extension (staff: their own; an admin one owner's via ownerId). */
export const listBids = (params: {
  day?: string; week?: string; bidderId?: string; status?: BidStatus; self?: boolean; ownerId?: string;
  /** Self bids only: one profile's. */
  accountId?: string;
}) => apiFetch<BidDay>(`/bids${qs(params)}`);

/** One profile's share of an owner's self bids over the period (sub-row of the Self row). */
export type SelfBidProfileRow = {
  accountId: string; name: string; total: number; weekly: number[]; interviews: number;
  /** The profile's region (an Account.region value), null when unset. Missing from an older server. */
  region?: string | null;
  /** The Performance tab's numbers, by the same rules as a bidder row. Missing from an older server. */
  longestStreak?: number;
  currentStreak?: number;
  hitDays?: number;
  weekdays?: number;
  /** Fraction; null with no weekdays counted. */
  hitRate?: number | null;
  /** Interviews per 100 bids; null under MIN_BIDS_FOR_RATE (100) bids. */
  per100?: number | null;
  /** Fraction against the period before (0.122 = +12%); null when that period had none. */
  change?: number | null;
  lastBidAt?: string | null;
};
/** An owner's self bids over the period: the sum over `profiles`. */
export type SelfBidRow = {
  ownerId: string; ownerName: string; total: number; weekly: number[]; interviews: number; lastBidAt: string | null;
  profiles?: SelfBidProfileRow[];
};

// ---------- pay-week board ----------

/** Counts of one bidder (or the team) in a window; pending/rejected are null on folder-counted days. */
export interface BidCounts {
  approved: number | null;
  pending: number | null;
  rejected: number | null;
}

export interface BidWeekDay {
  /** Period key of the day's end cutoff. */
  day: string;
  start: string;
  end: string;
  isToday: boolean;
  isFuture: boolean;
}

export interface BidderWeekDay extends BidCounts {
  day: string;
  /** `folders`: Backblaze folder count before BID_RECORDS_START, not reviewed. */
  source: 'records' | 'folders';
  /** Folder listing failed; counts are null. */
  error: string | null;
}

export interface BidderWeekTotals extends BidCounts {
  /** approved × rate over the pay-week window (the weekly report's number). */
  pay: number | null;
  /** Pending in the pay week; null on folder weeks. */
  toReview: number | null;
  source: 'records' | 'folders';
  error: string | null;
}

export interface BidWeekRow {
  id: string;
  name: string;
  status: Bidder['status'];
  country: string | null;
  /** The profile (account) id when the profile exists, for the bidder page's link; null without one. */
  profileId: string | null;
  profileName: string | null;
  rate: number;
  /** The user who owns the bidder; ownerName is null when that user no longer exists. */
  ownerId: string;
  ownerName: string | null;
  /** One per `week.days`, same order. */
  days: BidderWeekDay[];
  week: BidderWeekTotals;
}

export interface BidWeek {
  week: {
    start: string;
    end: string;
    /** e.g. "Week ending Sat Oct 10". */
    label: string;
    timezone: string;
    days: BidWeekDay[];
  };
  bidders: BidWeekRow[];
  totals: BidCounts & { pay: number | null; toReview: number | null; days: (BidCounts & { day: string })[] };
}

/** The pay week holding `week` (YYYY-MM-DD; default the current one). `ownerId` narrows to one user's bidders. */
export const bidsWeek = (params: { week?: string; includeArchived?: boolean; ownerId?: string }) =>
  apiFetch<BidWeek>(`/bids/week${qs(params)}`);

export interface BidPerformanceRow {
  id: string;
  name: string;
  ownerName: string | null;
  profileId: string | null;
  profileName: string | null;
  status: string;
  /** Bids per week (approved + pending), aligned with `BidPerformance.weeks`. */
  weekly: number[];
  /** Of `weekly`: the pending bids per column (newer servers). */
  weeklyPending?: number[];
  total: number;
  approved: number;
  pending: number;
  rejected: number;
  previousTotal: number;
  /** Fraction (0.122 = +12%); null when the previous total is 0. */
  change: number | null;
  longestStreak: number;
  currentStreak: number;
  hitDays: number;
  weekdays: number;
  /** Fraction; null with no weekdays counted. */
  hitRate: number | null;
  avgPerWeekday: number | null;
  interviews: number | null;
  sharedProfile: boolean;
  /** Names of the other active bidders on this bidder's profile. */
  sharedWith: string[];
  /** The profile's owner typed self bids on it in the period. */
  profileSelfBids: boolean;
  /** Of `interviews`: untagged ones on the profile (from before "Applied by"), counted for every bidder on it. */
  untaggedInterviews: number;
  /** One entry per weekday of the period: "none" = not active (not created yet, archived, before records). */
  days: { day: string; bids: number; state: 'hit' | 'miss' | 'open' | 'none' }[];
  per100: number | null;
  lastBidAt: string | null;
  /** USD per approved bid, the period's pay (approved x rate), approved + rejected, approved / reviewed and pay per
   *  interview (newer servers). */
  rate?: number;
  pay?: number;
  reviewed?: number;
  /** active / invited / archived (as the Pay week board), the country, and pending bids (newer servers). */
  bidderStatus?: 'active' | 'invited' | 'archived';
  country?: string | null;
  toReview?: number;
  /** Week mode: the pay week board's day cells and pay-week block (money and review counts as /bids/week). */
  dayCells?: (BidCounts & { day: string; source?: string; error?: string | null })[] | null;
  week?: { approved: number | null; pending: number | null; rejected: number | null; pay: number | null;
    toReview: number | null; source: string; error: string | null } | null;
  approvalRate?: number | null;
  costPerInterview?: number | null;
}

export interface BidPerformance {
  period: StatsPeriod;
  start: string;
  end: string;
  label: string;
  recordsStart: string | null;
  weeks: { start: string; end: string; partial: boolean }[];
  bidders: BidPerformanceRow[];
  totals: {
    total: number;
    interviews: number;
    hitRate: number | null;
    avgPerWeekday: number | null;
    per100: number | null;
    pay?: number | null;
    approved?: number | null;
    pending?: number | null;
    rejected?: number | null;
    toReview?: number | null;
    /** Two pay weeks: the first error of a week whose money couldn't be read (the sums above are then null). */
    error?: string | null;
    approvalRate?: number | null;
    costPerInterview?: number | null;
    /** Week mode: the board's per-day totals and today's (current pay week only). */
    days?: (BidCounts & { day: string })[] | null;
    today?: { day: string; approved: number; pending: number } | null;
  };
  /** The owners' own applies recorded by the extension (self bids), one row per owner in view; not in totals. */
  selfRows?: SelfBidRow[];
  /** Week mode: the pay week (its report days, which is today, which are still to come). */
  payWeek?: { start: string; end: string; label: string; timezone: string;
    days: { day: string; isToday: boolean; isFuture: boolean }[] } | null;
  /** Bidder ids, best first. */
  top: { bids: string[]; streak: string[]; interviews: string[]; conversion: string[] };
}

export const getBidPerformance = (params: {
  period: 'week' | 'month' | 'custom';
  date?: string;
  to?: string;
  /** With `period=week`: 2 = the pay week and the one before (1 or 2). */
  weeks?: number;
  includeArchived?: boolean;
  ownerId?: string;
}) => apiFetch<BidPerformance>(`/bids/performance${qs(params)}`);

/** A group of bidders pooled over a period (Bidders page card): yours or the platform's. */
export type BidderStats = {
  bidders: number; bids: number; weekdays: number; hitDays: number; hitRate: number | null;
  avgPerWeekday: number | null; approved: number; rejected: number; reviewed: number; approvalRate: number | null;
  interviews: number; per100: number | null; pay: number; costPerInterview: number | null;
};
export type BidTopMeasure = 'bids' | 'per100' | 'costPerInterview' | 'streak' | 'interviews';
/** Per measure: the owner's best bidder and the best on the platform (names only, never another owner's ids). */
export type BidTops = Partial<Record<BidTopMeasure, {
  mine: { id: string; name: string; value: number } | null;
  platform: { name: string; ownerName: string; value: number } | null;
}>>;
export type BidInsights = {
  start: string; end: string; label: string; mine: BidderStats | null; platform: BidderStats | null; tops: BidTops | null;
};
export const getBidInsights = (params: { period: 'week' | 'month' | 'custom'; date?: string; to?: string; weeks?: number; ownerId?: string }) =>
  apiFetch<BidInsights>(`/bids/insights${qs(params)}`);

export type BidAlertKind = 'inactive' | 'rejects' | 'no_interviews' | 'review_backlog';
/** A bidder that needs action (Bidders page red banner); `detail` carries the numbers for its sentence. */
export type BidAlert = {
  bidderId: string; name: string; kind: BidAlertKind;
  detail: {
    lastBidDay?: string | null; rejected?: number; reviewed?: number; topReason?: string | null; bids?: number;
    profileId?: string; profileName?: string; pending?: number; oldestDay?: string;
  };
};
export type BidArchiveSuggestion = { bidderId: string; name: string; reason: 'idle' | 'invite_expired'; since: string | null };
/** One owner's banners (null lists: an admin viewing every owner). */
export type BidAlerts = { asOf: string; flags: BidAlert[] | null; archive: BidArchiveSuggestion[] | null };
export const getBidAlerts = (params: { ownerId?: string }) => apiFetch<BidAlerts>(`/bids/alerts${qs(params)}`);

/** "Now" as the server's report schedule sees it (`/bids/clock`); every value is a report day `YYYY-MM-DD`. */
export interface BidClock {
  /** The open report day. */
  today: string;
  /** The first and last report day of the pay week holding now (7 days, or 8 across a schedule switch). */
  payWeekStart: string;
  payWeekEnd: string;
  /** The first report day of the pay week before it (that week may have 8 days). */
  previousPayWeekStart: string;
  /** The report time zone, e.g. America/Chicago. */
  timezone: string;
}

export const getBidClock = () => apiFetch<BidClock>('/bids/clock');

/** One review scope of pending bids (`/bids/pending`): all of any age, a report day, a pay week (`weeks: 2` adds the
 * one before), a month or a custom range. `date` / `to` are report days; `to` is the custom range's last. */
export type PendingQuery = {
  period: 'all' | 'day' | 'week' | 'month' | 'custom'; date?: string; to?: string; weeks?: number;
  ownerId?: string; bidderId?: string;
};
export type PendingBids = { label: string; timezone: string; bidderName: string | null; bids: BidReviewItem[] };
/** `since` (ISO) also keeps the bids decided at or after it, so a bid reviewed while the overlay is open stays listed.
 * Oldest first. */
export const listPendingBids = (q: PendingQuery & { since?: string }) =>
  apiFetch<PendingBids>(`/bids/pending${qs(q)}`);

/** The To review counts (`/bids/backlog`): every pending bid of any age, per bidder (archived included). Bidders with
 * nothing pending are left out; most pending first. `today` and the days are report days `YYYY-MM-DD`. */
export interface BidBacklog {
  today: string;
  total: number;
  /** Pending bids whose report day is `today`. */
  todayCount: number;
  oldestDay: string | null;
  bidders: { bidderId: string; name: string; ownerName: string | null; pending: number; oldestDay: string }[];
}

export const getBidBacklog = (p: { ownerId?: string }) => apiFetch<BidBacklog>(`/bids/backlog${qs(p)}`);

/** One bidder's line in a pay week (`/bids/pay`). `approved` / `pending` / `pay` are null when the count couldn't be read
 *  (`error` is then set); `pending` is also null for an old folder-counted week (no pending figure exists for it). */
export interface PayBidderRow {
  bidderId: string;
  name: string;
  country: string | null;
  profileName: string | null;
  ownerId: string;
  ownerName: string | null;
  approved: number | null;
  pending: number | null;
  rate: number | null;
  pay: number | null;
  error: string | null;
}
/** One pay week: a closed week is what its weekly report stored (`source` "report"), or the live count when nothing was
 *  stored ("live"); the open week is always live. */
export interface PayWeekBlock {
  /** The pay week's closing report day `YYYY-MM-DD` (a day inside it: what a review's `at` takes). */
  weekEnd: string;
  label: string;
  /** The instant the pay week closes. */
  end: string;
  first: string;
  last: string;
  state: 'open' | 'closed';
  source: 'report' | 'live';
  bidders: PayBidderRow[];
  totals: { approved: number; pending: number; pay: number; errors: number };
}
/** `/bids/pay`: each pay week touching the period, newest first. */
export interface BidPay {
  label: string;
  timezone: string;
  first: string;
  last: string;
  weeks: PayWeekBlock[];
}

export const getBidPay = (p: { period: 'week' | 'month' | 'custom'; date?: string; to?: string; weeks?: number; ownerId?: string }) =>
  apiFetch<BidPay>(`/bids/pay${qs(p)}`);

export const getBid = (id: string) => apiFetch<BidReviewItem>(`/bids/${id}`);

export const bidScreenshots = (id: string) => apiFetch<BidScreenshot[]>(`/bids/${id}/screenshots`);

/** `reason` only goes with `status: 'rejected'`; `other` needs a non-empty note. */
export const reviewBid = (id: string, body: { status: BidStatus; note?: string | null; reason?: RejectReason }) =>
  putJSON<BidReviewItem>(`/bids/${id}/review`, body);

/** `onlyComplete` only goes with `status: 'approved'`: the server then skips bids that are not complete. */
export const reviewBids = (
  body:
    | { ids: string[]; status: BidStatus; reason?: RejectReason; onlyComplete?: false }
    | { ids: string[]; status: 'approved'; onlyComplete: true },
) => postJSON<{ updated: number; skipped: number }>('/bids/review', body);

// ---------- statistics: you vs team (shared frame) ----------

/** Every stat is null when the team is empty (n = 0). */
export interface StatsTeam { median: number | null; p25: number | null; p75: number | null; min: number | null; max: number | null; n: number }
export interface StatsHeadline {
  key: string;
  label: string;
  /** null when undefined (e.g. no bids). per100 is one decimal; pct is a 0–1 fraction. */
  value: number | null;
  format: 'count' | 'rank' | 'per100' | 'pct' | 'usd';
  team: StatsTeam | null;
  rank: number | null;
  of: number;
  vsMedian: number | null;
  higherIsBetter: boolean;
  note: string;
}
export interface StatsTip { id: string; severity: 'bad' | 'watch' | 'good'; text: string; detail: string; evidence: Record<string, unknown> }
export interface StatsEveryoneRow {
  userId: string;
  name: string;
  value: number | null;
  vsMedian: number | null;
  /** null = not ranked (too few bids). */
  rank: number | null;
  parts: Record<string, number>;
  isSubject: boolean;
}
export interface StatsTrend { unit: 'week' | 'day'; buckets: { label: string; you: number; median: number }[] }
export interface StatsView {
  tab: string;
  /** Callers tab only: whether the subject is shown as a caller or as an engineer whose rounds callers took. */
  label: string;
  subject: { userId: string; name: string };
  headline: StatsHeadline[];
  tips: StatsTip[];
  everyone: { rowKind: 'person'; metric: string; rows: StatsEveryoneRow[] };
  trend: StatsTrend | null;
  notEnoughData: boolean;
  definitions: string[];
}

export const getStatsView = (
  tab: 'bids' | 'interviews' | 'ai-usage',
  params: { period: StatsPeriod; date: string; to?: string; region: StatsRegion; user?: string },
) => apiFetch<StatsView>(`/stats/${tab}${qs(params)}`);

export type ConversionScope = 'me' | 'profile' | 'team';
/** The Conversion tab's request: `profile` (an Account id) goes with scope=profile. */
export interface ConversionParams {
  period: StatsPeriod; date: string; to?: string; region: StatsRegion; user?: string;
  scope?: ConversionScope; profile?: string;
}
/** rate: interviews per 100 matured bids (one decimal), null when none matured; few: under 30 matured. */
/** `few`: under 30 matured bids (`fewReason` "matured") or under 3 interviews expected at the team rate ("expected"). */
export interface ConversionGroup {
  key: string; label: string; bids: number; matured: number; interviews: number; rate: number | null; few: boolean;
  fewReason?: 'matured' | 'expected' | null;
  /** Only the by-site "other" group: the sites inside it (top 50), how many more there are, and the total. */
  members?: ConversionGroup[]; moreMembers?: number; memberCount?: number;
  /** ★ the table's best group / ⚠ its weakest (backend evidence rule); never on `few` groups or catch-alls. */
  mark?: 'best' | 'weak' | null;
}
type CardRank = { rank: number | null; of: number | null };
/** Conversion top cards, Everyone and coverage. Whole team: rank / of / vsMedian are null (team totals). Bids are Plans +
 * Bid Track; interviews are interviews started in the period. vsMedian is a fraction (0.12 = 12% above). */
export interface ConversionSummary {
  cards: {
    bids: CardRank & { value: number; self: number; bidder: number; median: number | null; vsMedian: number | null };
    interviews: CardRank & { value: number; rounds: number; median: number | null; vsMedian: number | null };
    /** rank null with `of` set: under 30 bids, not ranked. */
    per100: CardRank & { value: number | null; teamRate: number | null };
  };
  everyone: {
    userId: string; name: string; bids: number; interviews: number; per100: number | null; isSubject: boolean;
    ranks: { bids: number | null; interviews: number | null; per100: number | null };
  }[];
  coverage: { rows: number; bids: number; matched: number; interviews: number };
}
export interface ConversionFinding { kind: 'best' | 'weak' | 'gap' | 'none'; text: string; evidence: Record<string, unknown> }
export interface ConversionReport {
  label: string; startClamped: boolean; scope: ConversionScope;
  subject?: { userId: string; name: string };
  summary?: ConversionSummary;
  findings?: ConversionFinding[];
  window: { median: number | null; p90: number | null; matured_days: number; n: number; thin: boolean };
  totals: { bids: number; matured: number; interviews: number; interviewsAll: number; interviewOnly: number; inPlay: number; untied: number; rate: number | null };
  /** The team's interviews per 100 matured bids (one decimal); null with no team baseline. */
  teamRate?: number | null;
  /** Absent for scope=team. */
  /** Self vs bidder bids, every scope (no names). */
  byWho?: ConversionGroup[];
  byBidder?: ConversionGroup[];
  bySite: ConversionGroup[]; byScore: ConversionGroup[]; byArea: ConversionGroup[]; byAge: ConversionGroup[];
}
export const getConversion = (params: ConversionParams) => apiFetch<ConversionReport>(`/stats/conversion${qs(params)}`);

/** One row of a Statistics → Interviews table. held = passed + rejected + noAnswer + waiting; decided = held − waiting;
 * rate = passed per 100 decided (one decimal), null with none decided; few: under 20 decided. `members` only on a
 * folded "Other callers" / "Other profiles" row. */
export interface InterviewGroup {
  key: string; label: string; rounds: number; held: number; decided: number; passed: number; rejected: number;
  noAnswer: number; waiting: number; canceled: number; scheduled: number; rate: number | null; few: boolean;
  mark?: 'best' | 'weak' | null; members?: InterviewGroup[]; memberCount?: number;
}
export interface InterviewReason { key: string; label: string; count: number; share: number }
/** `GET /stats/interviews-report` (spec 2026-11-20). Whole team: rank / of / vsMedian are null. */
export interface InterviewStatsReport {
  window: { start: string; end: string; startClamped: boolean };
  totals: InterviewGroup & { companies: number; offers: number };
  summary: {
    cards: {
      companies: CardRank & { value: number; median: number | null; vsMedian: number | null };
      /** value = all rounds; the rank is on rounds held. */
      rounds: CardRank & { value: number; held: number; canceled: number; scheduled: number; median: number | null; vsMedian: number | null };
      /** rank null with `of` set: under 20 decided rounds, not ranked. */
      passRate: CardRank & { value: number | null; passed: number; decided: number; waiting: number; teamRate: number | null };
      offers: CardRank & { value: number };
    };
    everyone: {
      userId: string; name: string; companies: number; held: number; decided: number; passed: number;
      passRate: number | null; few: boolean; offers: number; isSubject: boolean;
      ranks: { companies: number | null; held: number | null; passRate: number | null; offers: number | null };
    }[];
  };
  findings: { kind: 'best' | 'weak' | 'reason' | 'no_answer' | 'none'; text: string }[];
  byStage: InterviewGroup[]; byCaller: InterviewGroup[]; byProfile: InterviewGroup[];
  byRegion: InterviewGroup[]; byArea: InterviewGroup[]; byScore: InterviewGroup[]; byAppliedBy: InterviewGroup[];
  byWeekday: InterviewGroup[]; byHour: InterviewGroup[];
  reasons: {
    canceled: InterviewReason[]; rescheduled: InterviewReason[]; rejected: InterviewReason[];
    rescheduleRate?: { rescheduled: number; rounds: number; since: string };
  };
  followUps: { key: string; label: string; rounds: number; passed: number; rejected: number; noAnswer: number; waiting: number }[];
}
/** Same query as `getConversion` (period, date, to, region, scope, admin `user`). */
export const getInterviewsReport = (params: ConversionParams) => apiFetch<InterviewStatsReport>(`/stats/interviews-report${qs(params)}`);

export type ProfileGrade = 'strong' | 'watch' | 'dead' | 'early';
export interface ProfileRow {
  accountId: string; name: string; region: string | null; archived: boolean;
  bidsSelf: number; bidsBidder: number; matured: number; maturedInterviews: number; interviews: number;
  reach: { intro: number; tech: number; final: number };
  stillInPlay: number; per100: number | null;
  days: { first: number; median: number; slowest: number } | null;
  grade: ProfileGrade; reasons: string[];
}
export interface ProfileReport {
  label: string; subject: { userId: string; name: string };
  window: { median: number | null; p90: number | null; matured_days: number; n: number; thin: boolean };
  /** headerBids / unmatchedInterviews: null unless scope=me. */
  coverage: { rows: number; headerBids: number | null; noLink: number; unmatchedInterviews: number | null };
  team: { per100: number | null; medianDays: number | null; profiles: number };
  profiles: ProfileRow[];
}
export const getProfileReport = (
  params: ConversionParams,
) => apiFetch<ProfileReport>(`/stats/applications/profiles${qs(params)}`);

export interface RateCell { bids: number; matured: number; interviews: number; per100: number | null; tooFew: boolean }
export interface RateGroup { key: string | null; label: string; you: RateCell; team: RateCell }
export interface ChangeSuggestion { pattern: string; text: string; evidence: Record<string, unknown> }
export interface ChangesReport {
  label: string; subject: { userId: string; name: string };
  profiles: { accountId: string; name: string; grade: ProfileGrade; suggestions: ChangeSuggestion[] }[];
}
export const getChanges = (
  params: ConversionParams,
) => apiFetch<ChangesReport>(`/stats/applications/changes${qs(params)}`);

export interface TimingReport {
  label: string; subject: { userId: string; name: string }; timezone: string;
  window: { median: number | null; p90: number | null; matured_days: number; n: number; thin: boolean };
  weekday: RateGroup[]; hours: RateGroup[];
}
export const getTiming = (
  params: ConversionParams,
) => apiFetch<TimingReport>(`/stats/applications/timing${qs(params)}`);

// ---------- Job scraper (admin) ----------

/** `unknown`: not checked yet; `unverified`: a person found no size ("Cannot be verified"). */
export type SizeBand = 'le1k' | '1k_5k' | 'gt5k' | 'unknown' | 'unverified';
export type ScrapedRole =
  | 'backend' | 'fullstack' | 'frontend' | 'mobile' | 'ml_ai'
  | 'data' | 'devops_sre' | 'other_swe' | 'non_swe' | 'unknown';

export type ScrapedJob = {
  id: string;
  url: string;
  title: string;
  company: string;
  /** The company is a reposter / aggregator (Workday relist, ClearanceJobs, Jobgether): the real employer is not named. */
  employerHidden?: boolean;
  companySize: string | null;
  sizeBand: SizeBand;
  role: ScrapedRole;
  location: string;
  postedAt: string | null;
  firstSeenAt: string;
  /** First-seen day in the team time zone (YYYY-MM-DD). */
  day: string;
  sites: { site: string; firstSeenAt: string }[];
  possibleDuplicate: boolean;
  /** The day (YYYY-MM-DD) this job's company had a job approved: hidden from To review like a duplicate (shown by the
   * Duplicates filter). Absent from an older server. */
  companyRepeat?: string | null;
  manual: boolean;
  /** Who added a manual job (empty for scraped ones). */
  addedBy: string;
  exportedAt: string | null;
  applied: boolean;
  details: 'pending' | 'fetching' | 'done' | 'failed' | 'closed' | null;
  detailsError: string | null;
};

/** `GET /job-scraper/jobs` query; lists are comma-joined, empty values omitted. */
export type ScrapedJobsParams = {
  site?: string;
  size?: string;
  role?: string;
  /** Comma-joined us / worldwide / americas / other / not_stated (from the job facts). */
  location?: string;
  postedFrom?: string;
  postedTo?: string;
  exported?: 'yes' | 'no';
  source?: 'scraped' | 'manual';
  dup?: 'hide' | 'show' | 'only';
  q?: string;
  /** Only jobs first found by this scrape run. */
  run?: string;
  /** Omitted = hide closed jobs. */
  closed?: 'show';
  /** Omitted = hide non-engineering jobs (unless a role filter is set). */
  nonswe?: 'show';
  page?: number;
  limit?: number;
  sort?: 'posted' | 'seen';
  /** Omitted = hide skipped jobs and jobs the team applied to. */
  show?: 'all';
};

export type ScraperSiteSummary = { site: string; seen: number; new: number; le1k: number; unknown: number };
export type ScraperSummary = {
  days: number;
  since: string;
  sites: ScraperSiteSummary[];
  totals: { jobs: number; new: number; le1k: number; unknown: number };
};

export function getScraperSummary(days: number) {
  return apiFetch<ScraperSummary>(`/job-scraper/summary${qs({ days })}`);
}

export type SiteProgress = {
  site: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  found: number;
  new: number;
  duplicate: number;
  possibleDuplicate: number;
  invalid: number;
  le1k: number;
  error: string | null;
  /** Limits the site hit (page caps etc.); absent on runs from older backends. */
  limits?: string[];
  /** Jobs the agent's own filters kept from Engineer, by reason; absent on older backends. */
  excluded?: Record<string, number>;
  startedAt: string | null;
  finishedAt: string | null;
};
/** `days`: local weekdays that run, Monday=0 … Sunday=6; missing (older backend) means every day. */
export type ScrapeSchedule = {
  enabled: boolean; time: string; timezone: string; sites: string[]; days?: number[];
  /** Who saved it last and when (naive-UTC); the schedule is a team setting any signed-in user may change. */
  updatedBy?: { id: string; name: string } | null; savedAt?: string | null;
};
/** Timestamps are naive-UTC ISO strings (no "Z"). */
export type ScrapeRun = {
  id: string;
  trigger: 'manual' | 'schedule' | string;
  requestedBy: string | null;
  requestedByName?: string | null;
  sites: string[];
  status: string;
  scheduledFor: string | null;
  claimedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  lastProgressAt: string | null;
  cancelRequested: boolean;
  perSite: SiteProgress[];
  stopReason: string | null;
  createdAt: string;
  /** Posting window in days the run scraped (1 = last day); null for runs before this existed. */
  ageDays: number | null;
};
export type ScrapeRunRow = ScrapeRun & {
  totals: { found: number; new: number; duplicate: number; possibleDuplicate: number; invalid: number; le1k: number };
  durationSeconds: number | null;
};
/** A site's latest finished result (runs from the last 30 days). */
export type ScraperSiteRun = { status: 'done' | 'failed'; error: string | null; finishedAt: string | null };
export type ScraperStatus = {
  online: boolean;
  lastSeenAt: string | null;
  version: string | null;
  busy: boolean;
  sizeFillRunning: boolean;
  sizeFillStartedAt: string | null;
  sites?: string[]; // sites the scraper can run (its full-run list); empty until it checks in
  siteRuns?: Record<string, ScraperSiteRun>; // keyed by the scraper's site id; absent on older backends
  activeRun: ScrapeRunRow | null;
  schedule: ScrapeSchedule;
  nextScheduledAt: string | null;
};

export const getScraperStatus = () => apiFetch<ScraperStatus>('/job-scraper/status');
export type SheetSettings = { sheetUrl: string; manualSheetUrl: string };
export type ScraperSettings = { schedule: ScrapeSchedule; sheet: SheetSettings; serviceAccount: string | null };
export const getScraperSettings = () => apiFetch<ScraperSettings>('/job-scraper/settings');
export const saveScraperSettings = (schedule: ScrapeSchedule) =>
  putJSON<ScraperSettings>('/job-scraper/settings', { schedule });
/** Only the fields sent change; an empty string clears a link. */
export const saveSheetSettings = (sheet: Partial<SheetSettings>) => putJSON<ScraperSettings>('/job-scraper/settings', { sheet });

/** `POST /job-scraper/export`: the jobs-list filters as JSON (lists are arrays), plus the target tab. */
export type ExportBody = {
  site?: string; size?: string[]; role?: string[]; location?: string[]; postedFrom?: string; postedTo?: string;
  exported?: 'yes' | 'no'; source?: 'scraped' | 'manual'; run?: string; dup?: string; q?: string; sort?: string;
  closed?: 'show'; nonswe?: 'show';
  target: 'day' | 'scraped';
  /** `day` only; empty means the default date tab. */
  tab?: string;
  dryRun?: boolean;
  /** Day page: export that day's jobs matching `filters` (the day-jobs query params, all strings). */
  day?: string;
  filters?: Record<string, string>;
};
export type ExportResult = {
  count: number; added: number; alreadyInSheet?: number; alreadyInTab?: number; remaining: number; tab: string; tabExists?: boolean; tabUrl?: string; sheetTitle: string | null; sheetUrl: string; serviceAccount: string | null;
};
export const exportScrapedJobs = (body: ExportBody) => postJSON<ExportResult>('/job-scraper/export', body);
/** To review's "Export to sheet": the jobs' company + link, appended to the pasted sheet's "<day> - unknown sized company" tab. */
export type CompanyLinksResult = {
  count: number; added: number; alreadyInTab: number; tab: string; tabUrl: string; sheetTitle: string | null; sheetUrl: string;
  /** More than 2,000 jobs matched: only the first 2,000 went. */
  capped?: boolean;
};
/** The ticked `ids`, or every job of the day matching `filters` (the day list's params; all pages and groups). */
export type CompanyLinksBody = { sheetUrl: string; ids: string[] } | { sheetUrl: string; filters: Record<string, string> };
export function exportCompanyLinks(day: string, body: CompanyLinksBody): Promise<CompanyLinksResult>;
/** Dry run: how many jobs match `filters` (the sheet isn't touched). */
export function exportCompanyLinks(day: string, body: { filters?: Record<string, string>; dryRun: true }): Promise<{ count: number; capped: boolean }>;
export function exportCompanyLinks(day: string, body: object) {
  return postJSON<unknown>(`/job-scraper/days/${encodeURIComponent(day)}/export-links`, body);
}
export type ManualImportResult = { imported: number; duplicate: number; skipped: number; detailsQueued: number; remaining: number; tab: string; sheetUrl: string; day?: string };
/** Import the manual sheet's new rows (Status empty) into `day` (omitted: today), as new jobs on To review (not approved). */
export const importManualJobs = (day?: string) => postJSON<ManualImportResult>('/job-scraper/manual-import', day ? { day } : {});
/** Read-only: the tabs an import would read and how many rows are new. `configured` false: no manual sheet set. */
export type ManualImportPreview = { configured: boolean; sheetUrl: string; tabs: string[]; openRows: number; /** One import takes at most this many. */ maxRows?: number };
export const previewManualImport = (day: string) => apiFetch<ManualImportPreview>(`/job-scraper/manual-import/preview${qs({ day })}`);
/** `null` or an empty list runs every site. */
export const startScrapeRun = (sites: string[] | null) => postJSON<ScrapeRun>('/job-scraper/runs', { sites: sites ?? [] });
export const cancelScrapeRun = (id: string) => postJSON<ScrapeRun>(`/job-scraper/runs/${encodeURIComponent(id)}/cancel`, {});
export const getScrapeRun = (id: string) => apiFetch<ScrapeRun>(`/job-scraper/runs/${encodeURIComponent(id)}`);

/** One team-local day (`YYYY-MM-DD`) of scraped jobs. `scrape` is null when no run started that day. */
export type ScrapeDay = {
  day: string;
  scrape: { status: string; sitesDone: number; sitesTotal: number; limits: string[]; runIds: string[]; startedAt: string | null; finishedAt: string | null;
    /** Latest all-sites run of the day that finished "done"; null when none. */
    allSitesDone?: { finishedAt: string | null; newJobs?: number } | null } | null;
  newJobs: number;
  approved: number;
  skipped: number;
  toReview: number;
  /** Approved by a reviewer, waiting for a lead's check (the Approved step). Missing from an older server. */
  proposed?: number;
  applied: { people: number; jobs: number };
  ai: { readings: number; costUsd: number };
};
/** `proposed`: a reviewer approved it, waiting for a lead's check; `approved`: in To tailor. */
export type ReviewStatus = 'new' | 'proposed' | 'approved' | 'skipped';
/** Facts summary worked out once per job. `locations`: ISO codes ("US") and lowercase regions ("worldwide"). */
export type JobFacts = {
  workMode: 'remote' | 'hybrid' | 'onsite' | 'unknown' | null;
  locations: string[];
  workAuth: 'citizens_only' | 'no_sponsorship' | 'restricted' | 'unknown';
  clearance: 'required' | 'preferred' | 'none' | 'unknown';
  seniority: string | null;
  minYears: number | null;
  source: 'rules' | 'ai';
};
export type DayJob = ScrapedJob & {
  review: ReviewStatus | null;
  /** A name, or "duplicate of YYYY-MM-DD" for a review inherited from an earlier duplicate. */
  reviewBy: string | null;
  reviewAt: string | null;
  /** The reviewer whose Approve put it on the Approved step (kept after the lead's check). */
  proposedBy?: string | null;
  proposedAt?: string | null;
  /** The reviewer a lead handed this link to. */
  assignee?: string | null;
  assigneeName?: string | null;
  facts: JobFacts | null;
};
/** `GET /job-scraper/days/{day}/jobs` query: every value a string, so the same object (minus paging) is a review `filters`. */
export type DayJobsParams = Record<string, string>;
export type ReviewBody = { status: ReviewStatus; ids: string[] } | { status: ReviewStatus; filters: Record<string, string> };

export const listScrapeDays = (limit = 30) => apiFetch<ScrapeDay[]>(`/job-scraper/days${qs({ limit })}`);
export const getScrapeDay = (day: string) =>
  apiFetch<ScrapeDay[]>(`/job-scraper/days${qs({ day, limit: 1 })}`).then((rows) => rows[0] ?? null);
/** The Source dropdown's counts: the day's list under the same filters, any source. `sites`: scraped jobs per site. */
export type SourceCounts = { all: number; scraped: number; manual: number; sites: Record<string, number> };
/** The To review tab's and Show dropdown's counts: the day's list under the same filters, any review state, grouped companies included. */
export type ReviewCounts = { new: number; proposed?: number; approved: number; skipped: number; all: number };
export const listDayJobs = (day: string, params: DayJobsParams) =>
  apiFetch<{ jobs: DayJob[]; pagination: Pagination; sourceCounts?: SourceCounts; badSiteCounts?: Record<string, number>; reviewCounts?: ReviewCounts;
    /** What each listed bad company hides under the same filters (ticked or not). */
    badCompanyCounts?: Record<string, number>;
    /** The Assigned to dropdown's counts under the same filters: user id (or "none") -> jobs. */
    assigneeCounts?: Record<string, number> }>(
    `/job-scraper/days/${encodeURIComponent(day)}/jobs${qs(params)}`);
/** A team-wide bad job site: To review hides jobs whose link is on a ticked (`on`) site or its subdomains. */
export type BadSite = { site: string; on: boolean };
export const getBadSites = () => apiFetch<{ sites: BadSite[] }>('/job-scraper/bad-sites');
/** Tick/untick a listed site, or add one (`site` may be a whole link; the server keeps its host). 400 explains bad text. */
export const setBadSite = (site: string, on: boolean) => putJSON<{ sites: BadSite[] }>('/job-scraper/bad-sites', { site, on });
export const removeBadSite = (site: string) => del<{ sites: BadSite[] }>(`/job-scraper/bad-sites/${encodeURIComponent(site)}`);
/** A team-wide bad company: To review hides jobs whose company holds a ticked (`on`) name as whole words, any case. */
export type BadCompany = { name: string; on: boolean };
export const getBadCompanies = () => apiFetch<{ companies: BadCompany[] }>('/job-scraper/bad-companies');
/** Tick/untick a listed company (any case), or add one. 400 explains an empty name or a full list. */
export const setBadCompany = (name: string, on: boolean) => putJSON<{ companies: BadCompany[] }>('/job-scraper/bad-companies', { name, on });
export const removeBadCompany = (name: string) => del<{ companies: BadCompany[] }>(`/job-scraper/bad-companies${qs({ name })}`);
/** `status` in the answer: what was stored (a reviewer's Approve is stored `proposed`; an older server leaves it out). */
export const reviewDayJobs = (day: string, body: ReviewBody) =>
  postJSON<{ updated: number; status?: ReviewStatus }>(`/job-scraper/days/${encodeURIComponent(day)}/review`, body);
/** The Approved step (review leads): move reviewers' approvals to To tailor, send them back, or skip them; no ids = all. */
export const finalReview = (day: string, body: { action: 'approve' | 'back' | 'skip'; ids?: string[] }) =>
  postJSON<{ updated: number }>(`/job-scraper/days/${encodeURIComponent(day)}/final`, body);
/** To review's team filters, in the app's own filter words (empty: the defaults). `canEdit`: the caller leads review. */
export type TeamFilters = { filters: Record<string, string>; by: string | null; at: string | null; canEdit: boolean };
export const getTeamFilters = () => apiFetch<TeamFilters>('/job-scraper/review-filters');
export const putTeamFilters = (filters: Record<string, string>) => putJSON<TeamFilters>('/job-scraper/review-filters', { filters });
export type Reviewer = { id: string; name: string };
export const listReviewers = () => apiFetch<{ reviewers: Reviewer[] }>('/job-scraper/reviewers');
export type ReviewPlanPerson = { id: string; name: string; number: number; assigned: number; done: number; left: number };
/** The day's hand-out (null before Start); `available`: links still to review under the given filters, anyone's. */
export type ReviewPlanInfo = {
  plan: { startedBy: string; startedAt: string; people: ReviewPlanPerson[]; unassigned: number } | null;
  available: number | null;
};
export const getReviewPlan = (day: string, filters: Record<string, string>) =>
  apiFetch<ReviewPlanInfo>(`/job-scraper/days/${encodeURIComponent(day)}/plan${qs(filters)}`);
/** Start (review leads): `counts` = each person's number for the day; `filters` = the team's list params. */
export const startReviewPlan = (day: string, counts: Record<string, number>, filters: Record<string, string>) =>
  postJSON<{ assigned: Record<string, number>; unassigned: number }>(`/job-scraper/days/${encodeURIComponent(day)}/plan`, { counts, filters });
export type JobEditField = 'company' | 'title' | 'location' | 'postedAt' | 'url' | 'description';
/** `GET /job-scraper/jobs/{id}`: a list item plus review state, text and who edited what. */
export type ScrapedJobDetail = DayJob & {
  description: string;
  edits: Partial<Record<JobEditField, { by: string; at: string }>>;
  suspectCompany: boolean;
  site: string;
  sameCompanyToday: number;
  /** Needed to fix a company for the whole day; the fix is offered only when present. */
  companyKey?: string;
  /** Who set this company's size by hand, and when (null: the scraper's size, or none). */
  sizeManual?: SizeManual | null;
};
/** A person's company size: who set it and when (UTC, no zone suffix). */
export type SizeManual = { by: string; at: string };
export type CompanySizeResult = {
  companyKey: string;
  companySize: string | null;
  sizeBand: SizeBand;
  sizeManual: SizeManual | null;
  /** The company name is a job board or has no employer: no size can be set. */
  suspectCompany: boolean;
  /** Scraped jobs of the company that now carry the size. */
  jobsUpdated: number;
};
/** Set (`size`: a number, a range, a band's range or "Cannot be verified") or clear (`null`) a company's size for every one of its jobs. */
export const setCompanySize = (company: string, size: string | null) =>
  putJSON<CompanySizeResult>('/job-scraper/company-size', { company, size });
export type JobEdits = Partial<{ company: string; title: string; location: string; postedAt: string | null; url: string; description: string }>;
export const getScrapedJob = (id: string) => apiFetch<ScrapedJobDetail>(`/job-scraper/jobs/${encodeURIComponent(id)}`);
/** The stored description, or the posting page read now (no AI) and stored; a closed/unreadable page is not an error. */
export const fetchScrapedJobDescription = (id: string) => postJSON<{ description: string; status: 'ok' | 'closed' | 'failed'; reason?: string }>(
  `/job-scraper/jobs/${encodeURIComponent(id)}/description`, {});
export const updateScrapedJob = (id: string, changes: JobEdits) =>
  apiFetch<ScrapedJobDetail>(`/job-scraper/jobs/${encodeURIComponent(id)}`, { method: 'PATCH', body: JSON.stringify(changes) });
export const undoScrapedJobEdit = (id: string, field: JobEditField) =>
  postJSON<ScrapedJobDetail>(`/job-scraper/jobs/${encodeURIComponent(id)}/undo-edit`, { field });
export const setDayCompany = (day: string, body: { from: string; site: string; company: string }) =>
  postJSON<{ updated: number }>(`/job-scraper/days/${encodeURIComponent(day)}/company`, body);
export interface DayGroup { companyKey: string; company: string; count: number; titles: number; toReview: number }
export const getDayGroups = (day: string, params: DayJobsParams) =>
  apiFetch<{ groups: DayGroup[] }>(`/job-scraper/days/${encodeURIComponent(day)}/groups${qs(params)}`);

// ---------- evaluations ----------

export interface EvaluationProcess {
  scheduled: string;
  observed: string;
  mismatch: boolean;
  note: string;
}

export interface EvaluationQuestionReview {
  ref: string | null;
  question: string;
  score: number | null;
  whatHappened: string;
  better: string;
  missed: string[];
  said?: string;
  suggested?: string;
  suggestionUse?: string;
  coverage?: number;
  unverifiedQuotes?: string[];
}

export interface EvaluationDelivery {
  candidateWords: number;
  interviewerWords: number;
  talkShare: number;
  answers: number;
  medianAnswerWords: number | null;
  longestAnswerWords: number | null;
  medianAnswerSeconds: number | null;
  medianResponseSeconds: number | null;
  slowResponses: number;
  fillerPer100Words: number;
  topFillers: { word: string; count: number }[];
  interruptions: number;
}

export interface RoundEvaluation {
  id: string | null;
  interviewId: string;
  roundId: string;
  userId: string;
  status: 'pending' | 'ready' | 'failed';
  model: string;
  summary: string;
  score: number | null;
  /** Dimension (0-100). */
  scores: Record<string, number>;
  /** Dimension to a one-sentence note. */
  scoreNotes: Record<string, string>;
  /** Empty until ready. */
  process: Partial<EvaluationProcess>;
  questionReviews: EvaluationQuestionReview[];
  /** "point — evidence" strings. */
  strengths: string[];
  weaknesses: string[];
  improvements: { point: string; why: string }[];
  /** Empty ({}) when nothing was said. */
  delivery: Partial<EvaluationDelivery>;
  errorMessage: string | null;
  generatedAt: string | null;
}

export interface LiveSessionReview {
  id: string;
  status: 'live' | 'ended';
  startedAt: string;
  endedAt: string | null;
  transcripts: { id: string; speaker: 'interviewer' | 'candidate'; text: string; startTs: number; endTs: number; isFinal: boolean }[];
  questions: { id: string; text: string; origin: 'transcript' | 'manual' | 'clipboard' | 'screen' | 'followup'; askedAt: string }[];
  suggestions: {
    id: string;
    questionId: string | null;
    format: string;
    bullets: unknown[];
    fullAnswer: string;
    warnings: string[];
    pinned: boolean;
    promptQuestion: string | null;
    interviewerIntent: string | null;
  }[];
}

export interface EvaluationTrendPoint {
  interviewId: string;
  roundId: string;
  stage: string;
  companyName: string;
  scheduledAt: string | null;
  score: number;
}

/** The round's evaluation, or null when none exists yet. */
export const getRoundEvaluation = (ivId: string, sid: string) =>
  apiFetch<{ evaluation: RoundEvaluation | null }>(`/interviews/${ivId}/stages/${sid}/evaluation`);

/** Starts a fresh evaluation (owner, admin or the round's caller); returns the pending row. */
export const regenerateEvaluation = (ivId: string, sid: string) =>
  apiFetch<{ evaluation: RoundEvaluation | null }>(`/interviews/${ivId}/stages/${sid}/evaluation`, { method: 'POST' });

export const getRoundLiveSessions = (ivId: string, sid: string) =>
  apiFetch<{ sessions: LiveSessionReview[] }>(`/interviews/${ivId}/stages/${sid}/live-sessions`);

/** Ready evaluation scores of the profile's interviews, oldest round first. */
export const getEvaluationTrend = (accountId: string) =>
  apiFetch<{ points: EvaluationTrendPoint[] }>(`/accounts/${accountId}/evaluation-trend`);

// ---------- Jobs page ----------

export interface JobsSettings {
  accountIds: string[];
  minMatch: number;
}

export interface JobDay {
  day: string;
  scrape: Record<string, unknown> | null;
  newJobs: number;
  approved: number;
  skipped: number;
  toReview: number;
  /** Approvals waiting for a review lead's check (the Approved step); missing from an older server. */
  proposed?: number;
  applied: { people: number; jobs: number };
  ai: { readings: number; costUsd: number };
  mine: { ready: number; tailored: number; ready_to_apply?: number; applied: number };
}

/** `tailored` is the page's To prepare step; `ready_to_apply` lists one item per marked profile × job. */
export type JobsStep = 'ready' | 'tailored' | 'ready_to_apply' | 'applied' | 'hidden';

export type ProfileState = 'not_eligible' | 'fixed' | 'low' | 'tailoring' | 'tailored' | 'failed' | 'needs_tailor' | 'no_fit';

export interface JobProfileItem {
  accountId: string;
  name: string;
  state: ProfileState;
  score: number | null;
  file: string | null;
  tailoredJobId: string | null;
  appliedAt: string | null;
  /** Marked ready to apply (To prepare → To apply); Bid Track's applied still wins. */
  readyAt?: string | null;
}

export interface JobRowItem {
  rowId: string;
  /** The job's Jobs-page run (actions go to it) and that run's day. */
  runId?: string;
  day?: string | null;
  url: string;
  company: string;
  /** Who approved it on To review, and the manager who moved it to To tailor when that is someone else; null when
   * unknown (a link added on To tailor). Missing from an older server. */
  reviewedBy?: string | null;
  checkedBy?: string | null;
  /** See ScrapedJob.employerHidden. */
  employerHidden?: boolean;
  title: string;
  location: string;
  postedDate: string | null;
  companySize: string | null;
  /** The side panel's row also carries the company's size facts (read from the company record). */
  sizeBand?: SizeBand;
  sizeManual?: SizeManual | null;
  suspectCompany?: boolean;
  checks: string[];
  topScore: number | null;
  origin: string;
  /** From the team's manual sheet (the "Manual" tag). */
  manual?: boolean;
  hidden: boolean;
  profiles: JobProfileItem[];
  /** To apply items: the marked profile, and whether its resume has a cover letter / how many answers. */
  accountId?: string;
  coverLetter?: boolean;
  answers?: number;
}

export const getJobsSettings = () => apiFetch<JobsSettings>('/jobs/settings');

export const putJobsSettings = (s: JobsSettings) => putJSON<JobsSettings>('/jobs/settings', s);

export const listJobDays = (limit = 30) => apiFetch<JobDay[]>(`/jobs/days?limit=${limit}`);

/** The Jobs page opens: every retained day with approved jobs synced into the caller's runs (no AI). */
/** `changed`: existing rows brought up to date with To review edits. */
export const syncJobs = () => postJSON<{ added: number; changed?: number }>('/jobs/sync', {});

/** Opens the day: the caller's run with every approved job so far (`runId` null past retention). */
export const syncJobDay = (day: string) =>
  postJSON<{ runId: string | null; added: number; changed?: number; status: string | null }>(`/jobs/days/${day}/sync`, {});

/** Search (job title or company) and profile filters of a step's list; they narrow the counts too. */
export interface JobRowsFilter {
  q?: string;
  profile?: string;
}

/** One step's jobs and every step's counts: a day's (with its `runId`). */
export interface JobRowsResult {
  runId?: string | null;
  runStatus?: string | null;
  minMatch: number;
  items: JobRowItem[];
  counts: Record<JobsStep, number>;
}

export const listJobRows = (day: string, step: JobsStep, runId?: string, filter: JobRowsFilter = {}) =>
  apiFetch<JobRowsResult & { runId: string | null }>(`/jobs/days/${day}/rows${qs({ step, runId, ...filter })}`);

/** One job with ALL the caller's selected profiles (the side panel); the table's rows list only the tab's. */
export const getJobRow = (rowId: string) => apiFetch<JobRowItem>(`/jobs/rows/${rowId}`);

/** "Ready to apply ✓" / "Undo ready" for one profile of the caller's job (needs a ready resume to mark). */
export const setJobRowReady = (rowId: string, accountId: string, ready: boolean) =>
  putJSON<{ rowId: string; accountId: string; ready: boolean }>(`/jobs/rows/${rowId}/ready`, { accountId, ready });

/** Bulk "Mark ready": at most 200 (row, profile) pairs; ones without a ready resume are skipped. */
export const setJobRowsReady = (items: { rowId: string; accountId: string }[], ready: boolean) =>
  putJSON<{ updated: number; skipped: number }>('/jobs/rows/ready', { items, ready });

export const setJobRowHidden = (rowId: string, hidden: boolean) =>
  putJSON<{ rowId: string; hidden: boolean }>(`/jobs/rows/${rowId}/hidden`, { hidden });

/** To tailor's "Move to Review": the rows leave the caller's pipeline and their links go (back) to To review, not
 * approved. Rows already tailored, applied or marked ready are skipped. */
export const moveJobRowsToReview = (rowIds: string[]) =>
  postJSON<{ moved: number; skipped: number }>('/jobs/rows/move-to-review', { rowIds });

/** `day` may be `today` (the scraper's current day); the response carries the resolved day. `form` carries `file` or `sheetUrl`. */
export const importJobSheet = (day: string, form: FormData) =>
  apiFetch<{ added: number; skipped: number; day: string }>(`/jobs/days/${day}/import-sheet`, { method: 'POST', body: form });

// ---------- Generated resumes: downloads that report what they did ----------

/** What a resume download did. `folder`: PDFs written into the picked folder (`paths` relative to it, `error` = the
 *  first failure's reason); `zip`: the browser saved a zip; `cancelled`: the folder picker was cancelled and nothing
 *  was downloaded. */
export type ResumeSaveResult =
  | { mode: 'folder'; folder: string; saved: number; failed: number; paths: string[]; error?: string }
  | { mode: 'zip'; count: number }
  | { mode: 'cancelled' };

/** The server's reason for a failed download ("HTTP 404" when it gave none; `friendlyMessage` words that). */
async function _downloadError(res: Response): Promise<string> {
  try {
    const data = await res.json();
    return data.error || data.detail || `HTTP ${res.status}`;
  } catch {
    return `HTTP ${res.status}`;
  }
}

/**
 * Download resumes and report what happened (`downloadResumeJob` / `bulkDownloadResumeJobs` keep their behaviour for
 * their other callers). With the File System Access API each PDF is written to `<folder>/<profile>/<company>/Resume.pdf`,
 * five at a time; a file that fails is counted, not fatal. Cancelling the folder picker downloads nothing.
 * `interactive: false` (an automatic download with no click behind it) never opens the picker: it writes into the
 * folder picked earlier, else falls back to the zip. Without the API the server builds a zip.
 */
export async function saveResumeJobs(
  jobs: Pick<ResumeJob, '_id' | 'profileName' | 'companyName'>[],
  { interactive = true, onProgress }: { interactive?: boolean; onProgress?: (done: number, total: number) => void } = {},
): Promise<ResumeSaveResult> {
  if (jobs.length === 0) return { mode: 'zip', count: 0 };
  const token = getToken();
  const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {};
  const fsa = await import('../lib/downloadDir');
  let dir: import('../lib/downloadDir').DownloadDirHandle | null = null;
  if (fsa.isFsaSupported()) {
    if (interactive) {
      const picked = await fsa.pickDownloadDir();
      if (picked.error === 'cancelled') return { mode: 'cancelled' };
      if (picked.error === 'blocked') {
        throw new Error('Chrome blocked that folder (system files protected). Pick a normal folder — e.g. Documents/Resumes — and try again.');
      }
      if (picked.error === 'dead') throw new Error('That folder no longer exists on disk. Pick a different folder and try again.');
      dir = picked.dir; // null without a click behind it: the zip below
    } else {
      dir = await fsa.cachedDownloadDir();
    }
  }

  if (dir) {
    const first = dir;
    let current: typeof first | null = first;
    let recovery: Promise<typeof first | null> | null = null;
    // A folder that goes stale mid-way (moved, deleted) is asked for again once, for every worker.
    const recover = () => {
      recovery ??= (async () => {
        fsa.resetDownloadDir();
        current = interactive ? (await fsa.pickDownloadDir()).dir : null;
        return current;
      })();
      return recovery;
    };
    const queue = [...jobs];
    const paths: string[] = [];
    let failed = 0;
    let done = 0;
    let error: string | undefined;
    const worker = async () => {
      for (let job = queue.shift(); job; job = queue.shift()) {
        try {
          const res = await fetch(`${BASE_URL}/resume/jobs/${job._id}/download?format=pdf`, { headers, cache: 'no-store' });
          if (!res.ok) throw new Error(await _downloadError(res));
          const folder = _sanitizeFolderPath(_folderFromHeader(res) || `${job.profileName || 'profile'}/${job.companyName || 'company'}`);
          const blob = await res.blob();
          try {
            if (!current) throw new Error('Pick a folder to save to and try again.');
            await fsa.writeToFolder(current, folder, 'Resume.pdf', blob);
          } catch (err) {
            if (!fsa.isStaleHandleError(err)) throw err;
            const fresh = await recover();
            if (!fresh) throw new Error('Pick a folder to save to and try again.');
            await fsa.writeToFolder(fresh, folder, 'Resume.pdf', blob);
          }
          paths.push(`${folder}/Resume.pdf`);
        } catch (err) {
          failed++;
          error ??= err instanceof Error ? err.message : String(err);
        } finally {
          done++;
          onProgress?.(done, jobs.length);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(5, jobs.length) }, worker));
    return { mode: 'folder', folder: (current ?? first).name, saved: paths.length, failed, paths, error };
  }

  // The server zips the PDFs (one resume: its own download, which keeps the <company>/ folder inside the zip).
  const res = jobs.length === 1
    ? await fetch(`${BASE_URL}/resume/jobs/${jobs[0]._id}/download`, { headers, cache: 'no-store' })
    : await fetch(`${BASE_URL}/resume/jobs/bulk-download`, {
        method: 'POST',
        cache: 'no-store',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ jobIds: jobs.map((j) => j._id) }),
      });
  if (!res.ok) throw new Error(await _downloadError(res));
  const blob = await res.blob();
  const fallback = jobs.length === 1 ? `${jobs[0].companyName || 'resume'}.zip` : 'resumes.zip';
  _saveBlob(blob, _filenameFromCD(res.headers.get('Content-Disposition'), fallback));
  onProgress?.(jobs.length, jobs.length);
  return { mode: 'zip', count: jobs.length };
}
