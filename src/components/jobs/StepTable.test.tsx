// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { MemoryRouter } from 'react-router-dom';
import { Toaster } from 'react-hot-toast';

window.matchMedia ??= (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never; // the Toaster
import StepTable from './StepTable';
import { notify } from '../../lib/notify';

const api = vi.hoisted(() => ({ listJobRows: vi.fn(), setJobRowHidden: vi.fn(), tailorAllJobApplies: vi.fn(), getJobApplyRow: vi.fn(), getJobRow: vi.fn(), cancelJobApplyTailoring: vi.fn(), retryJobApplyRun: vi.fn(), getResumeJob: vi.fn(), regenerateCoverLetter: vi.fn(), listResumeModels: vi.fn(), setJobRowsReady: vi.fn(), setJobRowReady: vi.fn(), moveJobRowsToReview: vi.fn() }));
const dl = vi.hoisted(() => ({ saveResumesAcross: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../jobApplies/download', () => dl);
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../jobApplies/ExportSheetDialog', () => ({ default: ({ open, runId, scope }: { open: boolean; runId: string[]; scope?: unknown }) => (open ? <p>export dialog {runId.join('+')} {JSON.stringify(scope)}</p> : null) }));

const prof = (name: string, state: string, extra = {}) => ({ accountId: name, name, state, score: 70, file: null, tailoredJobId: null, appliedAt: null, ...extra });
const job = (id: string, company: string, profiles: unknown[]) => ({ rowId: id, url: `https://x/${id}`, company, title: 'Engineer', location: 'Remote', postedDate: null, companySize: null, checks: [], topScore: 80, origin: 'scrape', hidden: false, profiles });
const page = (items: unknown[], hidden = 0) => ({ runId: 'r1', minMatch: 80, items, counts: { ready: items.length, tailored: 0, applied: 0, hidden } });

const opt = (id: string, label: string, estCostUsd: number, isDefault = false) =>
  ({ id, label, provider: 'anthropic', tier: 'budget', bestFor: '', estCostUsd, isDefault, recommended: false, tag: '' }) as const;
const MODEL = { options: [opt('luna', 'GPT-6 Luna', 0.02), opt('haiku', 'Haiku 5.5', 0.05, true)], value: 'haiku', onChange: vi.fn() };
const NO_MODEL = { options: [], value: '', onChange: vi.fn() };

const renderTable = (step: 'ready' | 'tailored' | 'ready_to_apply' | 'applied' = 'ready', onChanged = vi.fn()) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <StepTable day="2026-12-07" runId="r1" step={step} minMatch={80} resumeModel={MODEL} onChanged={onChanged} />
  </SWRConfig>,
);
/** A row opens its job through a real button stretched over the row (no click handler on the <tr>). */
const openRow = (inRow: HTMLElement) => fireEvent.click(within(inRow.closest('tr')!).getByRole('button', { name: /show details/ }));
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

describe('resume model', () => {
  it('starts on the default, and a pick goes to the page', async () => {
    renderTable();
    const select = await screen.findByRole('combobox', { name: 'Resume model' }) as HTMLSelectElement;
    expect(select.value).toBe('haiku');
    expect(screen.getByRole('option', { name: 'Haiku 5.5 (default)' })).toBeTruthy();
    fireEvent.change(select, { target: { value: 'luna' } });
    expect(MODEL.onChange).toHaveBeenCalledWith('luna');
  });

  it('is only on To tailor', async () => {
    renderTable('tailored');
    await screen.findByText(/Download all/);
    expect(screen.queryByRole('combobox', { name: 'Resume model' })).toBeNull();
  });

  it('without a model list the server picks: the select is off and no model is sent', async () => {
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <StepTable day="2026-12-07" runId="r1" step="ready" minMatch={80} resumeModel={NO_MODEL} onChanged={vi.fn()} />
    </SWRConfig>);
    expect((await screen.findByRole('combobox', { name: 'Resume model' }) as HTMLSelectElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: /^Tailor all/ }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a', 'b'], dryRun: true }));
  });
});

describe('StepTable', () => {
  it.each(['ready', 'tailored', 'applied'] as const)('on %s each job says who reviewed it and which manager checked it', async (step) => {
    api.listJobRows.mockResolvedValue(page([
      { ...job('a', 'Acme', [prof('Ana', 'tailored', { appliedAt: '2026-12-07' })]), reviewedBy: 'Michael', checkedBy: 'Puma' },
      { ...job('b', 'Beta', [prof('Ana', 'tailored', { appliedAt: '2026-12-07' })]), reviewedBy: 'Puma', checkedBy: null },
      job('c', 'Gamma', [prof('Ana', 'tailored', { appliedAt: '2026-12-07' })]),
    ]));
    renderTable(step);
    expect(await screen.findByText('Reviewed by Michael · checked by Puma')).toBeTruthy();
    expect(screen.getByText('Reviewed by Puma')).toBeTruthy();
    expect(screen.getAllByText(/^Reviewed by/)).toHaveLength(2);
  });

  it('on To apply each job says who reviewed it', async () => {
    const one = { ...job('a', 'Acme', [prof('Ana', 'tailored', { tailoredJobId: 't-a', file: 'a.pdf', readyAt: '2026-12-07', score: 91 })]),
      accountId: 'Ana', coverLetter: false, answers: 0, reviewedBy: 'Athena', checkedBy: 'Puma' };
    api.listJobRows.mockResolvedValue(page([one]));
    renderTable('ready_to_apply');
    expect(await screen.findByText('Reviewed by Athena · checked by Puma')).toBeTruthy();
  });

  it('tags a reposted job "Employer hidden" next to the company', async () => {
    api.listJobRows.mockResolvedValue(page([{ ...job('a', 'Workday', [prof('Ana', 'needs_tailor')]), employerHidden: true }, job('b', 'Beta', [prof('Raj', 'fixed')])]));
    renderTable();
    expect(await screen.findByText('Employer hidden')).toBeTruthy();
    expect(screen.getAllByText('Employer hidden')).toHaveLength(1);
  });

  it('tags a manual-sheet job "Manual" next to its title; the row stays clickable', async () => {
    api.listJobRows.mockResolvedValue(page([{ ...job('a', 'Acme', [prof('Ana', 'needs_tailor')]), manual: true }, job('b', 'Beta', [prof('Raj', 'fixed')])]));
    renderTable();
    expect(await screen.findByText('Manual')).toBeTruthy();
    expect(screen.getAllByText('Manual')).toHaveLength(1);
  });

  it('opens the side panel from a job row and its Tailor reuses the table handler', async () => {
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockResolvedValue(job('a', 'Acme', [prof('Ana', 'needs_tailor')]));
    renderTable();
    openRow(await screen.findByRole('link', { name: 'Engineer at Acme' }));
    expect(await screen.findByRole('region', { name: 'Ana profile' })).toBeTruthy();
    api.listJobRows.mockResolvedValue(page([job('b', 'Beta', [prof('Raj', 'fixed', { score: 90 })])])); // 'a' leaves the tab
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Tailor' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a'], resumeModel: 'haiku' }));
    // the row leaves this tab after tailoring, yet the panel stays on it
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Engineer at Acme' })).toBeNull());
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('To prepare: no "Cover letter & questions" row button; the row and a chip open the panel (a chip at that profile)', async () => {
    const ana = prof('Ana', 'needs_tailor');
    const raj = prof('Raj', 'tailored', { tailoredJobId: 'j2', file: 'Raj.pdf' });
    const lee = prof('Lee', 'tailored', { tailoredJobId: 'j3', file: 'Lee.pdf' });
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockResolvedValue(job('a', 'Acme', [ana, raj, lee]));
    api.listResumeModels.mockResolvedValue({ task: 'cover_letter', defaultId: 'm1', providers: [{ id: 'anthropic', label: 'Anthropic' }], models: [{ id: 'm1', label: 'Claude Opus 5.5', provider: 'anthropic', tier: 'premium', bestFor: '', estCostUsd: null, isDefault: true, recommended: true, tag: '' }] });
    api.getResumeJob.mockResolvedValue({ _id: 'x', status: 'completed', screeningPairs: [], coverLetterText: '' });
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [ana, raj, lee])]));
    renderTable('tailored');
    await screen.findAllByRole('link', { name: 'Engineer at Acme' });
    expect(screen.queryByRole('button', { name: 'Cover letter & questions' })).toBeNull();
    openRow(screen.getByRole('link', { name: 'Engineer at Acme' }));
    expect(await screen.findByRole('region', { name: 'Raj profile' })).toBeTruthy();
    cleanup();
    renderTable('tailored');
    fireEvent.click(await screen.findByRole('button', { name: /Lee ✓ tailored/ }));
    expect((await screen.findByRole('region', { name: 'Lee profile' })).getAttribute('data-focused')).toBe('true');
    expect(screen.getByRole('region', { name: 'Raj profile' }).getAttribute('data-focused')).toBeNull();
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
    cleanup();
    renderTable('ready');
    await screen.findAllByRole('link', { name: 'Engineer at Acme' });
    expect(screen.queryByRole('button', { name: 'Cover letter & questions' })).toBeNull();
  });

  it('the whole row opens the panel through a real button (click or Enter); checkbox, buttons and links keep their own action', async () => {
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
    const details = within(row2).getByRole('button', { name: /^Beta · Remote.*show details$/ });
    expect(row2.getAttribute('tabindex')).toBeNull(); // the row itself is not a fake button
    details.focus();
    fireEvent.click(details); // a native button: Enter and Space press it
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
    expect(await screen.findByText('Nothing to prepare yet')).toBeTruthy();
    expect(screen.getByText('Jobs come here once a profile has a resume for them.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Download all/ })).toBeNull(); // nothing to download: no "Download all 0"
    cleanup();
    renderTable('ready_to_apply');
    expect(await screen.findByText('Nothing to apply yet')).toBeTruthy();
  });

  it('Tailor on a row tailors just that row, disabled while tailoring', async () => {
    api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'needs_tailor')]), job('b', 'Beta', [prof('Raj', 'tailoring')])]));
    renderTable();
    fireEvent.click(await screen.findByRole('button', { name: 'Tailor' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a'], resumeModel: 'haiku' }));
    await waitFor(() => expect(screen.getAllByRole('button', { name: 'Tailoring…' })).toHaveLength(1)); // b, still tailoring on the server
    expect((screen.getByRole('button', { name: 'Tailoring…' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('Tailor selected calls tailorAll with those rowIds', async () => {
    renderTable();
    fireEvent.click(await screen.findByLabelText('Select Beta'));
    fireEvent.click(screen.getByRole('button', { name: 'Tailor 1' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['b'], resumeModel: 'haiku' }));
  });

  it('Tailor all shows the dry-run count and cost and queues only after confirm', async () => {
    renderTable();
    fireEvent.click(await screen.findByRole('button', { name: 'Tailor all 2' }));
    expect(await screen.findByText('Tailor 2 resumes for 2 jobs with Haiku 5.5 · about $0.10')).toBeTruthy();
    expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(1);
    expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a', 'b'], dryRun: true, resumeModel: 'haiku' });
    fireEvent.click(screen.getByRole('button', { name: 'Tailor 2 resumes' }));
    await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(2));
    expect(api.tailorAllJobApplies).toHaveBeenLastCalledWith('r1', { rowIds: ['a', 'b'], resumeModel: 'haiku' });
  });

  it('Download saves the selected rows; Download all saves every row', async () => {
    renderTable('tailored');
    fireEvent.click(await screen.findByLabelText('Select Acme'));
    fireEvent.click(screen.getByRole('button', { name: 'Download 1' }));
    expect(dl.saveResumesAcross).toHaveBeenCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Ana'] } } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Download all 2 jobs' }));
    expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { a: ['Ana'], b: ['Raj'] } } }]);
    fireEvent.click(screen.getByRole('button', { name: 'Download PDFs for Engineer at Beta' }));
    expect(dl.saveResumesAcross).toHaveBeenLastCalledWith([{ runId: 'r1', body: { rowProfiles: { b: ['Raj'] } } }]);
  });

  it('the title is a link to the posting; clicking it does not open the panel, the rest of the row does', async () => {
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockResolvedValue(job('a', 'Acme', [prof('Ana', 'needs_tailor')]));
    renderTable('tailored');
    const link = await screen.findByRole('link', { name: 'Engineer at Acme' });
    expect(link.getAttribute('href')).toBe('https://x/a');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    expect(screen.getAllByRole('link', { name: 'Open posting ↗' })[0].getAttribute('href')).toBe('https://x/a');
    fireEvent.click(link);
    expect(screen.queryByRole('region', { name: 'Ana profile' })).toBeNull();
    openRow(link);
    expect(await screen.findByRole('region', { name: 'Ana profile' })).toBeTruthy();
  });

  it('a row without a usable url shows its title as plain text', async () => {
    api.listJobRows.mockResolvedValue(page([{ ...job('a', 'Acme', [prof('Ana', 'needs_tailor')]), url: null }]));
    renderTable('tailored');
    expect(await screen.findByText('Engineer')).toBeTruthy();
    expect(screen.queryByRole('link', { name: /Engineer/ })).toBeNull();
    expect(screen.queryByRole('link', { name: 'Open posting ↗' })).toBeNull();
  });

  describe('Open N postings', () => {
    const selectAll = async () => fireEvent.click(await screen.findByLabelText('Select all'));
    let open: ReturnType<typeof vi.fn>;
    beforeEach(() => { open = vi.fn(() => ({ opener: 'page' })); vi.stubGlobal('open', open); });
    afterEach(() => vi.unstubAllGlobals());

    it('is the first, only primary button and opens each selected url', async () => {
      renderTable('tailored');
      await selectAll();
      const btn = screen.getByRole('button', { name: 'Open 2 postings ↗' });
      expect(btn.className).toContain('btn-outline'); // the workflow action stays the one solid primary
      expect(screen.getByText('2 selected').nextElementSibling).toBe(btn);
      expect(screen.getByRole('button', { name: 'Mark ready (2)' }).className).toContain('btn-success');
      fireEvent.click(btn);
      expect(open.mock.results.map((r) => r.value.opener)).toEqual([null, null]); // detached from this page
      expect(open.mock.calls.map((c) => c[0])).toEqual(['https://x/a', 'https://x/b']);
    });

    it('asks first above 20 postings', async () => {
      api.listJobRows.mockResolvedValue(page(Array.from({ length: 21 }, (_, i) => job(`r${i}`, `Co${i}`, [prof('Ana', 'needs_tailor')]))));
      renderTable('tailored');
      await selectAll();
      fireEvent.click(screen.getByRole('button', { name: 'Open 21 postings ↗' }));
      expect(open).not.toHaveBeenCalled();
      expect(screen.getByText('Open 21 postings?')).toBeTruthy();
      expect(screen.getByText("That's 21 new browser tabs.")).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
      expect(open).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole('button', { name: 'Open 21 postings ↗' }));
      fireEvent.click(screen.getByRole('button', { name: 'Open 21' }));
      expect(open).toHaveBeenCalledTimes(21);
    });

    it('says so when the pop-up blocker stops some tabs', async () => {
      const warn = vi.spyOn(notify, 'warn').mockImplementation(() => '');
      api.listJobRows.mockResolvedValue(page(['a', 'b', 'c'].map((id) => job(id, id, [prof('Ana', 'needs_tailor')]))));
      open.mockReturnValueOnce({}).mockReturnValue(null);
      renderTable('tailored');
      await selectAll();
      fireEvent.click(screen.getByRole('button', { name: 'Open 3 postings ↗' }));
      expect(warn).toHaveBeenCalledWith('Opened 1 of 3. Your browser blocked the rest. Allow pop-ups for this site (icon in the address bar), then try again.');
    });

    it('counts distinct usable links: one job on two profiles is one tab; none usable disables the button', async () => {
      api.listJobRows.mockResolvedValue(page([
        { ...job('a', 'A', [prof('Ana', 'fixed', { readyAt: 'x' })]), accountId: 'Ana' },
        { ...job('a', 'A', [prof('Raj', 'fixed', { readyAt: 'x' })]), accountId: 'Raj' },
        { ...job('b', 'B', [prof('Ana', 'fixed')]), accountId: 'Ana', url: 'javascript:alert(1)' },
      ]));
      renderTable('ready_to_apply');
      await selectAll();
      expect(screen.getByText('3 selected')).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Open 1 posting ↗' }));
      expect(open).toHaveBeenCalledTimes(1);
      cleanup();
      api.listJobRows.mockResolvedValue(page([{ ...job('a', 'A', [prof('Ana', 'needs_tailor')]), url: null }]));
      renderTable('tailored');
      await selectAll();
      expect((screen.getByRole('button', { name: 'Open 0 postings ↗' }) as HTMLButtonElement).disabled).toBe(true);
    });

    it('drops the selection when the day changes', async () => {
      const at = (day: string) => (
        <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
          <StepTable day={day} runId="r1" step="tailored" minMatch={80} resumeModel={MODEL} onChanged={vi.fn()} />
        </SWRConfig>);
      const { rerender } = render(at('2026-12-07'));
      await selectAll();
      expect(screen.getByText('2 selected')).toBeTruthy();
      rerender(at('2026-12-08'));
      await waitFor(() => expect(screen.queryByText('2 selected')).toBeNull());
    });

    it('skips rows without a url and counts them in the toast', async () => {
      const info = vi.spyOn(notify, 'info').mockImplementation(() => '');
      api.listJobRows.mockResolvedValue(page([job('a', 'A', [prof('Ana', 'needs_tailor')]), { ...job('b', 'B', [prof('Ana', 'needs_tailor')]), url: null }]));
      renderTable('tailored');
      await selectAll();
      fireEvent.click(screen.getByRole('button', { name: 'Open 1 posting ↗' })); // counts what will open
      expect(open).toHaveBeenCalledTimes(1);
      expect(info).toHaveBeenCalledWith('Opened 1. 1 had no link and was skipped.');
    });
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
    fireEvent.click(screen.getByRole('button', { name: 'Download PDFs for Engineer at Acme' }));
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
    await screen.findByText('Nothing to tailor right now');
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
    expect(await screen.findByText('Tailor 1 resume for 2 jobs with Haiku 5.5 · about $0.05 · 2 not queued (daily limit)')).toBeTruthy();
    info.mockRestore();
  });

  it('Ready has Cancel tailoring and Retry failed in its overflow menu', async () => {
    api.cancelJobApplyTailoring.mockResolvedValue({ cancelled: 2 });
    api.retryJobApplyRun.mockResolvedValue({ reset: 1 });
    renderTable();
    await screen.findByText('Acme · Remote');
    fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel tailoring' }));
    const dialog = await screen.findByRole('dialog');
    expect(dialog.textContent).toContain('across 1 run');
    expect(api.cancelJobApplyTailoring).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel tailoring' }));
    await waitFor(() => expect(api.cancelJobApplyTailoring).toHaveBeenCalledWith('r1'));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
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
    await screen.findByRole('link', { name: 'Engineer at Acme' });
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

  it('the main action of each tab is the green button; a download is an outline button on every tab', async () => {
    renderTable('ready');
    expect((await screen.findAllByRole('button', { name: 'Tailor' }))[0].className).toContain('btn-success');
    expect(screen.getByRole('button', { name: 'Tailor all 2' }).className).toContain('btn-success');
    cleanup();
    renderTable('tailored'); // Prepare's main action is Mark ready (bulk) and Ready to apply ✓ (panel): downloads are secondary
    expect((await screen.findAllByRole('button', { name: /^Download PDFs for/ }))[0].className).toContain('btn-outline');
    expect(screen.getByRole('button', { name: 'Download all 2 jobs' }).className).toContain('btn-outline');
    cleanup();
    renderTable('applied');
    expect((await screen.findAllByRole('button', { name: /^Download PDFs for/ }))[0].className).toContain('btn-outline');
    expect(screen.getByRole('button', { name: 'Download all 2 jobs' }).className).toContain('btn-outline');
  });

  it('the bulk bar shows only while rows are selected, with Clear', async () => {
    renderTable('tailored');
    fireEvent.click(await screen.findByLabelText('Select Acme'));
    expect(screen.getByText('1 selected')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Open 1 posting ↗' }).className).toContain('btn-outline');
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

  describe('To apply', () => {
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

    it('Copy cover letter says Copying… while it fetches and fetches the letter once on a double click', async () => {
      let resolve!: (v: unknown) => void;
      api.getResumeJob.mockReturnValueOnce(new Promise((r) => { resolve = r; }));
      renderTable('ready_to_apply');
      const btn = await screen.findByRole('button', { name: 'Copy cover letter' });
      fireEvent.click(btn);
      fireEvent.click(btn);
      expect(api.getResumeJob).toHaveBeenCalledTimes(1);
      expect(btn.getAttribute('aria-busy')).toBe('true');
      expect(btn.textContent).toMatch(/Copying…/);
      resolve({ _id: 't-Ana', status: 'completed', coverLetterText: 'Dear Acme', screeningPairs: [] });
      await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('Dear Acme'));
      expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);
      await waitFor(() => expect(btn.getAttribute('aria-busy')).toBeNull());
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
      fireEvent.click(screen.getByRole('button', { name: /show details for Raj$/ }));
      expect((await screen.findByRole('region', { name: 'Raj profile' })).getAttribute('data-focused')).toBe('true');
    });
  });

  it('with a filter on, the empty state says so and offers Clear filters', async () => {
    api.listJobRows.mockResolvedValue(page([]));
    const onClear = vi.fn();
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <StepTable day="2026-12-07" step="applied" minMatch={80} resumeModel={NO_MODEL} onChanged={vi.fn()} filtered onClearFilters={onClear} />
      </SWRConfig>,
    );
    expect(await screen.findByText(/No jobs match these filters/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalled();
  });

  async function dirtyPanel(step: 'ready' | 'tailored' = 'ready', extraItems: unknown[] = []) {
    const { useDiscardGuard } = await import('../jobScraper/useDiscardGuard');
    function Page() { const d = useDiscardGuard(); return <><StepTable day="2026-12-07" step={step} minMatch={80} resumeModel={NO_MODEL} onChanged={vi.fn()} discard={d} />{d.dialog}</>; }
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockImplementation(async (id: string) => job(id, id === 'a' ? 'Acme' : 'Beta', [prof('Ana', 'tailored', { tailoredJobId: 't' }), prof('Raj', 'tailored', { tailoredJobId: 't2' })]));
    api.getResumeJob.mockResolvedValue({ _id: 't', status: 'completed', screeningPairs: [], coverLetterText: '' });
    api.listResumeModels.mockResolvedValue({ task: 'cover_letter', defaultId: 'm', providers: [], models: [] });
    api.listJobRows.mockResolvedValue({ minMatch: 80, runStatus: 'done', items: [{ ...job('a', 'Acme', [prof('Ana', 'tailored'), prof('Raj', 'tailored')]), runId: 'r1', day: '2026-12-07' }, ...extraItems],
      counts: { ready: 1, tailored: 0, applied: 0, hidden: 0 } });
    render(<MemoryRouter><SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Page /></SWRConfig></MemoryRouter>);
    openRow(await screen.findByRole('link', { name: 'Engineer at Acme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'Changed' } });
  }

  it('closing a dirty panel asks exactly once (the panel\'s own confirm)', async () => {
    await dirtyPanel();
    fireEvent.click(screen.getByRole('button', { name: 'Close panel' }));
    expect(screen.getAllByRole('dialog', { name: 'Discard unsaved changes?' })).toHaveLength(1);
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Discard unsaved changes?' })).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(screen.queryByLabelText('Description')).toBeNull());
    expect(screen.queryByRole('dialog', { name: 'Discard changes?' })).toBeNull();
  });

  it('unsaved work in the panel (description edit, pasted questions): another row asks "Discard changes?" first', async () => {
    const { useDiscardGuard } = await import('../jobScraper/useDiscardGuard');
    function Page() { const d = useDiscardGuard(); return <><StepTable day="2026-12-07" runId="r1" step="ready" minMatch={80} resumeModel={NO_MODEL} onChanged={vi.fn()} discard={d} />{d.dialog}</>; }
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
    api.getJobRow.mockImplementation(async (id: string) => job(id, id === 'a' ? 'Acme' : 'Beta', [prof('Ana', 'needs_tailor')]));
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><Page /></SWRConfig>);
    openRow(await screen.findByRole('link', { name: 'Engineer at Acme' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'Changed' } });
    openRow(screen.getByRole('link', { name: 'Engineer at Beta' }));
    fireEvent.click(within(await screen.findByRole('dialog', { name: 'Discard changes?' })).getByRole('button', { name: 'Cancel' }));
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Changed');
  });

  it('shows an error with the reason and Retry when the rows fail to load', async () => {
    api.listJobRows.mockRejectedValue(new Error('nope'));
    renderTable();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load jobs")).toBeTruthy();
    expect(within(alert).getByText('nope')).toBeTruthy();
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeTruthy();
  });

  describe('waiting, errors and double clicks', () => {
    function deferred<T = unknown>() {
      let resolve!: (v: T) => void;
      let reject!: (e: unknown) => void;
      const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    }
    const openPanelOf = async (company: string) => fireEvent.click(await screen.findByText(`${company} · Remote`));

    it('sends one request on a double click (row Tailor), and the pressed button says Tailoring…', async () => {
      const d = deferred();
      api.tailorAllJobApplies.mockReturnValueOnce(d.promise);
      renderTable();
      const btn = (await screen.findAllByRole('button', { name: 'Tailor' }))[0];
      fireEvent.click(btn);
      fireEvent.click(btn);
      expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(1);
      expect(btn.getAttribute('aria-busy')).toBe('true');
      expect(btn.textContent).toBe('Tailoring…');
      d.resolve({ queued: 1, skippedCap: 0, skipped: 0 });
      await waitFor(() => expect(btn.getAttribute('aria-busy')).toBeNull());
      expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(1);
    });

    it('a failed load shows ErrorState with Retry, not the empty text or "Download all 0"; Retry loads the rows', async () => {
      api.listJobRows.mockRejectedValue(new Error('nope'));
      renderTable('tailored');
      const alert = await screen.findByRole('alert');
      expect(within(alert).getByText("Couldn't load jobs")).toBeTruthy();
      expect(screen.queryByText(/Nothing to prepare yet/)).toBeNull();
      expect(screen.queryByRole('button', { name: /Download all/ })).toBeNull();
      api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'tailored', { tailoredJobId: 't' })])]));
      fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
      expect(await screen.findByText('Acme · Remote')).toBeTruthy();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows skeleton rows under the table header while the first load runs (no empty box, no "Tailor all 0")', async () => {
      const d = deferred();
      api.listJobRows.mockReturnValueOnce(d.promise);
      renderTable();
      expect((await screen.findByRole('status')).textContent).toMatch(/Loading/);
      expect(screen.getAllByRole('columnheader').length).toBeGreaterThan(3);
      expect(screen.queryByRole('button', { name: /Tailor all/ })).toBeNull();
      d.resolve(page([job('a', 'Acme', [prof('Ana', 'needs_tailor')])]));
      expect(await screen.findByText('Acme · Remote')).toBeTruthy();
      expect(screen.queryByRole('status')).toBeNull();
    });

    it('keeps the rows on screen, marked busy, while another view loads', async () => {
      api.listJobRows.mockResolvedValue(page([job('a', 'Acme', [prof('Ana', 'needs_tailor')])], 1));
      renderTable();
      await screen.findByText('Acme · Remote');
      const d = deferred();
      api.listJobRows.mockReturnValueOnce(d.promise);
      fireEvent.click(screen.getByRole('button', { name: 'Hidden (1)' }));
      const old = screen.getByText('Acme · Remote');
      expect(old.closest('[aria-busy]')?.getAttribute('aria-busy')).toBe('true');
      d.resolve(page([{ ...job('h', 'Hidco', [prof('Ana', 'needs_tailor')]), hidden: true }], 1));
      expect(await screen.findByText('Hidco · Remote')).toBeTruthy();
      expect(screen.getByText('Hidco · Remote').closest('[aria-busy="true"]')).toBeNull();
    });

    it('a download says Downloading… and a double click starts one download', async () => {
      const d = deferred<void>();
      dl.saveResumesAcross.mockReturnValueOnce(d.promise);
      renderTable('tailored');
      const all = await screen.findByRole('button', { name: 'Download all 2 jobs' });
      fireEvent.click(all);
      fireEvent.click(all);
      expect(dl.saveResumesAcross).toHaveBeenCalledTimes(1);
      expect(all.getAttribute('aria-busy')).toBe('true');
      expect(all.textContent).toMatch(/Downloading…/);
      d.resolve();
      await waitFor(() => expect(all.getAttribute('aria-busy')).toBeNull());
    });

    it('More actions: Cancel tailoring asks first, stays busy while it runs, and shows a failure', async () => {
      const d = deferred();
      api.cancelJobApplyTailoring.mockReturnValueOnce(d.promise);
      renderTable();
      await screen.findByText('Acme · Remote');
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel tailoring' }));
      const dialog = await screen.findByRole('dialog');
      const confirm = within(dialog).getByRole('button', { name: 'Cancel tailoring' });
      fireEvent.click(confirm);
      const busy = await within(dialog).findByRole('button', { name: 'Cancelling…' });
      expect(busy.getAttribute('aria-busy')).toBe('true');
      fireEvent.click(busy);
      expect(api.cancelJobApplyTailoring).toHaveBeenCalledTimes(1);
      d.reject(new Error('The queue is unavailable'));
      expect((await within(dialog).findByRole('alert')).textContent).toContain('The queue is unavailable');
      expect(screen.getByRole('dialog')).toBeTruthy();
    });

    it('Tailor all: the confirm stays open with a busy button until tailoring has started, then closes', async () => {
      renderTable();
      fireEvent.click(await screen.findByRole('button', { name: 'Tailor all 2' }));
      const dialog = await screen.findByRole('dialog', { name: 'Tailor all' });
      const d = deferred();
      api.tailorAllJobApplies.mockReturnValueOnce(d.promise);
      const confirmBtn = within(dialog).getByRole('button', { name: 'Tailor 2 resumes' });
      fireEvent.click(confirmBtn);
      fireEvent.click(confirmBtn);
      expect(confirmBtn.getAttribute('aria-busy')).toBe('true');
      expect(confirmBtn.textContent).toBe('Tailoring 2 resumes…');
      expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(2); // the count, then one real request
      expect(screen.getByRole('dialog', { name: 'Tailor all' })).toBe(dialog);
      d.resolve({ queued: 2, skippedCap: 0, skipped: 0 });
      await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Tailor all' })).toBeNull());
    });

    it("the panel's footer actions are guarded: a double click on its Tailor sends one request", async () => {
      api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
      api.getJobRow.mockResolvedValue(job('a', 'Acme', [prof('Ana', 'needs_tailor')]));
      renderTable();
      await openPanelOf('Acme');
      const panel = await screen.findByRole('dialog');
      const d = deferred();
      api.tailorAllJobApplies.mockReturnValueOnce(d.promise);
      const tailor = await within(panel).findByRole('button', { name: 'Tailor' });
      fireEvent.click(tailor);
      fireEvent.click(tailor);
      expect(api.tailorAllJobApplies).toHaveBeenCalledTimes(1);
      expect(tailor.getAttribute('aria-busy')).toBe('true');
      expect((within(panel).getByRole('button', { name: 'Hide for me' }) as HTMLButtonElement).disabled).toBe(true);
      d.resolve({ queued: 1, skippedCap: 0, skipped: 0 });
      await waitFor(() => expect(tailor.getAttribute('aria-busy')).toBeNull());
    });

    it('a partly failed Hide for me says how many failed and still refreshes the list', async () => {
      const err = vi.spyOn(notify, 'error').mockImplementation(() => '');
      api.setJobRowHidden.mockImplementation(async (id: string) => { if (id === 'b') throw new Error('gone'); return { rowId: id, hidden: true }; });
      renderTable();
      fireEvent.click(await screen.findByLabelText('Select all'));
      try {
        const before = api.listJobRows.mock.calls.length;
        fireEvent.click(screen.getByRole('button', { name: 'Hide for me' }));
        await waitFor(() => expect(err).toHaveBeenCalled());
        expect(err.mock.calls[0][1]).toBe('Hid 1 of 2 jobs · 1 failed: gone');
        await waitFor(() => expect(api.listJobRows.mock.calls.length).toBeGreaterThan(before));
      } finally {
        err.mockRestore();
      }
    });

    it("Hide for me in the panel hides the job and closes the panel (the row has left the list)", async () => {
      api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'JD' });
      api.getJobRow.mockResolvedValue(job('a', 'Acme', [prof('Ana', 'needs_tailor')]));
      renderTable();
      await openPanelOf('Acme');
      const panel = await screen.findByRole('dialog');
      fireEvent.click(await within(panel).findByRole('button', { name: 'Hide for me' }));
      await waitFor(() => expect(api.setJobRowHidden).toHaveBeenCalledWith('a', true));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    });
  });

  describe('Several runs in one day', () => {
    const at = (j: object, runId: string, day: string) => ({ ...j, runId, day });
    const allPage = (items: unknown[]) => ({
      minMatch: 80, runStatus: 'done', items, counts: { ready: items.length, tailored: 0, applied: 0, hidden: 0 },
    });
    const renderAll = (step: 'ready' | 'tailored' = 'ready', onCounts = vi.fn()) => {
      render(
        <MemoryRouter>
          <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
            <StepTable day="2026-12-07" step={step} minMatch={80} resumeModel={MODEL} onChanged={vi.fn()} profile="Ana" onCounts={onCounts} />
          </SWRConfig>
        </MemoryRouter>,
      );
    };
    beforeEach(() => {
      api.listJobRows.mockResolvedValue(allPage([
        at(job('a', 'Acme', [prof('Ana', 'needs_tailor')]), 'r1', '2026-12-07'),
        at(job('b', 'Beta', [prof('Ana', 'tailored', { tailoredJobId: 't' })]), 'r2', '2026-12-05'),
      ]));
    });

    it("Tailor all, Download and Export go to each job's own run", async () => {
      renderAll();
      fireEvent.click(await screen.findByRole('button', { name: 'Tailor all 2' }));
      await screen.findByText('Tailor 4 resumes for 2 jobs with Haiku 5.5 · about $0.20'); // 2 per run in the mock
      expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r1', { rowIds: ['a'], dryRun: true, resumeModel: 'haiku' });
      expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r2', { rowIds: ['b'], dryRun: true, resumeModel: 'haiku' });
      fireEvent.click(screen.getByRole('button', { name: 'Tailor 4 resumes' }));
      await waitFor(() => expect(api.tailorAllJobApplies).toHaveBeenCalledWith('r2', { rowIds: ['b'], resumeModel: 'haiku' }));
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

    it("Cancel tailoring covers every listed run", async () => {
      api.cancelJobApplyTailoring.mockResolvedValue({ cancelled: 1 });
      renderAll();
      await screen.findByText('Acme · Remote');
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel tailoring' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel tailoring' }));
      await waitFor(() => expect(api.cancelJobApplyTailoring).toHaveBeenCalledTimes(2));
      expect(api.cancelJobApplyTailoring.mock.calls.map((c) => c[0])).toEqual(['r1', 'r2']);
    });

    it('reports its counts to the page (the tab pills)', async () => {
      const onCounts = vi.fn();
      renderAll('ready', onCounts);
      await waitFor(() => expect(onCounts).toHaveBeenCalledWith({ ready: 2, tailored: 0, applied: 0, hidden: 0 }));
    });

    it('a tailor that fails for one run shows the partial result and the reason', async () => {
      api.tailorAllJobApplies.mockImplementation(async (id: string) => { if (id === 'r2') throw new Error('daily limit'); return { queued: 1, skippedCap: 0, skipped: 0 }; });
      renderAll();
      render(<Toaster />);
      fireEvent.click(await screen.findByLabelText('Select all'));
      fireEvent.click(screen.getByRole('button', { name: 'Tailor 2' }));
      expect(await screen.findByText('Queued 1 of 2 runs · 1 failed: daily limit')).toBeTruthy();
    });

    it('Cancel tailoring / Retry failed act on the listed runs and report a partial failure', async () => {
      api.listJobRows.mockResolvedValue({ ...allPage([at(job('a', 'Acme', []), 'r1', '2026-12-07'), at(job('b', 'Beta', []), 'r2', '2026-12-05')])});
      api.cancelJobApplyTailoring.mockImplementation(async (id: string) => { if (id === 'r2') throw new Error('gone'); return { cancelled: 1 }; });
      renderAll();
      render(<Toaster />);
      await screen.findByText('Acme · Remote');
      fireEvent.click(screen.getByRole('button', { name: 'More actions' }));
      fireEvent.click(await screen.findByRole('menuitem', { name: 'Cancel tailoring' }));
      fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Cancel tailoring' }));
      expect(await screen.findByText('Cancelled 1 of 2 runs · 1 failed: gone')).toBeTruthy();
    });

  });
});
