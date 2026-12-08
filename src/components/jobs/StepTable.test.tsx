// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';

window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never; // the Toaster
import StepTable from './StepTable';
import { notify } from '../../lib/notify';

const api = vi.hoisted(() => ({ listAllJobRows: vi.fn(), listJobRows: vi.fn(), setJobRowHidden: vi.fn(), tailorAllJobApplies: vi.fn(), getJobApplyRow: vi.fn(), getJobRow: vi.fn(), cancelJobApplyTailoring: vi.fn(), retryJobApplyRun: vi.fn(), getResumeJob: vi.fn(), regenerateCoverLetter: vi.fn(), listResumeModels: vi.fn(), setJobRowsReady: vi.fn(), setJobRowReady: vi.fn() }));
const dl = vi.hoisted(() => ({ saveResumesAcross: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../jobApplies/download', () => dl);
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../jobApplies/ExportSheetDialog', () => ({ default: ({ open, runId, scope }: { open: boolean; runId: string[]; scope?: unknown }) => (open ? <p>export dialog {runId.join('+')} {JSON.stringify(scope)}</p> : null) }));

const prof = (name: string, state: string, extra = {}) => ({ accountId: name, name, state, score: 70, file: null, tailoredJobId: null, appliedAt: null, ...extra });
const job = (id: string, company: string, profiles: unknown[]) => ({ rowId: id, url: `https://x/${id}`, company, title: 'Engineer', location: 'Remote', postedDate: null, companySize: null, checks: [], topScore: 80, origin: 'scrape', hidden: false, profiles });
const page = (items: unknown[], hidden = 0) => ({ runId: 'r1', minMatch: 80, items, counts: { ready: items.length, tailored: 0, applied: 0, hidden } });

const renderTable = (step: 'ready' | 'tailored' | 'ready_to_apply' | 'applied' = 'ready', onChanged = vi.fn()) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <StepTable day="2026-12-07" runId="r1" step={step} minMatch={80} modelCostUsd={0.05} onChanged={onChanged} />
  </SWRConfig>,
);
const noCoverLetter = () => {
  for (const [, body] of api.tailorAllJobApplies.mock.calls) expect(body.coverLetter).not.toBe(true);
  for (const [parts] of dl.saveResumesAcross.mock.calls) expect(JSON.stringify(parts)).not.toContain('coverLetter');
};

beforeEach(() => {
  api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'needs_tailor')]), job('b', 'Beta', [prof('Raj', 'fixed', { score: 90 })])]));
  api.tailorAllJobApplies.mockResolvedValue({ queued: 2, skippedCap: 0, skipped: 0 });
  api.setJobRowHidden.mockResolvedValue({ rowId: 'a', hidden: true });
});
afterEach(() => { noCoverLetter(); cleanup(); vi.clearAllMocks(); vi.useRealTimers(); });

