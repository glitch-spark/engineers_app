# Cover letter download Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Download .txt" and "Download .pdf" next to "Copy cover letter", saved into the resume's own folder.

**Architecture:** A small lib (`src/lib/coverLetterFile.ts`) names the folder like the backend, builds the file and
writes it through the existing `downloadDir` folder helpers; `CoverLetterSection` gets two buttons on `useAsyncAction`.

**Tech Stack:** React 18, TypeScript, Vitest + Testing Library, jsPDF (already installed, loaded on demand).

**Spec:** `docs/superpowers/specs/2026-12-19-cover-letter-download-design.md`

## Global Constraints
- No new dependency, no backend change.
- Folder = backend `_job_archive_path`; file names `Cover letter.txt` / `Cover letter.pdf`.
- Copy is sentence case; buttons use the shared `Button` with `busy`.

## Review Focus
- Company names with `/`, `:`, trailing dots or non-Latin letters: folder must match the resume's (test in Task 1).
- Picker cancelled: no file, no toast (Task 1 + 2).
- Saved folder gone stale (moved/deleted): reset and ask once more, like resumes (Task 1).
- Regenerating while a download is pressed: buttons off while writing (Task 2).
- Smart quotes and dashes in the letter survive in the PDF text (Task 1, text extracted from the PDF).

---

### Task 1: `src/lib/coverLetterFile.ts`

**Interfaces — Produces:**
- `resumeFolder(job: { profileName?: string | null; companyName?: string | null }): string`
- `coverLetterPdf(text: string): Promise<Blob>`
- `type CoverLetterSave = { mode: 'folder'; path: string } | { mode: 'download'; filename: string } | { mode: 'cancelled' }`
- `saveCoverLetter(job, text: string, format: 'txt' | 'pdf'): Promise<CoverLetterSave>`

- [ ] Tests (`src/lib/coverLetterFile.test.ts`): folder parity cases; PDF is Letter-size and its extracted text holds
  the paragraphs and `’ “ ” —`; long letter → 2+ pages; folder save writes `<Profile>/<Company>/Cover letter.txt` with
  the exact text into a fake directory handle and returns `path` with the folder name; cancelled → `{mode:'cancelled'}`
  and nothing written; stale handle → reset + one retry; no folder access → browser download `Acme - Cover letter.pdf`.
- [ ] Run, see them fail; implement; run, see them pass; commit.

### Task 2: buttons in `CoverLetterSection`

- [ ] Tests (`ApplicationQuestions.test.tsx`): no download buttons before a letter exists; with one, both show and
  call `saveCoverLetter` with the letter and the format; folder save toasts `Saved to …`; cancelled toasts nothing;
  both are disabled while Regenerate is writing.
- [ ] Run, fail; implement; run, pass; tsc; commit.
