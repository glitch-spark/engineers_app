# Caller Logins on Manage Callers — Website Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Admins and interview managers can create, reset, close and reopen an external caller's desktop app login from the Manage callers page, and can create the login when adding a caller.

**Architecture:** The backend owns the login (on the caller record). The page shows the login state the API sends for managers and calls one new route, `PUT /callers/{id}/login`. No new page, no new state store: the existing SWR caller list is refreshed after each action.

**Tech Stack:** React 18, TypeScript, Vite, SWR, Tailwind classes already used on the page, Vitest + Testing Library (jsdom).

**Spec:** `../../../backend-caller-access/docs/superpowers/specs/2026-12-05-caller-desktop-access-design.md` (absolute: `C:\Users\Administrator\Downloads\engineer - Copy\wt\backend-caller-access\docs\superpowers\specs\2026-12-05-caller-desktop-access-design.md`), section 7.

## Global Constraints

- Working copy: `C:\Users\Administrator\Downloads\engineer - Copy\wt\app-caller-access`, branch `feat/caller-desktop-access`. Touch nothing outside it. `node_modules` is a link to another checkout: do not run `npm install`, `npm ci` or add dependencies.
- Commit locally at the end of each task. **Never push, open a pull request, or create or switch branches.**
- Checks: `npx vitest run <file>` for one file; `npm test` for everything; `npm run lint` (type check). Run the full `npm test` once before starting to learn the baseline (known noise: `ResizeObserver` errors from `AiUsageCard` tests) and again at the end; no new failure is acceptable.
- API contract (already implemented in the backend working copy, read `app/routers/callers.py` there if in doubt):
  - `GET /callers` → for managers, external callers carry `login: { state: 'none' | 'temporary' | 'active' | 'closed', lastLoginAt: string | null }`. Non-managers and platform users have no `login` key.
  - `POST /callers` body may add `login: boolean` and `password: string`.
  - `PUT /callers/{id}/login` body `{ action: 'set' | 'close' | 'reopen', password?: string }` → the caller entry (with `login`). A blank password on `set` means `123456`. Errors come back as `{ error: string }` and `notify.error(err, fallback)` shows them.
- Default password shown in the UI: `123456` (constant `DEFAULT_CALLER_PASSWORD`). A caller signs in to the desktop app with their caller name and that password.
- Copy is plain and short, sentence case, no exclamation marks. Follow the page's existing patterns (`ActionMenu`, `Modal`, `SidePanel`, `badge` chips, `notify`).
- An older backend sends no `login` key: the page must then show no "App login" column and no login actions (never a column of "No login" that is wrong).

## Review Focus

1. Backend not updated yet (no `login` key on any caller) → no column, no menu items, add panel has no login checkbox effect that errors. Test in Task 1.
2. Archived caller → login actions still work from the menu (a manager may want to close it), and the chip is shown dimmed like the rest of the row. Test in Task 1.
3. Double click on the dialog's confirm button → one request. Test in Task 1.
4. Server rejects the password (400 `Password must be 6 to 72 characters.`) → the dialog stays open and shows the server's text. Test in Task 1.
5. A non-manager never sees login state or actions. Test in Task 1.

---

### Task 1: Login state column, row actions and the password dialog

**Files:**
- Modify: `src/api/endpoints.ts` (callers section), `src/pages/interviews/CallersDirectory.tsx`
- Create: `src/components/interview/CallerLoginDialog.tsx`, `src/lib/callerLogin.ts`
- Test: `src/pages/interviews/CallersDirectory.test.tsx` (extend), `src/lib/callerLogin.test.ts`

**Interfaces:**
- Produces:

