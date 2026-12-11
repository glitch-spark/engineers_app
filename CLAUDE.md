# engineers_app — rules for Claude Code and every developer

Vite + React 18 + Tailwind 3 SPA (not Next.js). Data via SWR + typed helpers in `src/api/endpoints.ts`.
Router: react-router v6 `<Routes>` in `src/App.tsx`. Chrome: `Topbar` + `Sidebar` (`AppShell`), page title row = `PageHeader`.
More conventions: `AGENTS.md`, `.cursor/rules/`.

## Rule 1 — Modern Web Guidance is mandatory for web UI work

Any change to HTML/JSX markup, CSS/Tailwind, or client-side JS behaviour (dialogs, popovers, menus, forms, validation,
loading states, animation, scrolling, tables, dark mode, accessibility, performance, dates/timezones, sanitizing HTML)
MUST follow Google Chrome's **Modern Web Guidance**, installed in this repo as the project skill
`.claude/skills/modern-web-guidance/` (v1.0.4, Apache-2.0).

1. **Search first**, before writing code: `npx -y modern-web-guidance@latest search "<2-5 word capability>"`
   (Windows: `npx.cmd`). Generic queries, no framework or app names: `"loading button spinner"`, `"confirm dialog"`.
2. **Retrieve** the matching guide(s) plus the discipline guide that applies (`html`, `css`, `forms`, `accessibility`,
   `performance`, `motion`, …): `npx -y modern-web-guidance@latest retrieve "<id>[,<id>]"`. Offline: the same guides
   are plain markdown in `.claude/skills/modern-web-guidance/guides/<area>/<id>.md`.
3. **Apply and verify** the pattern in React/Tailwind form (keep the modern feature; adapt the syntax). Mention
   Modern Web Guidance in the PR description when a guide shaped the code.
4. For a repo-wide modernization pass only: `npx -y modern-web-guidance@latest legacy-scan src --json`, then verify each
   finding against its keepWhen/dropWhen rubric before changing code.

**Browser support policy:** Baseline *Widely available* features need no fallback. *Newly available* or
limited-availability features only as progressive enhancement (`@supports`, feature detection) with the guide's
lightweight fallback. No polyfill or new dependency for a platform feature without asking the team first.
Telemetry is off for the whole team via `.mwgrc` (`"telemetry": false`); keep it that way.

Legacy patterns that are not allowed in new code: `window.confirm/alert/prompt` (use `useConfirmDialog`),
clickable `div`/`tr` without a real `<button>`/`<a>`, Enter-key handlers that ignore `e.nativeEvent.isComposing`,
`[...arr].sort()`/`.reverse()` copies (use `toSorted()`/`toReversed()`), `100vh` for full-height layouts (use `dvh`),
animating `width/height/top/left` (animate `transform`/`opacity`), motion without a `prefers-reduced-motion` path,
`dangerouslySetInnerHTML` without DOMPurify, password inputs without an `autocomplete` token.

## Rule 2 — One consistent UI/UX across the whole frontend

Read **`docs/ui-ux-guidelines.md`** before any UI change and follow it. The short version:

- Reuse the shared primitives instead of hand-rolling: `Button` (variants + `busy`), `Spinner`, `LoadingState`,
  `EmptyState`, `ErrorState`, `TableStateRow` (`src/components/`), `useAsyncAction` (`src/lib/`), `useConfirmDialog`,
  `Modal`, `SidePanel`, `ConfirmDialog`, `PageHeader`, `Pagination`, `Segmented`, `Select`, and the `src/index.css`
  component classes (`btn*`, `input`, `select`, `panel`, `table-wrap`, `badge-*`, `empty-state`, …).
- **Every async action shows it is working** (button disabled + spinner + "…ing" label, `aria-busy`) and cannot be
  fired twice. **Every data view has three states**: loading (skeleton/`LoadingState`), error (`ErrorState` with
  Retry — never an empty state for a failed request) and empty (`EmptyState`). Refetches keep the previous data on
  screen (`keepPreviousData`), they don't blank the page.
- Colours: zinc neutrals + sky accent; emerald/amber/red only for status. Every light class has a `dark:` pair.
- Copy: sentence case, one verb per action ("Delete" destroys, "Remove" takes out of a list), "…ing" busy labels,
  no raw technical text (HTTP codes, env var names) in the UI.
- Motion is subtle (150–300 ms, `transform`/`opacity` only) and respects `prefers-reduced-motion`.
- Check every UI change at 1440 px light, 1440 px dark and 390 px wide, with a slow network, a failing request and an
  empty result, using the keyboard only once.

## Commands

- `npm run dev` · `npm run build` (`tsc -b && vite build`) · `npm run lint` (`tsc -b --noEmit`)
- Tests: `npx vitest run <files>` (jsdom per file via `// @vitest-environment jsdom`), `npm run test:node`.
- This dev box has 4 GB RAM shared with a production database: run the test files that cover your change, not the
  whole suite, and run the full suite with
  `npx vitest run --poolOptions.forks.maxForks=2 --poolOptions.forks.minForks=1`.

## Git

- Push and open PRs only on `glitch-spark/engineers_app`; base branch `main`. Never push to `bcano-office`.
