# Cover letter download (.txt / .pdf) — design

**Date:** 2026-12-19 · **Size:** small change · **Approved by the user in chat**

## Why
People attach the cover letter as a file on applications that want an upload instead of a text box. Today the letter
can only be copied. The file should sit next to the resume it belongs to, so one application's files are in one place.

## What
- Next to "Copy cover letter" (and Regenerate), two outline buttons: **Download .txt** and **Download .pdf**.
- They show only once a letter exists (the same rule as Copy). Each is busy while it saves, can't be pressed twice,
  and is off while a new letter is being written (it would save the old one).
- Where the file goes: the **same folder as the resume**: `<picked folder>/<Profile>/<Company>/Cover letter.txt|.pdf`,
  next to `Resume.pdf`. The folder is the one picked for resume downloads this session; if none is picked yet, the
  folder picker opens (as it does for resumes). Cancelling the picker saves nothing and says nothing.
- Browsers without folder access (Firefox/Safari): a normal browser download named `<Company> - Cover letter.txt|.pdf`.
- Toast on a folder save: `Saved to <folder>/<Profile>/<Company>/Cover letter.pdf`. Errors: the existing error toast.
- The block is shared, so the buttons show on the Generated resumes panel and the Jobs page job panel alike.

## Rules
- `<Profile>/<Company>` must match the backend's `_job_archive_path` exactly (`app/routers/resume.py`): each name is
  stripped, runs of `\ / control <>:"|?*` become `_`, leading/trailing dots and spaces are trimmed, empty → `profile` /
  `company`, cut to 120 characters. Otherwise the letter lands in a sibling folder.
- .txt = the letter exactly as copied, UTF-8.
- .pdf = US Letter, 11 pt sans real text (ATS-readable), 1-inch margins, the letter's own paragraphs and line
  breaks, flowing onto more pages when long. jsPDF is already a dependency and is loaded on click only.
  Built-in Helvetica when the letter fits Windows-1252 (small file); otherwise Liberation Sans (Helvetica's metrics,
  OFL, already shipped inside pdfjs-dist) is embedded, so names like Łukasz/Şahin and arrows come out as written
  (review finding: jsPDF garbles non-cp1252 lines in Helvetica). Look-alike hyphens/spaces become plain ones in the
  PDF only. CJK and emoji are still not covered.

## Approaches
- **A (picked): same folder as the resume, built in the browser.** No backend change; folder naming mirrored.
- B: always a plain browser download. Simpler, but the files don't end up with the resumes. Rejected by the user.
- C: backend builds the PDF and sends `X-Folder`. One source of truth for the folder, but a backend change and deploy
  for a file the browser can make itself; not worth it.

## Left to the builder
Button icons, the exact PDF line height, the fallback filename cleaning.