```ts
// src/api/endpoints.ts
export type CallerLoginState = 'none' | 'temporary' | 'active' | 'closed';
export interface CallerLogin { state: CallerLoginState; lastLoginAt: string | null }
export interface Caller { /* existing fields */ login?: CallerLogin }   // managers + external callers only
export const DEFAULT_CALLER_PASSWORD = '123456';
export const setCallerLogin = (id: string, body: { action: 'set' | 'close' | 'reopen'; password?: string }) =>
  putJSON<Caller>(`/callers/${id}/login`, body);

// src/lib/callerLogin.ts
export function loginChip(login: CallerLogin): { label: string; tone: 'neutral' | 'success' | 'warning'; title: string }
//  none      → { label: 'No login',           tone: 'neutral', title: 'Cannot sign in to the desktop app' }
//  temporary → { label: 'Temporary password', tone: 'warning', title: 'Has not changed the password a manager set' }
//  active    → { label: 'Active',             tone: 'success', title: lastLoginAt ? `Last sign-in ${<local date>}` : 'Has not signed in yet' }
//  closed    → { label: 'Closed',             tone: 'neutral', title: 'Sign-in is closed' }
export function loginActions(login: CallerLogin): Array<'create' | 'reset' | 'close' | 'reopen'>
//  none → ['create']; temporary/active → ['reset', 'close']; closed → ['reset', 'reopen']

// src/components/interview/CallerLoginDialog.tsx
export default function CallerLoginDialog(props: {
  caller: Caller;                 // must have caller.login
  mode: 'create' | 'reset';
  onClose: () => void;
  onSaved: () => void;
}): JSX.Element
```

Page behaviour:

- Column "App login" (managers only, and only when at least one loaded caller has a `login` key), placed after "Slack". One chip per row from `loginChip`; clicking the chip opens the dialog (`create` when the state is `none`, otherwise `reset`).
- Row menu (after "Edit"), from `loginActions`: "Create login", "Reset password", "Close login", "Reopen login". Close and Reopen call `setCallerLogin` directly, then `notify.success('<name> can no longer sign in')` / `notify.success('<name> can sign in again')` and refresh (`changed()`); failures use `notify.error(err, 'Failed to close the login')` / `'Failed to reopen the login'`.
- Dialog (`Modal`): title "Create a login for <name>" / "Reset <name>'s password". Body: one line "They sign in to the desktop app with the name **<name>** and this password, and can change it in Settings." A text input labelled "Password", prefilled with `DEFAULT_CALLER_PASSWORD`, with the hint "6 characters or more." Buttons "Cancel" and "Create login" / "Reset password". Submit → `setCallerLogin(id, { action: 'set', password })`; success → `notify.success('Login created for <name>')` / `'Password reset for <name>'`, `onSaved()`, `onClose()`; failure → keep the dialog open and show the server's message under the field (`role="alert"`). The confirm button is disabled while the request runs and while the password is shorter than 6 characters.

- [ ] **Step 1: Write the failing tests.**

`src/lib/callerLogin.test.ts`:

```ts
it('maps each state to a chip', () => {
  expect(loginChip({ state: 'none', lastLoginAt: null }).label).toBe('No login');
  expect(loginChip({ state: 'temporary', lastLoginAt: null })).toMatchObject({ label: 'Temporary password', tone: 'warning' });
  expect(loginChip({ state: 'active', lastLoginAt: null }).title).toBe('Has not signed in yet');
  expect(loginChip({ state: 'active', lastLoginAt: '2026-12-01T10:00:00Z' }).title).toMatch(/^Last sign-in /);
  expect(loginChip({ state: 'closed', lastLoginAt: null }).label).toBe('Closed');
});
it('offers the actions that fit the state', () => {
  expect(loginActions({ state: 'none', lastLoginAt: null })).toEqual(['create']);
  expect(loginActions({ state: 'temporary', lastLoginAt: null })).toEqual(['reset', 'close']);
  expect(loginActions({ state: 'active', lastLoginAt: null })).toEqual(['reset', 'close']);
  expect(loginActions({ state: 'closed', lastLoginAt: null })).toEqual(['reset', 'reopen']);
});
```

Add to `src/pages/interviews/CallersDirectory.test.tsx` (add `setCallerLogin: vi.fn()` to the hoisted mocks; `const withLogin = (c, state) => ({ ...c, login: { state, lastLoginAt: null } })`):

