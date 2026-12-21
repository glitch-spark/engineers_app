// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, within, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import JobSidePanel from './JobSidePanel';

const api = vi.hoisted(() => ({
  getJobRow: vi.fn(), getJobApplyRow: vi.fn(), updateJobApplyRowInfo: vi.fn(), tailorJobApplyRow: vi.fn(), getResumeJob: vi.fn(),
  regenerateCoverLetter: vi.fn(), askResumeJobScreening: vi.fn(), listResumeModels: vi.fn(), setJobRowReady: vi.fn(), setCompanySize: vi.fn(),
}));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const prof = (name: string, state: string, extra = {}) => ({ accountId: name, name, state, score: 70, file: null, tailoredJobId: null, appliedAt: null, ...extra });
const row = (profiles: unknown[]) => ({ rowId: 'a', url: 'https://x/a', company: 'Acme', title: 'Engineer', location: 'Remote', postedDate: null, companySize: null, checks: ['No clearance'], topScore: 80, origin: 'scrape', hidden: false, profiles }) as never;
const handlers = () => ({ onClose: vi.fn(), onTailor: vi.fn(), onDownload: vi.fn(), onHide: vi.fn(), onChanged: vi.fn() });
const renderPanel = (r: unknown, step: 'ready' | 'tailored' | 'ready_to_apply' | 'applied' | 'hidden' = 'tailored', h = handlers(), focusAccountId?: string) => {
  api.getJobRow.mockResolvedValue(r);
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <JobSidePanel rowId="a" focusAccountId={focusAccountId} step={step} minMatch={80} resumeModel="luna" {...h} />
    </SWRConfig>,
  );
  return h;
};
const tailoredAna = prof('Ana', 'tailored', { file: 'Ana_Acme.pdf', tailoredJobId: 'j1' });
const writeText = vi.fn();