describe('StepTable', () => {
  it('opens the side panel from a job row and its Tailor reuses the table handler', async () => {
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockResolvedValue(job('a', 'Acme', [prof('Ana', 'needs_tailor')]));
    renderTable();
    fireEvent.click(await screen.findByRole('button', { name: 'Engineer at Acme' }));
    expect(await screen.findByRole('region', { name: 'Ana profile' })).toBeTruthy();
    api.listJobRows.mockResolvedValue(page([job('b', 'Beta', [prof('Raj', 'fixed', { score: 90 })])])); // 'a' leaves the tab
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tailor' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a'] }));
    // the row leaves this tab after tailoring, yet the panel stays on it
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Engineer at Acme' })).toBeNull());
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('Prepare: no "Cover letter & questions" row button; the row and a chip open the panel (a chip at that profile)', async () => {
    const ana = prof('Ana', 'needs_tailor');
    const raj = prof('Raj', 'tailored', { tailoredJobId: 'j2', file: 'Raj.pdf' });
    const lee = prof('Lee', 'tailored', { tailoredJobId: 'j3', file: 'Lee.pdf' });
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockResolvedValue(job('a', 'Acme', [ana, raj, lee]));
    api.listResumeModels.mockResolvedValue({ task: 'cover_letter', defaultId: 'm1', providers: [{ id: 'anthropic', label: 'Anthropic' }], models: [{ id: 'm1', label: 'Claude Opus 5.5', provider: 'anthropic', tier: 'premium', bestFor: '', estCostUsd: null, isDefault: true, recommended: true, tag: '' }] });
    api.getResumeJob.mockResolvedValue({ _id: 'x', status: 'completed', screeningPairs: [], coverLetterText: '' });
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [ana, raj, lee])]));
    renderTable('tailored');
    await screen.findAllByRole('button', { name: 'Engineer at Acme' });
    expect(screen.queryByRole('button', { name: 'Cover letter & questions' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Engineer at Acme' }));
    expect(await screen.findByRole('region', { name: 'Raj profile' })).toBeTruthy();
    cleanup();
    renderTable('tailored');
    fireEvent.click(await screen.findByRole('button', { name: /Lee ✓ tailored/ }));
    expect((await screen.findByRole('region', { name: 'Lee profile' })).getAttribute('data-focused')).toBe('true');
    expect(screen.getByRole('region', { name: 'Raj profile' }).getAttribute('data-focused')).toBeNull();
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
    cleanup();
    renderTable('ready');
    await screen.findAllByRole('button', { name: 'Engineer at Acme' });
    expect(screen.queryByRole('button', { name: 'Cover letter & questions' })).toBeNull();
  });

  it('the whole row opens the panel (click or Enter); checkbox, buttons and links keep their own action', async () => {
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockResolvedValue(job('a', 'Acme', [prof('Ana', 'needs_tailor')]));
    renderTable();
    const row = (await screen.findByText('Acme · Remote')).closest('tr')!;
    fireEvent.click(within(row).getByRole('checkbox', { name: 'Select Acme' }));
    fireEvent.click(within(row).getByRole('button', { name: 'Tailor' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalled());
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(row).getByText('Acme · Remote'));
    expect(await screen.findByRole('dialog')).toBeTruthy();
    cleanup();
    renderTable();
    const row2 = (await screen.findByText('Beta · Remote')).closest('tr')!;
    api.getJobRow.mockResolvedValue(job('b', 'Beta', [prof('Raj', 'fixed', { score: 90 })]));
    fireEvent.keyDown(row2, { key: 'Enter' });
    expect(await screen.findByRole('dialog')).toBeTruthy();
  });

  it('shows chips per tab: applied shows only applied profiles', async () => {
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'tailored', { appliedAt: new Date().toISOString() }), prof('Raj', 'tailored')])]));
    renderTable('applied');
    expect(await screen.findByText(/✓ Ana applied/)).toBeTruthy();
    expect(screen.queryByText(/Raj/)).toBeNull();
    cleanup();
    renderTable('tailored');
    expect(await screen.findByText('Raj ✓ tailored')).toBeTruthy();
    expect(screen.queryByText(/Ana/)).toBeNull();
  });

  it('shows the empty state per step', async () => {
    api.listJobRows.mockResolvedValue(page([]));
    renderTable('tailored');
    expect(await screen.findByText('Nothing to prepare yet. Jobs come here once a profile has a resume for them.')).toBeTruthy();
    cleanup();
    renderTable('ready_to_apply');
    expect(await screen.findByText('Nothing ready to apply. Mark jobs ready in Prepare.')).toBeTruthy();
  });

  it('Tailor on a row tailors just that row, disabled while tailoring', async () => {
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'needs_tailor')]), job('b', 'Beta', [prof('Raj', 'tailoring')])]));
    renderTable();
    fireEvent.click(await screen.findByRole('button', { name: 'Tailor' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a'] }));
    expect((screen.getByRole('button', { name: 'Tailoring…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Tailor selected calls tailorAll with those rowIds', async () => {
    renderTable();
    fireEvent.click(await screen.findByLabelText('Select Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Tailor 1' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['b'] }));
  });

  it('Tailor all shows the dry-run count and cost and queues only after confirm', async () => {
    renderTable();
    fireEvent.click(await screen.findByRole('button', { name: 'Tailor all 2' }));
    expect(await screen.findByText('Tailor 2 resumes for 2 jobs · about $0.10')).toBeTruthy();
    expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(1);
    expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a', 'b'], dryRun: true });
    fireEvent.click(screen.getByRole('button', { name: 'Yes, tailor' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(2));
    expect(api.tailorAllJobApplies).toHaveBeenLastCalledWith('r1', { rowIds: ['a', 'b'] });
  });

  it('Download saves the selected rows; Download all saves every row', async () => {
    renderTable('tailored');
    fireEvent.click(await screen.findByLabelText('Select Acme'));
    fireEvent.click(screen.getByRole('button', { name: 'Download 1' }));
    expect(dl.saveResumesAcross).toHaveBeenCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Ana'] } } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Download all 2 jobs' }));
    expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Ana'], b: ['Raj'] } } }]);
    fireEvent.click(screen.getAllByRole('button', { name: 'PDFs ↓' })[1]);
    expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { b: ['Raj'] } } }]);
  });

  it('Open posting opens the url in a new tab', async () => {
    renderTable('tailored');
    const links = await screen.findAllByRole('link', { name: 'Open posting ↗' });
    expect(links[0].getAttribute('href')).toBe('https://x/a');
    expect(links[0].getAttribute('target')).toBe('_blank');
  });

  it('Export to sheet opens the export dialog for the run', async () => {
    renderTable('tailored');
    fireEvent.click(await screen.findByLabelText('Select Acme'));
    fireEvent.click(screen.getByRole('button', { name: 'Export to sheet' }));
    expect(screen.getByText('export dialog r1 {"rowProfiles":{"a":["Ana"]},"appliedOnly":false}')).toBeTruthy();
  });

  it('Applied downloads and exports only the applied profiles of each row', async () => {
    const at = new Date().toISOString();
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'tailored', { appliedAt: at }), prof('Raj', 'tailored')]), job('b', 'Beta', [prof('Raj', 'tailored', { appliedAt: at })])]));
    renderTable('applied');
    fireEvent.click(await screen.findByRole('button', { name: 'Download all 2 jobs' }));
    expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Ana'], b: ['Raj'] } } }]);
    fireEvent.click(screen.getAllByRole('button', { name: 'PDFs ↓' })[0]);
    expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Ana'] } } }]);
    fireEvent.click(screen.getByLabelText('Select Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Export to sheet' }));
    expect(screen.getByText('export dialog r1 {"rowProfiles":{"b":["Raj"]},"appliedOnly":true}')).toBeTruthy();
  });

  it('Hide for me hides the selected rows, and Hidden lets you unhide', async () => {
    const onChanged = vi.fn();
    renderTable('ready', onChanged);
    fireEvent.click(await screen.findByLabelText('Select Acme'));
    api.listJobRows.mockResolvedValue(page([job('b', 'Beta', [prof('Raj', 'fixed')])], 1));
    fireEvent.click(screen.getByRole('button', { name: 'Hide for me' }));
    await waitFor(() => expect(api.setJobRowHidden).toHaveBeenCalledWith('a', true));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    api.listJobRows.mockResolvedValue({ ...page([{ ...job('a', 'Acme', [prof('Ana', 'needs_tailor')]), hidden: true }]), counts: { ready: 1, tailored: 0, applied: 0, hidden: 1 } });
    fireEvent.click(await screen.findByRole('button', { name: 'Hidden (1)' }));
    fireEvent.click(await screen.findByLabelText('Select Acme'));
    fireEvent.click(screen.getByRole('button', { name: 'Unhide 1' }));
    await waitFor(() => expect(api.setJobRowHidden).toHaveBeenCalledWith('a', false));
    expect(api.listJobRows).toHaveBeenCalledWith('2026-12-07', 'hidden', 'r1', { profile: '' });
  });

  it('polls every 5 s while a profile is tailoring and stops when none is', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'tailoring')])]));
    renderTable();
    await screen.findByText('Ana · tailoring…');
    const n = api.listJobRows.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    expect(api.listJobRows.mock.calls.length).toBeGreaterThan(n);
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'tailored')])]));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    await screen.findByText('Ana ✓ tailored');
    const m = api.listJobRows.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(api.listJobRows.mock.calls.length).toBe(m);
  });

  it('polls while the run is still scoring (no profile tailoring) and stops once it is done', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.listJobRows.mockResolvedValue({ ...page([]), runStatus: 'running' });
    const onChanged = vi.fn();
    renderTable('ready', onChanged);
    await screen.findByText('Nothing needs tailoring right now.');
    const n = api.listJobRows.mock.calls.length;
    api.listJobRows.mockResolvedValue({ ...page([job('a', 'Acme', [prof('Ana', 'needs_tailor')])]), runStatus: 'done' });
    await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
    expect(api.listJobRows.mock.calls.length).toBeGreaterThan(n);
    await screen.findByText('Acme · Remote');
    const m = api.listJobRows.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20000); });
    expect(api.listJobRows.mock.calls.length).toBe(m);
  });

  it('at the daily limit says so instead of "Nothing to tailor", in the toast and the Tailor all check', async () => {
    const info = vi.spyOn(notify, 'info');
    api.tailorAllJobApplies.mockResolvedValue({ queued: 0, skippedCap: 3, skipped: 0 });
    renderTable();
    fireEvent.click(await screen.findByRole('button', { name: 'Tailor all 2' }));
    await waitFor(() => expect(info).toHaveBeenCalledWith('Daily limit reached · 3 not queued'));
    fireEvent.click(screen.getAllByRole('button', { name: 'Tailor' })[0]);
    await waitFor(() => expect(info).toHaveBeenCalledTimes(2));
    expect(info).toHaveBeenLastCalledWith('Daily limit reached · 3 not queued');
    api.tailorAllJobApplies.mockResolvedValue({ queued: 1, skippedCap: 2, skipped: 0 });
    fireEvent.click(screen.getByRole('button', { name: 'Tailor all 2' }));
    expect(await screen.findByText('Tailor 1 resume for 2 jobs · about $0.05 · 2 not queued (daily limit)')).toBeTruthy();
    info.mockRestore();
  });

  it('Ready has Cancel tailoring and Retry failed in its overflow menu', async () => {
    api.cancelJobApplyTailoring.mockResolvedValue({ cancelled: 2 });
    api.retryJobApplyRun.mockResolvedValue({ reset: 1 });
    renderTable();
    await screen.findByText('Acme · Remote');
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel tailoring' }));
    await waitFor(() => expect(api.cancelJobApplyTailoring).toHaveBeenCalledWith('r1'));
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Retry failed' }));
    await waitFor(() => expect(api.retryJobApplyRun).toHaveBeenCalledWith('r1'));
  });

  it('a failed tailoring shows on its chip', async () => {
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'failed')])]));
    renderTable();
    expect(await screen.findByText('Ana · tailoring failed')).toBeTruthy();
  });

  it('columns: Job (title button, company · location, amber warning) · Match · Posted · Resume per profile; no Location column', async () => {
    const posted = new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10);
    api.listJobRows.mockResolvedValue(page([{ ...job('a', 'Acme', [prof('Ana', 'needs_tailor')]), postedDate: posted, checks: ['clearance', 'needs description'] }]));
    renderTable();
    await screen.findByRole('button', { name: 'Engineer at Acme' });
    const heads = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(heads).toEqual(expect.arrayContaining(['Job', 'Match', 'Posted', 'Resume per profile']));
    expect(heads).not.toContain('Location');
    expect(screen.getByText('Acme · Remote')).toBeTruthy();
    expect(screen.getByText('May need a security clearance · Needs description').className).toContain('amber');
    expect(screen.getByText(/^[23]d$/)).toBeTruthy();
  });

  it('Match is green at or above the minimum only', async () => {
    api.listJobRows.mockResolvedValue(page([{ ...job('a', 'Acme', []), topScore: 80 }, { ...job('b', 'Beta', []), topScore: 70 }]));
    renderTable();
    expect((await screen.findByText('80')).className).toContain('emerald');
    expect(screen.getByText('70').className).not.toContain('emerald');
  });

  it('the main action of each tab is the green button; Open posting is an outline button', async () => {
    renderTable('ready');
    expect((await screen.findAllByRole('button', { name: 'Tailor' }))[0].className).toContain('btn-success');
    expect(screen.getByRole('button', { name: 'Tailor all 2' }).className).toContain('btn-success');
    cleanup();
    renderTable('tailored'); // Prepare's main action is Mark ready (bulk) and Ready to apply ✓ (panel): downloads are secondary
    expect((await screen.findAllByRole('button', { name: 'PDFs ↓' }))[0].className).toContain('btn-outline');
    expect(screen.getByRole('button', { name: 'Download all 2 jobs' }).className).toContain('btn-outline');
    expect(screen.getAllByRole('link', { name: 'Open posting ↗' })[0].className).toContain('btn-outline');
    cleanup();
    renderTable('applied');
    expect((await screen.findAllByRole('button', { name: 'PDFs ↓' }))[0].className).toContain('btn-success');
  });

  it('the bulk bar shows only while rows are selected, with Clear', async () => {
    renderTable('tailored');
    fireEvent.click(await screen.findByLabelText('Select Acme'));
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Mark ready (1)' }).className).toContain('btn-success');
    expect(screen.getByRole('button', { name: 'Download 1' }).className).toContain('btn-outline');
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
    expect(screen.queryByText('1 selected')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Export to sheet' })).toBeNull();
  });

  it('Mark ready marks every profile with a ready resume on the selected rows, per run, and says how many', async () => {
    vi.spyOn(notify, 'success').mockImplementation(() => '');
    api.setJobRowsReady.mockResolvedValue({ updated: 2, skipped: 0 });
    api.listJobRows.mockResolvedValue(page([
      job('a', 'Acme', [prof('Ana', 'tailored', { tailoredJobId: 't1' }), prof('Raj', 'fixed', { readyAt: '2026-12-07' }), prof('Lee', 'needs_tailor')]),
      job('b', 'Beta', [prof('Ana', 'fixed')]),
    ]));
    const onChanged = vi.fn();
    renderTable('tailored', onChanged);
    fireEvent.click(await screen.findByLabelText('Select all'));
    fireEvent.click(screen.getByRole('button', { name: 'Mark ready (2)' }));
    await waitFor(() => expect(api.setJobRowsReady).toHaveBeenCalledWith([{ rowId: 'a', accountId: 'Ana' }, { rowId: 'b', accountId: 'Ana' }], true));
    expect(api.setJobRowsReady).toHaveBeenCalledTimes(1); // one run
    await waitFor(() => expect(notify.success).toHaveBeenCalledWith('Marked 2 resumes ready to apply'));
    expect(onChanged).toHaveBeenCalled();
  });

  describe('Ready to apply', () => {
    const item = (rowId: string, who: string, extra = {}) => ({ ...job(rowId, 'Acme', [prof(who, 'tailored', { tailoredJobId: `t-${who}`, file: `${who}.pdf`, readyAt: '2026-12-07', score: who === 'Ana' ? 91 : 70 })]), accountId: who, coverLetter: false, answers: 0, ...extra });
    beforeEach(() => {
      api.listJobRows.mockResolvedValue({ ...page([item('a', 'Ana', { coverLetter: true }), item('a', 'Raj', { answers: 2 })]), counts: { ready: 0, tailored: 0, ready_to_apply: 2, applied: 0, hidden: 0 } });
      api.getResumeJob.mockImplementation(async (id: string) => ({ _id: id, status: 'completed', coverLetterText: id === 't-Ana' ? 'Dear Acme' : '', screeningPairs: id === 't-Raj' ? [{ question: 'Why?', answer: 'Fit.' }] : [] }));
      api.setJobRowsReady.mockResolvedValue({ updated: 1, skipped: 0 });
      Object.assign(navigator, { clipboard: { writeText: vi.fn().mockResolvedValue(undefined) } });
    });

    it('the same table shape as the other steps (select, Job, Match, Posted) plus Profile and Resume; a Bid Track note', async () => {
      renderTable('ready_to_apply');
      expect(await screen.findByText('Applied is recorded automatically by Bid Track.')).toBeTruthy();
      expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['', 'Job', 'Match', 'Posted', 'Profile', 'Resume', 'Actions']);
      expect(screen.getByText('Ana.pdf')).toBeTruthy();
      expect(screen.getByText('91')).toBeTruthy(); // that profile's Match
      expect(screen.getByRole('button', { name: 'Download all 2 PDFs' })).toBeTruthy(); // counts what it downloads
    });

    it('selection is per profile × job: Download and Undo ready act on the picked items', async () => {
      renderTable('ready_to_apply');
      fireEvent.click(await screen.findByLabelText('Select Acme for Raj'));
      expect(screen.getByText('1 selected')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Download 1' }));
      expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Raj'] } } }]);
      fireEvent.click(screen.getByRole('button', { name: 'Undo ready (1)' }));
      await waitFor(() => expect(api.setJobRowsReady).toHaveBeenCalledWith([{ rowId: 'a', accountId: 'Raj' }], false));
    });

    it('Copy cover letter / Copy answers copy from the resume; when there is none the reason shows as text, not a dead button', async () => {
      renderTable('ready_to_apply');
      expect(await screen.findAllByRole('button', { name: 'Copy cover letter' })).toHaveLength(1);
      expect(screen.getByText('No cover letter yet')).toBeTruthy();
      expect(screen.getByText('No answers yet')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Copy cover letter' }));
      await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Dear Acme'));
      fireEvent.click(screen.getByRole('button', { name: 'Copy answers' }));
      await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Why?\nFit.'));
      expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
    });

    it('Safari: with ClipboardItem the text goes in as a promise within the click', async () => {
      const write = vi.fn().mockResolvedValue(undefined);
      class Item { constructor(public parts: Record<string, Promise<Blob>>) {} }
      vi.stubGlobal('ClipboardItem', Item);
      Object.assign(navigator, { clipboard: { write, writeText: vi.fn() } });
      renderTable('ready_to_apply');
      fireEvent.click(await screen.findByRole('button', { name: 'Copy cover letter' }));
      expect(write).toHaveBeenCalledTimes(1); // synchronously, before the resume is fetched
      const blob = await (write.mock.calls[0][0][0] as Item).parts['text/plain'];
      expect(await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsText(blob); })).toBe('Dear Acme');
      vi.unstubAllGlobals();
    });

    it('PDF ↓ downloads that profile; Undo ready unmarks it; the row opens the panel at its profile', async () => {
      api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
      api.getJobRow.mockResolvedValue(job('a', 'Acme', [prof('Ana', 'tailored', { tailoredJobId: 't-Ana', readyAt: 'x' }), prof('Raj', 'tailored', { tailoredJobId: 't-Raj', readyAt: 'x' })]));
      renderTable('ready_to_apply');
      fireEvent.click(await screen.findByRole('button', { name: 'Download Raj PDF' }));
      expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Raj'] } } }]);
      fireEvent.click(screen.getAllByRole('button', { name: 'Undo ready' })[0]);
      await waitFor(() => expect(api.setJobRowsReady).toHaveBeenCalledWith([{ rowId: 'a', accountId: 'Ana' }], false));
      fireEvent.click(screen.getByText('Raj.pdf'));
      expect((await screen.findByRole('region', { name: 'Raj profile' })).getAttribute('data-focused')).toBe('true');
    });
  });

  it('with a filter on, the empty state says so and offers Clear filters', async () => {
    api.listJobRows.mockResolvedValue(page([]));
    const onClear = vi.fn();
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <StepTable day="2026-12-07" step="applied" minMatch={80} modelCostUsd={null} onChanged={vi.fn()} filtered onClearFilters={onClear} />
      </SWRConfig>,
    );
    expect(await screen.findByText(/No jobs match these filters/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalled();
  });

  async function dirtyPanel(step: 'ready' | 'tailored' = 'ready', extraItems: unknown[] = []) {
    const { useDiscardGuard } = await import('../jobScraper/useDiscardGuard');
    function Page() { const d = useDiscardGuard(); return <><StepTable day="all" step={step} minMatch={80} modelCostUsd={null} onChanged={vi.fn()} discard={d} />{d.dialog}</>; }
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockImplementation(async (id: string) => job(id, id === 'a' ? 'Acme' : 'Beta', [prof('Ana', 'tailored', { tailoredJobId: 't' }), prof('Raj', 'tailored', { tailoredJobId: 't2' })]));
    api.getResumeJob.mockResolvedValue({ _id: 't', status: 'completed', screeningPairs: [], coverLetterText: '' });
    api.listResumeModels.mockResolvedValue({ task: 'cover_letter', defaultId: 'm', providers: [], models: [] });
    api.listAllJobRows.mockResolvedValue({ minMatch: 80, runStatus: 'done', items: [{ ...job('a', 'Acme', [prof('Ana', 'tailored'), prof('Raj', 'tailored')]), runId: 'r1', day: '2026-12-07' }, ...extraItems],
      counts: { ready: 1, tailored: 0, applied: 0, hidden: 0 }, pagination: { page: 1, limit: 50, total: 60, totalPages: 2, hasNext: true, hasPrev: false } });
    render(<MemoryRouter><SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Page /></SWRConfig></MemoryRouter>);
    fireEvent.click(await screen.findByRole('button', { name: 'Engineer at Acme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'Changed' } });
  }

  it('closing a dirty panel asks exactly once (the panel\'s own confirm)', async () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
    await dirtyPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
    await waitFor(() => expect(screen.queryByLabelText('Description')).toBeNull());
    confirm.mockRestore();
  });

  it('changing page keeps the open panel and its edits (no discard prompt); a chip of the same job asks nothing', async () => {
    await dirtyPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Raj ✓ tailored' }));
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Changed');
  });

  it('unsaved work in the panel (description edit, pasted questions): another row asks "Discard changes?" first', async () => {
    const { useDiscardGuard } = await import('../jobScraper/useDiscardGuard');
    function Page() { const d = useDiscardGuard(); return <><StepTable day="2026-12-07" runId="r1" step="ready" minMatch={80} modelCostUsd={null} onChanged={vi.fn()} discard={d} />{d.dialog}</>; }
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockImplementation(async (id: string) => job(id, id === 'a' ? 'Acme' : 'Beta', [prof('Ana', 'needs_tailor')]));
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Page /></SWRConfig>);
    fireEvent.click(await screen.findByRole('button', { name: 'Engineer at Acme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'Changed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Engineer at Beta' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Cancel' }));
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Changed');
  });

  it('shows an error line when the rows fail to load', async () => {
    api.listJobRows.mockRejectedValue(new Error('nope'));
    renderTable();
    expect(await screen.findByText(/Couldn't load jobs: nope/)).toBeTruthy();
  });

  describe('All days', () => {
    const at = (j: object, runId: string, day: string) => ({ ...j, runId, day });
    const allPage = (items: unknown[], p = { page: 1, totalPages: 1 }) => ({
      minMatch: 80, runStatus: 'done', items, counts: { ready: items.length, tailored: 0, applied: 0, hidden: 0 },
      pagination: { ...p, limit: 50, total: items.length, hasNext: p.page < p.totalPages, hasPrev: p.page > 1 },
    });
    const renderAll = (step: 'ready' | 'tailored' = 'ready', dayLink = vi.fn((d: string) => ({ to: `/jobs?step=ready&day=${d}`, onClick: vi.fn() })), onCounts = vi.fn()) => {
      render(
        <MemoryRouter>
          <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
            <StepTable day="all" step={step} minMatch={80} modelCostUsd={0.05} onChanged={vi.fn()} profile="Ana" dayLink={dayLink} onCounts={onCounts} />
          </SWRConfig>
        </MemoryRouter>,
      );
      return dayLink;
    };
    beforeEach(() => {
      api.listAllJobRows.mockResolvedValue(allPage([
        at(job('a', 'Acme', [prof('Ana', 'needs_tailor')]), 'r1', '2026-12-07'),
        at(job('b', 'Beta', [prof('Ana', 'tailored', { tailoredJobId: 't' })]), 'r2', '2026-12-05'),
      ]));
    });

    it('lists every day with the filters, and a Day column whose link goes through the page guard', async () => {
      const dayLink = renderAll();
      const link = await screen.findByRole('link', { name: 'Sat 5 Dec' });
      expect(link.getAttribute('href')).toBe('/jobs?step=ready&day=2026-12-05'); // sets the Day filter, not a day page
      expect(screen.getAllByRole('columnheader').map((h) => h.textContent)).toContain('Day');
      expect(api.listAllJobRows).toHaveBeenCalledWith('ready', { profile: 'Ana', page: 1, limit: 50 });
      expect(api.listJobRows).not.toHaveBeenCalled();
      expect(dayLink).toHaveBeenCalledWith('2026-12-05');
    });

    it("Tailor all, Download and Export go to each job's own run", async () => {
      renderAll();
      fireEvent.click(await screen.findByRole('button', { name: 'Tailor all 2' }));
      await screen.findByText('Tailor 4 resumes for 2 jobs · about $0.20'); // 2 per run in the mock
      expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a'], dryRun: true });
      expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r2', { rowIds: ['b'], dryRun: true });
      fireEvent.click(screen.getByRole('button', { name: 'Yes, tailor' }));
      await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r2', { rowIds: ['b'] }));
      cleanup();
      renderAll('tailored');
      fireEvent.click(await screen.findByRole('button', { name: 'Download all 2 jobs' }));
      expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([
        { runId: 'r1', body: { rowProfiles: { a: ['Ana'] } } }, { runId: 'r2', body: { rowProfiles: { b: ['Ana'] } } },
      ]);
      fireEvent.click(screen.getByLabelText('Select all'));
      fireEvent.click(screen.getByRole('button', { name: 'Export to sheet' }));
      expect(screen.getByText('export dialog r1+r2 {"rowProfiles":{"a":["Ana"],"b":["Ana"]},"appliedOnly":false}')).toBeTruthy();
    });

    it("Cancel tailoring covers the listed days' runs", async () => {
      api.cancelJobApplyTailoring.mockResolvedValue({ cancelled: 1 });
      renderAll();
      await screen.findByText('Acme · Remote');
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel tailoring' }));
      await waitFor(() => expect(api.cancelJobApplyTailoring).toHaveBeenCalledTimes(2));
      expect(api.cancelJobApplyTailoring.mock.calls.map((c) => c[0])).toEqual(['r1', 'r2']);
    });

    it('reports its counts to the page (the tab pills)', async () => {
      const onCounts = vi.fn();
      renderAll('ready', undefined, onCounts);
      await waitFor(() => expect(onCounts).toHaveBeenCalledWith({ ready: 2, tailored: 0, applied: 0, hidden: 0 }));
    });

    it('when the jobs span more pages, bulk actions say they act on this page', async () => {
      api.listAllJobRows.mockResolvedValue({ ...allPage([at(job('a', 'Acme', [prof('Ana', 'needs_tailor')]), 'r1', '2026-12-07')], { page: 1, totalPages: 3 }), pagination: { page: 1, limit: 50, total: 120, totalPages: 3, hasNext: true, hasPrev: false } });
      renderAll();
      expect(await screen.findByRole('button', { name: 'Tailor 1 on this page' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      expect(await screen.findByRole('menuitem', { name: 'Cancel tailoring for days on this page' })).toBeTruthy();
      expect(screen.getByRole('menuitem', { name: 'Retry failed for days on this page' })).toBeTruthy();
      cleanup();
      api.listAllJobRows.mockResolvedValue({ ...allPage([at(job('b', 'Beta', [prof('Ana', 'tailored')]), 'r2', '2026-12-05')]), pagination: { page: 1, limit: 50, total: 120, totalPages: 3, hasNext: true, hasPrev: false } });
      renderAll('tailored');
      expect(await screen.findByRole('button', { name: 'Download 1 job on this page' })).toBeTruthy();
    });

    it('a tailor that fails for one run shows the partial result and the reason', async () => {
      api.tailorAllJobApplies.mockImplementation(async (id: string) => { if (id === 'r2') throw new Error('daily limit'); return { queued: 1, skippedCap: 0, skipped: 0 }; });
      renderAll();
      render(<Toaster />);
      fireEvent.click(await screen.findByLabelText('Select all'));
      fireEvent.click(screen.getByRole('button', { name: 'Tailor 2' }));
      expect(await screen.findByText('Queued 1 of 2 runs · 1 failed: daily limit')).toBeTruthy();
    });

    it('Cancel tailoring / Retry failed act on the runs (days) of the page and report a partial failure', async () => {
      api.listAllJobRows.mockResolvedValue({ ...allPage([at(job('a', 'Acme', []), 'r1', '2026-12-07'), at(job('b', 'Beta', []), 'r2', '2026-12-05')]), pagination: { page: 1, limit: 50, total: 120, totalPages: 3, hasNext: true, hasPrev: false } });
      api.cancelJobApplyTailoring.mockImplementation(async (id: string) => { if (id === 'r2') throw new Error('gone'); return { cancelled: 1 }; });
      renderAll();
      render(<Toaster />);
      await screen.findByText('Acme · Remote');
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel tailoring for days on this page' }));
      expect(await screen.findByText('Cancelled 1 of 2 runs · 1 failed: gone')).toBeTruthy();
    });

    it('polls while a run on this page is scoring, and stops after 10 minutes with a note', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      api.listAllJobRows.mockResolvedValue({ ...allPage([at(job('a', 'Acme', []), 'r1', '2026-12-07')]), runStatus: 'running' });
      renderAll();
      await screen.findByText('Acme · Remote');
      const n = api.listAllJobRows.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(4100); });
      expect(api.listAllJobRows.mock.calls.length).toBeGreaterThan(n);
      await act(async () => { await vi.advanceTimersByTimeAsync(10 * 60_000); });
      expect(await screen.findByText(/Still scoring/)).toBeTruthy();
      const m = api.listAllJobRows.mock.calls.length;
      await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
      expect(api.listAllJobRows.mock.calls.length).toBe(m);
    });

    it('goes back a page when an action empties the last one', async () => {
      api.listAllJobRows.mockImplementation(async (_s: string, p: { page: number }) => (p.page === 2
        ? { ...allPage([at(job('z', 'Zeta', []), 'r1', '2026-12-07')], { page: 2, totalPages: 2 }) }
        : allPage([at(job('a', 'Acme', []), 'r1', '2026-12-07')], { page: 1, totalPages: 2 })));
      renderAll();
      await screen.findByText('Acme · Remote');
      fireEvent.click(screen.getAllByRole('button', { name: /Next/ })[0]);
      await screen.findByText('Zeta · Remote');
      api.listAllJobRows.mockImplementation(async (_s: string, p: { page: number }) => (p.page === 2
        ? { ...allPage([], { page: 2, totalPages: 1 }), pagination: { page: 2, limit: 50, total: 1, totalPages: 1, hasNext: false, hasPrev: true } }
        : allPage([at(job('a', 'Acme', []), 'r1', '2026-12-07')])));
      api.setJobRowHidden.mockResolvedValue({});
      fireEvent.click(screen.getByLabelText('Select Zeta'));
      fireEvent.click(screen.getByRole('button', { name: 'Hide for me' }));
      expect(await screen.findByText('Acme · Remote')).toBeTruthy();
      await waitFor(() => expect(api.listAllJobRows).toHaveBeenLastCalledWith('ready', { profile: 'Ana', page: 1, limit: 50 }));
    });

    it('pages', async () => {
      api.listAllJobRows.mockResolvedValue(allPage([at(job('a', 'Acme', []), 'r1', '2026-12-07')], { page: 1, totalPages: 2 }));
      renderAll();
      await screen.findByText('Acme · Remote');
      fireEvent.click(screen.getAllByRole('button', { name: /Next/ })[0]);
      await waitFor(() => expect(api.listAllJobRows).toHaveBeenLastCalledWith('ready', { profile: 'Ana', page: 2, limit: 50 }));
    });
  });
});