```ts
it('shows the App login column and a chip per state for managers', ...)
  // callers: omar none, lee temporary, Zed active, Kim closed → header "App login"; rows show "No login", "Temporary password", "Active", "Closed"
it('hides the column and login actions when the server sends no login (older backend)', ...)
  // default fixtures (no login key) → no "App login" header; the Omar menu has no "Create login"
it('hides login state from non-managers', ...)            // canManage false, callers without login → no header
it('creates a login with the default password', ...)
  // Omar menu → "Create login" → dialog shows "123456" → click "Create login" → setCallerLogin('c1', { action: 'set', password: '123456' }); list refetched
it('resets a password with a typed one', ...)             // Lee (temporary) → "Reset password", type "new-pass-9" → { action: 'set', password: 'new-pass-9' }
it('keeps the dialog open and shows the server message on a rejected password', ...)
  // setCallerLogin rejects with new Error('Password must be 6 to 72 characters.') → alert has that text; dialog still open
it('sends one request for a double click', ...)           // unresolved promise; two clicks → called once
it('closes and reopens a login from the row menu', ...)   // active → "Close login" → { action: 'close' }; closed → "Reopen login" → { action: 'reopen' }
it('offers login actions on an archived caller', ...)     // tick "Show archived"; archived caller with login active → menu has "Close login"
it('disables the confirm button for a password under 6 characters', ...)
```

- [ ] **Step 2: Run them and see them fail** — `npx vitest run src/lib/callerLogin.test.ts src/pages/interviews/CallersDirectory.test.tsx`.
- [ ] **Step 3: Implement** the API additions, `callerLogin.ts`, `CallerLoginDialog.tsx`, and the column, chip and menu items in `CallersDirectory.tsx` (the `cols` count grows by one when the column shows).
- [ ] **Step 4: Run the two test files, then `npm run lint` and `npm test`.** Expected: all new tests pass; no new failure against the baseline.
- [ ] **Step 5: Commit** — `git add -A`, then one local commit in this repo's message style, ending with the line `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Do not push.

---

### Task 2: Create the login while adding a caller

**Files:**
- Modify: `src/api/endpoints.ts` (`createCaller` body type), `src/components/interview/CallerEditPanel.tsx`
- Test: `src/components/interview/CallerEditPanel.test.tsx` (create)

**Interfaces:**
- Consumes: Task 1 (`DEFAULT_CALLER_PASSWORD`).
- Produces: `createCaller(body: { name: string; color?: CallerColor; login?: boolean; password?: string })`.

Panel behaviour (add mode only, `caller === null`):

- A checkbox "Create a desktop app login", checked by default. Under it, while checked, a "Password" text input prefilled with `DEFAULT_CALLER_PASSWORD` and the hint "They sign in with their name and this password, and can change it in Settings."
- Submit sends `{ name, color, login: true, password }` when checked, `{ name, color }` when not. "Add caller" is disabled while the box is checked and the password is shorter than 6 characters.
- Edit mode is unchanged (login actions live on the table).

- [ ] **Step 1: Write the failing tests** in `src/components/interview/CallerEditPanel.test.tsx` (mock `../../api/endpoints` and `../../lib/notify` like the directory test; render inside `SWRConfig`):

```ts
it('adds a caller with a login by default', ...)
  // type name "Gemrun", submit → createCaller({ name: 'Gemrun', color: <default colour>, login: true, password: '123456' })
it('adds a caller without a login when the box is unticked', ...)   // body has no login and no password keys
it('sends a typed password', ...)
it('blocks Add caller for a password under 6 characters', ...)
it('shows no login box when editing', ...)                           // caller = an existing external caller
```

- [ ] **Step 2: Run them and see them fail** — `npx vitest run src/components/interview/CallerEditPanel.test.tsx`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the file, then `npm run lint` and `npm test`.**
- [ ] **Step 5: Commit** — `git add -A`, then one local commit in this repo's message style, ending with the line `Co-Authored-By: Claude Fable 5.2 <noreply@anthropic.com>`. Do not push.