beforeEach(() => {
  writeText.mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
  api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'Build things.' });
  api.updateJobApplyRowInfo.mockResolvedValue({});
  api.tailorJobApplyRow.mockResolvedValue({ tailored: {} });
  api.getResumeJob.mockResolvedValue({ _id: 'j1', status: 'completed', screeningPairs: [], coverLetterText: '' });
  api.listResumeModels.mockResolvedValue({ task: 'cover_letter', defaultId: 'm1', providers: [{ id: 'anthropic', label: 'Anthropic' }], models: [{ id: 'm1', label: 'Claude Sonnet 5.5', provider: 'anthropic', tier: 'premium', bestFor: '', estCostUsd: null, isDefault: true, recommended: true, tag: '' }] });
  api.regenerateCoverLetter.mockResolvedValue({});
  api.setJobRowReady.mockResolvedValue({});
  sessionStorage.clear();
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('JobSidePanel', () => {
  it('shows facts, checks, profiles and Bid Track lines, and requests nothing generative on open', async () => {
    renderPanel(row([tailoredAna, prof('Raj', 'needs_tailor', { appliedAt: new Date(Date.now() - 2 * 3600e3).toISOString() })]));
    expect(await screen.findByText('Profiles')).toBeTruthy();
    expect(screen.queryByText('Build things.')).toBeNull(); // the description is collapsed by default
    expect(screen.getByText('Acme · Remote')).toBeTruthy();
    expect(screen.getByText('No clearance')).toBeTruthy();
    expect(screen.getByText('Ana_Acme.pdf')).toBeTruthy();
    expect(screen.getByText(/Not applied yet/)).toBeTruthy();
    expect(screen.getByText(/Applied 2h ago via Bid Track/)).toBeTruthy();
    await screen.findByText(/Write cover letter/);
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
    expect(api.askResumeJobScreening).not.toHaveBeenCalled();
  });

  it('a manual-sheet job carries the muted Manual tag', async () => {
    renderPanel({ ...(row([tailoredAna]) as object), manual: true });
    expect(await screen.findByText('Manual')).toBeTruthy();
  });

  it('shows the company size and saves a different one for the whole company', async () => {
    api.setCompanySize.mockResolvedValue({ companyKey: 'acme', companySize: '201-500 employees', sizeBand: 'le1k', sizeManual: { by: 'Ana', at: '2026-12-16T10:00:00' }, suspectCompany: false, jobsUpdated: 3 });
    const h = renderPanel({ ...(row([tailoredAna]) as object), companySize: '51-200 employees' });
    const band = (await screen.findByLabelText('Company size')) as HTMLSelectElement;
    const size = screen.getByLabelText('Exact size (optional)') as HTMLInputElement;
    expect([band.value, size.value]).toEqual(['le1k', '51-200']);
    fireEvent.change(size, { target: { value: '201-500' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save size' }));
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', '201-500'));
    await waitFor(() => expect(h.onChanged).toHaveBeenCalled());
    expect(api.getJobRow.mock.calls.length).toBeGreaterThan(1); // the row is read again
  });

  it('a job-board company cannot take a size', async () => {
    renderPanel({ ...(row([tailoredAna]) as object), suspectCompany: true });
    expect(await screen.findByText('Fix the company first')).toBeTruthy();
    expect((screen.getByLabelText('Company size') as HTMLInputElement).disabled).toBe(true);
  });

  it('writes a cover letter only on its button, for that one profile', async () => {
    api.getResumeJob.mockImplementation(async (id: string) => ({ _id: id, status: 'completed', screeningPairs: [], coverLetterText: '' }));
    renderPanel(row([tailoredAna, prof('Raj', 'tailored', { tailoredJobId: 'j2', file: 'Raj.pdf' })]));
    const buttons = await screen.findAllByRole('button', { name: 'Write cover letter' });
    expect(buttons).toHaveLength(2);
    fireEvent.click(buttons[0]);
    await waitFor(() => expect(api.regenerateCoverLetter).toHaveBeenCalledTimes(1));
    expect(api.regenerateCoverLetter.mock.calls[0][0]).toBe('j1');
  });

  it('highlights the picked profile\'s card and focuses its Cover letter section without generating anything', async () => {
    renderPanel(row([tailoredAna, prof('Raj', 'tailored', { tailoredJobId: 'j2', file: 'Raj.pdf' })]), 'tailored', handlers(), 'Raj');
    const letter = await screen.findByRole('group', { name: 'Raj cover letter' });
    await waitFor(() => expect(document.activeElement).toBe(letter));
    expect(screen.getByRole('region', { name: 'Raj profile' }).getAttribute('data-focused')).toBe('true');
    expect(screen.getByRole('region', { name: 'Ana profile' }).getAttribute('data-focused')).toBeNull();
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
    expect(api.askResumeJobScreening).not.toHaveBeenCalled();
  });

  it('one card per profile comes before the collapsed description; the model is plain text until its settings button is pressed', async () => {
    renderPanel(row([tailoredAna, prof('Raj', 'needs_tailor')]), 'tailored');
    await screen.findByRole('group', { name: 'Ana cover letter' });
    const cards = screen.getAllByRole('region').map((r) => r.getAttribute('aria-label'));
    expect(cards).toEqual(['Ana profile', 'Raj profile']);
    const card = screen.getByRole('region', { name: 'Ana profile' });
    const jd = screen.getByRole('button', { name: /Job description/ });
    expect(card.compareDocumentPosition(jd) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(jd.getAttribute('aria-expanded')).toBe('false');
    expect(within(screen.getByRole('region', { name: 'Raj profile' })).getByRole('button', { name: 'Tailor Raj' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Download Ana PDF' })).toBeTruthy();
    expect(screen.getAllByText('Sonnet 5.5').length).toBeGreaterThan(1);
    expect(screen.queryByText('Write with')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Cover letter model settings' }));
    expect(screen.getByText('Write with')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Answer model settings' }));
    expect(screen.getByText('Answer with')).toBeTruthy();
    fireEvent.click(jd);
    expect(await screen.findByText('Build things.')).toBeTruthy();
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
  });

  it('the per-profile PDF button downloads just that profile', async () => {
    const h = renderPanel(row([tailoredAna]), 'tailored');
    fireEvent.click(await screen.findByRole('button', { name: 'Download Ana PDF' }));
    expect(h.onDownload).toHaveBeenCalledWith(['a'], 'Ana');
  });

  it('a fixed (uploaded) resume also gets cover letter and questions, on its per-job copy', async () => {
    renderPanel(row([prof('Ana', 'fixed', { score: 90, file: 'Ana.pdf', tailoredJobId: 'f1' }), prof('Raj', 'fixed', { score: 90 })]), 'tailored');
    expect(await screen.findAllByRole('button', { name: 'Write cover letter' })).toHaveLength(1);
    expect(api.getResumeJob).toHaveBeenCalledWith('f1');
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
  });

  it('hides application questions when no profile has a ready resume', async () => {
    renderPanel(row([prof('Ana', 'needs_tailor')]), 'ready');
    await screen.findByText('Profiles');
    expect(screen.queryByText(/Write cover letter/)).toBeNull();
    expect(api.getResumeJob).not.toHaveBeenCalled();
  });

  it('Save calls the info edit with the description and no re-tailor', async () => {
    const h = renderPanel(row([tailoredAna]));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByDisplayValue('Build things.'), { target: { value: 'New text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateJobApplyRowInfo).toHaveBeenCalledWith('a', { jdText: 'New text' }));
    expect(api.tailorJobApplyRow).not.toHaveBeenCalled();
    await waitFor(() => expect(h.onChanged).toHaveBeenCalled());
  });

  it('Save & re-tailor tailors only profiles that are not applied', async () => {
    renderPanel(row([tailoredAna, prof('Raj', 'tailored', { tailoredJobId: 'j2', appliedAt: new Date().toISOString() }), prof('Lee', 'needs_tailor')]));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByDisplayValue('Build things.'), { target: { value: 'New text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save & re-tailor' }));
    await waitFor(() => expect(api.tailorJobApplyRow).toHaveBeenCalledTimes(1));
    expect(api.tailorJobApplyRow).toHaveBeenCalledWith('a', { accountId: 'Ana', resumeModel: 'luna' });
    expect(api.updateJobApplyRowInfo).toHaveBeenCalledWith('a', { jdText: 'New text' });
  });

  it('offers no re-tailor when every resume belongs to an applied profile or none exist', async () => {
    renderPanel(row([prof('Raj', 'tailored', { appliedAt: new Date().toISOString() })]), 'applied');
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByDisplayValue('Build things.'), { target: { value: 'x' } });
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save & re-tailor' })).toBeNull();
  });

  it('step actions reuse the table handlers; Hide for me only on ready and tailored', async () => {
    const h = renderPanel(row([prof('Ana', 'needs_tailor')]), 'ready');
    fireEvent.click(await screen.findByRole('button', { name: 'Tailor' }));
    expect(h.onTailor).toHaveBeenCalledWith(['a']);
    fireEvent.click(screen.getByRole('button', { name: 'Hide for me' }));
    expect(h.onHide).toHaveBeenCalledWith(['a'], true);
    cleanup();
    const h2 = renderPanel(row([tailoredAna]), 'applied');
    fireEvent.click(await screen.findByRole('button', { name: 'Download PDFs' }));
    expect(h2.onDownload).toHaveBeenCalledWith(['a']);
    expect(screen.queryByRole('button', { name: 'Hide for me' })).toBeNull();
  });

  it('lists every selected profile from the single-row endpoint, whatever the tab', async () => {
    renderPanel(row([prof('Ana', 'tailored', { appliedAt: new Date().toISOString(), tailoredJobId: 'j1' }), prof('Raj', 'needs_tailor')]), 'tailored');
    expect(within(await screen.findByRole('region', { name: 'Ana profile' })).getByText('Applied')).toBeTruthy();
    expect(screen.getByText(/To tailor/)).toBeTruthy();
    expect(screen.getByText(/via Bid Track/)).toBeTruthy();
  });

  it('reports a partial re-tailor failure, still refreshes and clears the edit', async () => {
    api.tailorJobApplyRow.mockRejectedValueOnce(new Error('daily limit')).mockResolvedValue({ tailored: {} });
    const h = renderPanel(row([tailoredAna, prof('Raj', 'tailored', { tailoredJobId: 'j2' })]));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByDisplayValue('Build things.'), { target: { value: 'New text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save & re-tailor' }));
    await waitFor(() => expect(h.onChanged).toHaveBeenCalled());
    expect(api.tailorJobApplyRow).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
  it('header: title, company · location, posted · posting, warning, then the profile cards', async () => {
    const posted = new Date(Date.now() - 3 * 86400e3).toISOString().slice(0, 10);
    renderPanel({ ...(row([tailoredAna]) as object), postedDate: posted, checks: ['clearance'] }, 'tailored');
    expect(await screen.findByRole('heading', { level: 2, name: 'Engineer' })).toBeTruthy();
    expect(screen.getByText('Acme · Remote')).toBeTruthy();
    const posting = screen.getByRole('link', { name: 'Open posting ↗' });
    expect(posting.getAttribute('href')).toBe('https://x/a');
    expect(posting.parentElement?.textContent).toMatch(/^posted [23]d ago · Open posting ↗$/);
    expect(screen.getByText('May need a security clearance')).toBeTruthy();
    await screen.findByText(/Write cover letter/);
    const heads = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent?.replace(/\s+/g, ' ').trim());
    expect([heads[0], heads[heads.length - 1]]).toEqual(['Profiles', 'Job description Show']); // the chevron is an icon
    expect(screen.queryByLabelText('Description')).toBeNull();
  });

  it('footer: the step action is the green button, Hide for me a quiet link', async () => {
    renderPanel(row([prof('Ana', 'needs_tailor')]), 'ready');
    expect((await screen.findByRole('button', { name: 'Tailor' })).className).toContain('btn-success');
    expect(screen.getByRole('button', { name: 'Hide for me' }).className).toContain('link');
    cleanup();
    renderPanel(row([tailoredAna]), 'tailored');
    // Prepare: the card's "Ready to apply ✓" is the primary action; Download PDFs is secondary
    expect((await screen.findByRole('button', { name: 'Download PDFs' })).className).toContain('btn-outline');
    expect((await screen.findByRole('button', { name: 'Ready to apply: Ana' })).className).toContain('btn-success');
  });

  it('profile card: name + status pill, one Bid Track line, file row with PDF ↓', async () => {
    renderPanel(row([tailoredAna]), 'tailored');
    const card = await screen.findByRole('region', { name: 'Ana profile' });
    expect(within(card).getByRole('heading', { name: 'Ana' }).className).toContain('text-base');
    expect(within(card).getByText('Tailored').className).toContain('rounded-full');
    expect(within(card).getByText(/Not applied yet/).textContent).toBe('Match 70 · Not applied yet'); // Match in the status line
    expect(within(card).getByText('Ana_Acme.pdf')).toBeTruthy();
    expect(within(card).getByRole('heading', { name: 'Cover letter' }).className).toContain('text-sm font-semibold'); // 13 px
    expect(within(card).queryByText(/Answers \(/)).toBeNull();
    // the two most-used actions share the blue accent button; green stays for the status step "Ready to apply ✓"
    expect(within(card).getByRole('button', { name: 'Write cover letter' }).className).toContain('btn-accent');
    expect(within(card).getByRole('button', { name: 'Answer questions' }).className).toContain('btn-accent');
    expect(within(card).getAllByRole('button').filter((b) => b.className.includes('btn-success')).map((b) => b.textContent)).toEqual(['Ready to apply ✓']);
  });

  it('the card header holds the profile name and its status together and is set to stick to the top while that card scrolls', async () => {
    renderPanel(row([tailoredAna, prof('Raj', 'needs_tailor')]), 'tailored');
    const card = await screen.findByRole('region', { name: 'Ana profile' });
    const header = within(card).getByRole('heading', { name: 'Ana' }).closest('header')!;
    expect(within(header).getByText('Tailored')).toBeTruthy();
    // jsdom has no layout: that it really stays put (flush under the panel title) while the panel scrolls is measured in the browser sandbox
    expect(header.className).toContain('sticky');
  });

  it('the paste box and its Answer button sit above the answers, so the button does not move down as answers pile up', async () => {
    api.getResumeJob.mockResolvedValue({ _id: 'j1', status: 'completed', coverLetterText: '', screeningPairs: [{ question: 'Q1?', answer: 'A1.' }, { question: 'Q2?', answer: 'A2.' }] });
    renderPanel(row([tailoredAna]), 'tailored');
    const answers = await screen.findByRole('list', { name: 'Answers' });
    const follows = (el: HTMLElement) => !!(el.compareDocumentPosition(answers) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(follows(screen.getByLabelText('Paste the questions'))).toBe(true);
    expect(follows(screen.getByRole('button', { name: 'Answer questions' }))).toBe(true);
  });

  it("every card copies its own profile's cover letter and answers", async () => {
    api.getResumeJob.mockImplementation(async (id: string) => ({
      _id: id, status: 'completed', coverLetterText: id === 'j1' ? 'Letter for Ana' : 'Letter for Raj',
      screeningPairs: id === 'j2' ? [{ question: 'Q?', answer: 'Raj answer' }] : [],
    }));
    renderPanel(row([tailoredAna, prof('Raj', 'tailored', { tailoredJobId: 'j2', file: 'Raj.pdf' })]), 'tailored');
    const raj = await screen.findByRole('region', { name: 'Raj profile' });
    fireEvent.click(await within(raj).findByRole('button', { name: 'Copy cover letter' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Letter for Raj'));
    fireEvent.click(within(raj).getByText('Raj answer'));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Raj answer'));
    const ana = screen.getByRole('region', { name: 'Ana profile' });
    fireEvent.click(await within(ana).findByRole('button', { name: 'Copy cover letter' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Letter for Ana'));
  });

  it('reports unsaved work: pasted questions and a description edit', async () => {
    const onDirty = vi.fn();
    api.getJobRow.mockResolvedValue(row([tailoredAna]));
    render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><JobSidePanel rowId="a" step="tailored" minMatch={80} {...handlers()} onDirty={onDirty} /></SWRConfig>);
    fireEvent.change(await screen.findByLabelText('Paste the questions'), { target: { value: 'Why us?' } });
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(true));
    fireEvent.change(screen.getByLabelText('Paste the questions'), { target: { value: '' } });
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(false));
    fireEvent.click(screen.getByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByLabelText('Description'), { target: { value: 'New' } });
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(true));
  });

  it('Ready to apply ✓ marks that profile; a marked profile shows the pill and Undo ready; none for applied profiles', async () => {
    const h = renderPanel(row([tailoredAna]), 'tailored');
    fireEvent.click(await screen.findByRole('button', { name: 'Ready to apply: Ana' }));
    await waitFor(() => expect(api.setJobRowReady).toHaveBeenCalledWith('a', 'Ana', true));
    await waitFor(() => expect(h.onChanged).toHaveBeenCalled());
    cleanup();
    renderPanel(row([{ ...tailoredAna, readyAt: new Date().toISOString() }]), 'ready_to_apply');
    const card = await screen.findByRole('region', { name: 'Ana profile' });
    expect(within(card).getByText('To apply')).toBeTruthy();
    expect(within(card).queryByRole('button', { name: /Ready to apply:/ })).toBeNull();
    fireEvent.click(within(card).getByRole('button', { name: 'Undo ready' }));
    await waitFor(() => expect(api.setJobRowReady).toHaveBeenCalledWith('a', 'Ana', false));
    cleanup();
    renderPanel(row([{ ...tailoredAna, appliedAt: new Date().toISOString() }]), 'applied');
    await screen.findByRole('region', { name: 'Ana profile' });
    expect(screen.queryByRole('button', { name: /Ready to apply/ })).toBeNull();
  });

  it('after Save the panel shows the saved description, and Edit details starts from it', async () => {
    api.updateJobApplyRowInfo.mockResolvedValue({ _id: 'a', jdText: 'New text' });
    renderPanel(row([tailoredAna]));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByDisplayValue('Build things.'), { target: { value: 'New text' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByLabelText('Description')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: /Job description/ }));
    expect(await screen.findByText('New text')).toBeTruthy();
    expect(screen.queryByText('Build things.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Edit details' }));
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('New text');
  });

  it('a failed load shows an error with Retry, not "Loading…" for good; the panel has a name while it loads', async () => {
    api.getJobRow.mockRejectedValue(new Error('down'));
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <JobSidePanel rowId="a" step="tailored" minMatch={80} {...handlers()} />
      </SWRConfig>,
    );
    expect(screen.getByRole('dialog', { name: 'Loading job…' })).toBeTruthy();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load this job")).toBeTruthy();
    api.getJobRow.mockResolvedValue(row([tailoredAna]));
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('region', { name: 'Ana profile' })).toBeTruthy();
  });

  it('a failed description load says so with Retry instead of "Loading…"', async () => {
    api.getJobApplyRow.mockRejectedValue(new Error('down'));
    renderPanel(row([tailoredAna]));
    fireEvent.click(await screen.findByRole('button', { name: /Job description/ }));
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load the description")).toBeTruthy();
    api.getJobApplyRow.mockResolvedValue({ _id: 'a', jdText: 'Build things.' });
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Build things.')).toBeTruthy();
  });

  it('Cancel leaves the description edit without saving', async () => {
    renderPanel(row([tailoredAna]));
    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    fireEvent.change(await screen.findByDisplayValue('Build things.'), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    fireEvent.click(screen.getByRole('button', { name: /Job description/ }));
    expect(screen.getByText('Build things.')).toBeTruthy();
    expect(api.updateJobApplyRowInfo).not.toHaveBeenCalled();
  });
});
