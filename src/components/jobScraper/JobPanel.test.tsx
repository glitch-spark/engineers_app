// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import JobPanel from './JobPanel';

const api = vi.hoisted(() => ({ getScrapedJob: vi.fn(), fetchScrapedJobDescription: vi.fn(), updateScrapedJob: vi.fn(), undoScrapedJobEdit: vi.fn(), setDayCompany: vi.fn(), reviewDayJobs: vi.fn(), setCompanySize: vi.fn(), finalReview: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const DETAIL = {
  id: 'j1', url: 'https://x/j1', title: 'Backend Engineer', company: 'Acme', location: 'Remote', postedAt: '2026-12-02T06:00:00',
  day: '2026-12-02', review: 'new', reviewBy: null, reviewAt: null, facts: null, description: 'Build things', edits: {},
  suspectCompany: false, site: 'himalayas', sameCompanyToday: 1, companyKey: 'acme',
};
const onClose = vi.fn(), onMove = vi.fn(), onAdvance = vi.fn(), onChanged = vi.fn();
const renderPanel = () => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <JobPanel id="j1" onClose={onClose} onMove={onMove} onAdvance={onAdvance} onChanged={onChanged} />
  </SWRConfig>,
);

beforeEach(() => {
  api.getScrapedJob.mockResolvedValue(DETAIL);
  api.reviewDayJobs.mockResolvedValue({ updated: 1 });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('JobPanel', () => {
  it('shows the job; J/K move, A approves then moves on, S skips, Esc closes', async () => {
    renderPanel();
    await screen.findByText('Backend Engineer');
    fireEvent.keyDown(window, { key: 'j' });
    expect(onMove).toHaveBeenLastCalledWith(1);
    fireEvent.keyDown(window, { key: 'k' });
    expect(onMove).toHaveBeenLastCalledWith(-1);
    fireEvent.keyDown(window, { key: 'a' });
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'approved', ids: ['j1'] }));
    await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
    expect(api.getScrapedJob).toHaveBeenCalledTimes(2); // the panel refreshes its own data
    expect(onChanged).toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 's' });
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenLastCalledWith('2026-12-02', { status: 'skipped', ids: ['j1'] }));
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  it('repeats and open dialogs are ignored; Undo is disabled while there are unsaved edits', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, edits: { title: { by: 'Dana', at: '2026-12-02T06:00:00' } } });
    renderPanel();
    await screen.findByText(/edited by Dana/);
    fireEvent.keyDown(window, { key: 'j', repeat: true });
    expect(onMove).not.toHaveBeenCalled();
    const dialog = document.body.appendChild(document.createElement('div'));
    dialog.setAttribute('role', 'dialog');
    fireEvent.keyDown(window, { key: 'j' });
    expect(onMove).not.toHaveBeenCalled();
    dialog.remove();
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Other' } });
    expect((screen.getByRole('button', { name: 'Undo Title' }) as HTMLButtonElement).disabled).toBe(true);
  });

  it('says "1 job" for a single job', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, suspectCompany: true, sameCompanyToday: 1 });
    renderPanel();
    await screen.findByRole('button', { name: 'Fix company for all 1 job from himalayas today' });
  });

  it('Save sends only changed fields', async () => {
    api.updateScrapedJob.mockResolvedValue({ ...DETAIL, company: 'Acme Inc', edits: { company: { by: 'Dana', at: new Date().toISOString() } } });
    renderPanel();
    await screen.findByText('Backend Engineer');
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Acme Inc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateScrapedJob).toHaveBeenCalledWith('j1', { company: 'Acme Inc' }));
    expect(await screen.findByText(/edited by Dana · just now/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('keys are ignored while typing', async () => {
    renderPanel();
    await screen.findByText('Backend Engineer');
    fireEvent.keyDown(screen.getByLabelText('Description'), { key: 'a' });
    fireEvent.keyDown(screen.getByLabelText('Description'), { key: 'j' });
    expect(api.reviewDayJobs).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
  });

  it('a failed save shows the server message and keeps the edits', async () => {
    api.updateScrapedJob.mockRejectedValue(new Error('That link belongs to another job'));
    renderPanel();
    await screen.findByText('Backend Engineer');
    fireEvent.change(screen.getByLabelText('Link'), { target: { value: 'https://x/other' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toContain('That link belongs to another job');
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
  });

  it('Undo reverts an edited field', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, edits: { title: { by: 'Dana', at: '2026-12-02T06:00:00' } } });
    api.undoScrapedJobEdit.mockResolvedValue(DETAIL);
    renderPanel();
    await screen.findByText(/edited by Dana/);
    fireEvent.click(screen.getByRole('button', { name: 'Undo Title' }));
    await waitFor(() => expect(api.undoScrapedJobEdit).toHaveBeenCalledWith('j1', 'title'));
    await waitFor(() => expect(screen.queryByText(/edited by Dana/)).toBeNull());
  });

  it('suspect company: fix it for every job from the site today', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, suspectCompany: true, sameCompanyToday: 7 });
    api.setDayCompany.mockResolvedValue({ updated: 7 });
    renderPanel();
    fireEvent.click(await screen.findByRole('button', { name: 'Fix company for all 7 jobs from himalayas today' }));
    fireEvent.change(screen.getByLabelText('New company name'), { target: { value: 'Real Co' } });
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.setDayCompany).toHaveBeenCalledWith('2026-12-02', { from: 'acme', site: 'himalayas', company: 'Real Co' }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
  });
});

describe('JobPanel waiting and errors', () => {
  it('a failed load shows an error with Retry, not raw red text', async () => {
    api.getScrapedJob.mockRejectedValue(new Error('down'));
    renderPanel();
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText("Couldn't load this job")).toBeTruthy();
    api.getScrapedJob.mockResolvedValue(DETAIL);
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Backend Engineer')).toBeTruthy();
  });

  it('Approve says Approving… while it runs, and a double click sends one request', async () => {
    let done!: (v: unknown) => void;
    api.reviewDayJobs.mockReturnValueOnce(new Promise((r) => { done = r; }));
    renderPanel();
    const btn = await screen.findByRole('button', { name: 'Approve' });
    fireEvent.click(btn);
    fireEvent.click(btn);
    expect(api.reviewDayJobs).toHaveBeenCalledTimes(1);
    expect(btn.getAttribute('aria-busy')).toBe('true');
    expect(btn.textContent).toBe('Approving…');
    done({ updated: 1 });
    await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
  });
});

describe('JobPanel company size', () => {
  const renderIt = () => render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <JobPanel id="j1" onClose={onClose} onMove={onMove} onAdvance={onAdvance} onChanged={onChanged} />
    </SWRConfig>,
  );
  const pick = (value: string) => fireEvent.change(screen.getByLabelText('Exact size (optional)'), { target: { value } });

  it('sets the size for the company, then reads the job again and tells the list', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, companySize: null, sizeBand: 'unknown', sizeManual: null });
    api.setCompanySize.mockResolvedValue({ companyKey: 'acme', companySize: '201-500 employees', sizeBand: 'le1k', sizeManual: { by: 'Ana', at: '2026-12-16T10:00:00' }, suspectCompany: false, jobsUpdated: 3 });
    renderIt();
    await screen.findByLabelText('Company size');
    pick('201-500');
    fireEvent.click(screen.getByRole('button', { name: 'Save size' }));
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', '201-500'));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(api.getScrapedJob).toHaveBeenCalledTimes(2);
  });

  it('is disabled while the Company field has unsaved edits', async () => {
    renderIt();
    await screen.findByLabelText('Company size');
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Acme Inc' } });
    expect((screen.getByLabelText('Company size') as HTMLSelectElement).disabled).toBe(true);
    expect((screen.getByLabelText('Exact size (optional)') as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText('Save the company change first')).toBeTruthy();
  });

  it('cannot be set for a job-board company', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, company: 'Dice', suspectCompany: true });
    renderIt();
    expect(await screen.findByText('Fix the company first')).toBeTruthy();
    expect((screen.getByLabelText('Company size') as HTMLInputElement).disabled).toBe(true);
  });

  it('Next asks before dropping an unsaved size', async () => {
    renderIt();
    await screen.findByLabelText('Company size');
    pick('201-500 employees');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getByText('Discard changes?')).toBeTruthy();
  });

  it('Approve and Skip ask before dropping an unsaved size, and go on only when told to', async () => {
    renderIt();
    await screen.findByLabelText('Company size');
    pick('201-500 employees');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Discard the company size?')).toBeTruthy();
    expect(api.reviewDayJobs).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.reviewDayJobs).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'skipped', ids: ['j1'] }));
    expect(api.setCompanySize).not.toHaveBeenCalled();
  });

  it('a size typed before the Company was edited cannot be saved to the old company', async () => {
    renderIt();
    await screen.findByLabelText('Company size');
    pick('201-500 employees');
    expect(screen.getByRole('button', { name: 'Save size' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Company'), { target: { value: 'Acme Inc' } });
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
    expect(screen.getByText('Save the company change first')).toBeTruthy();
  });
});

describe('JobPanel layout and description', () => {
  const renderJobs = () => render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <JobPanel id="j1" onClose={onClose} onMove={onMove} onAdvance={onAdvance} onChanged={onChanged} />
    </SWRConfig>,
  );

  it('heading, warning box, description, Approve / Skip / Next and the keys hint', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, role: 'backend', sizeBand: 'gt5k', facts: { workMode: 'remote', locations: [], workAuth: 'citizens_only', clearance: 'none', seniority: null, minYears: null, source: 'rules' } });
    renderJobs();
    expect(await screen.findByRole('heading', { name: 'Backend Engineer', level: 2 })).toBeTruthy();
    expect(screen.getByText('Acme · Remote')).toBeTruthy();
    expect(screen.getByText(/Backend · Remote · 5k\+ · posted \d+d ago/)).toBeTruthy();
    expect(screen.getByText('US citizens only')).toBeTruthy();
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Build things');
    expect(screen.getByText('Keys: A approve · S skip · J/K next/previous')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onMove).toHaveBeenCalledWith(1);
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'approved', ids: ['j1'] }));
    await waitFor(() => expect(onAdvance).toHaveBeenCalled());
  });

  const typeIn = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

  it('opens straight in the edit form, no Save/Cancel until something changes', async () => {
    renderJobs();
    expect(((await screen.findByLabelText('Company')) as HTMLInputElement).value).toBe('Acme');
    expect((screen.getByLabelText('Title') as HTMLInputElement).value).toBe('Backend Engineer');
    expect((screen.getByLabelText('Posted date') as HTMLInputElement).value).toBe('2026-12-02');
    expect(screen.queryByRole('button', { name: 'Edit details' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Open posting' })).toHaveLength(1);
    typeIn('Company', 'Acme Inc');
    expect(screen.getByText('Unsaved changes')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Save' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect((screen.getByLabelText('Company') as HTMLInputElement).value).toBe('Acme');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('typing in a field does not fire shortcuts; Esc blurs the field and keeps the panel open', async () => {
    renderJobs();
    const company = (await screen.findByLabelText('Company')) as HTMLInputElement;
    company.focus();
    for (const key of ['a', 's', 'j', 'k', 'e']) fireEvent.keyDown(company, { key });
    expect(api.reviewDayJobs).not.toHaveBeenCalled();
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.keyDown(company, { key: 'Escape' });
    expect(document.activeElement).not.toBe(company);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('Approve with unsaved edits saves first, then approves', async () => {
    api.updateScrapedJob.mockResolvedValue({ ...DETAIL, company: 'Acme Inc' });
    renderJobs();
    await screen.findByLabelText('Company');
    typeIn('Company', 'Acme Inc');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    await waitFor(() => expect(onAdvance).toHaveBeenCalled());
    expect(api.updateScrapedJob).toHaveBeenCalledWith('j1', { company: 'Acme Inc' });
    expect(api.updateScrapedJob.mock.invocationCallOrder[0]).toBeLessThan(api.reviewDayJobs.mock.invocationCallOrder[0]);
  });

  it('a failed save shows the error and does not approve', async () => {
    api.updateScrapedJob.mockRejectedValue(new Error('That link belongs to another job'));
    renderJobs();
    await screen.findByLabelText('Company');
    typeIn('Link', 'https://x/other');
    fireEvent.click(screen.getByRole('button', { name: 'Approve' }));
    expect((await screen.findByRole('alert')).textContent).toContain('That link belongs to another job');
    expect(api.reviewDayJobs).not.toHaveBeenCalled();
    expect(onAdvance).not.toHaveBeenCalled();
  });

  it('Next with unsaved edits asks "Discard changes?"', async () => {
    renderJobs();
    await screen.findByLabelText('Company');
    typeIn('Company', 'Acme Inc');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(onMove).not.toHaveBeenCalled();
    expect(screen.getByText('Discard changes?')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(onMove).toHaveBeenCalledWith(1)); // the dialog answers asynchronously
  });

  it('edited fields keep their Undo outside the form', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, edits: { title: { by: 'Dana', at: '2026-12-02T06:00:00' } } });
    api.undoScrapedJobEdit.mockResolvedValue(DETAIL);
    renderJobs();
    fireEvent.click(await screen.findByRole('button', { name: 'Undo Title' }));
    await waitFor(() => expect(api.undoScrapedJobEdit).toHaveBeenCalledWith('j1', 'title'));
  });

  it('no stored description: loads it once and fills the untouched field', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, description: '' });
    let done: (v: unknown) => void = () => {};
    api.fetchScrapedJobDescription.mockReturnValue(new Promise((r) => { done = r; }));
    renderJobs();
    expect(await screen.findByText('Loading description…')).toBeTruthy();
    done({ description: 'Fetched text', status: 'ok' });
    await waitFor(() => expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Fetched text'));
    expect(api.fetchScrapedJobDescription).toHaveBeenCalledTimes(1);
    expect(api.fetchScrapedJobDescription).toHaveBeenCalledWith('j1');
  });

  it('a fetched description does not overwrite what the user typed', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, description: '' });
    let done: (v: unknown) => void = () => {};
    api.fetchScrapedJobDescription.mockReturnValue(new Promise((r) => { done = r; }));
    renderJobs();
    await screen.findByText('Loading description…');
    typeIn('Description', 'My own text');
    done({ description: 'Fetched text', status: 'ok' });
    await waitFor(() => expect(api.getScrapedJob).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('My own text');
  });

  it('typing then clearing the description never saves an empty description over the fetched text', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, description: '' });
    let done: (v: unknown) => void = () => {};
    api.fetchScrapedJobDescription.mockReturnValue(new Promise((r) => { done = r; }));
    renderJobs();
    await screen.findByText('Loading description…');
    typeIn('Description', 'x');
    typeIn('Description', '');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    done({ description: 'Fetched text', status: 'ok' });
    await waitFor(() => expect((screen.getByLabelText('Description') as HTMLTextAreaElement).value).toBe('Fetched text'));
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('reports unsaved edits to the parent and clears the flag on unmount', async () => {
    const onDirty = vi.fn();
    const { unmount } = render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <JobPanel id="j1" onClose={onClose} onMove={onMove} onAdvance={onAdvance} onChanged={onChanged} onDirty={onDirty} />
      </SWRConfig>,
    );
    await screen.findByLabelText('Company');
    typeIn('Company', 'Acme Inc');
    expect(onDirty).toHaveBeenLastCalledWith(true);
    unmount();
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });

  it('a closed posting says so', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, description: '' });
    api.fetchScrapedJobDescription.mockResolvedValue({ description: '', status: 'closed', reason: 'job closed (HTTP 404)' });
    renderJobs();
    expect(await screen.findByText('This job looks closed: job closed (HTTP 404)')).toBeTruthy();
  });

  it('a failed load offers the posting and Retry', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, description: '' });
    api.fetchScrapedJobDescription.mockResolvedValueOnce({ description: '', status: 'failed', reason: 'timed out' });
    renderJobs();
    expect(await screen.findByText(/Couldn't load the description/)).toBeTruthy();
    expect(screen.getAllByRole('link', { name: 'Open posting ↗' })).toHaveLength(1);
    api.fetchScrapedJobDescription.mockResolvedValueOnce({ description: 'Second try', status: 'ok' });
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Second try')).toBeTruthy();
    expect(api.fetchScrapedJobDescription).toHaveBeenCalledTimes(2);
  });

  it('no description call when the job has one', async () => {
    renderJobs();
    await screen.findByText('Build things');
    expect(api.fetchScrapedJobDescription).not.toHaveBeenCalled();
  });

  it('a decided job shows its status and Undo, which does not move on', async () => {
    api.getScrapedJob.mockResolvedValue({ ...DETAIL, review: 'approved' });
    renderJobs();
    expect(await screen.findByText('✓ Approved')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(api.reviewDayJobs).toHaveBeenCalledWith('2026-12-02', { status: 'new', ids: ['j1'] }));
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(onAdvance).not.toHaveBeenCalled();
  });
});

describe('JobPanel on the Approved step', () => {
  const WAITING = { ...DETAIL, review: 'proposed', proposedBy: 'Michael', proposedAt: '2026-12-02T10:00:00' };
  const renderStep = (canDecide: boolean) => render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <JobPanel id="j1" step="approved" canDecide={canDecide} onClose={onClose} onMove={onMove} onAdvance={onAdvance} onChanged={onChanged} />
    </SWRConfig>,
  );
  beforeEach(() => {
    api.getScrapedJob.mockResolvedValue(WAITING);
    api.finalReview.mockResolvedValue({ updated: 1 });
  });

  it('says who approved it and when', async () => {
    renderStep(true);
    expect(await screen.findByText(/Approved by Michael/)).toBeTruthy();
  });

  it.each([['Move to To tailor', 'approve'], ['Send back', 'back'], ['Skip', 'skip']])(
    'a manager presses %j: the job gets that decision and the panel moves on', async (label, action) => {
      renderStep(true);
      await screen.findByText('Backend Engineer');
      expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: label }));
      await waitFor(() => expect(api.finalReview).toHaveBeenCalledWith('2026-12-02', { action, ids: ['j1'] }));
      await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
      expect(onChanged).toHaveBeenCalled();
      expect(api.reviewDayJobs).not.toHaveBeenCalled();
    },
  );

  it('a sent-back job reloads as new without breaking the panel', async () => {
    api.finalReview.mockImplementation(async () => { api.getScrapedJob.mockResolvedValue({ ...DETAIL, review: 'new' }); return { updated: 1 }; });
    renderStep(true);
    await screen.findByText('Backend Engineer');
    fireEvent.click(screen.getByRole('button', { name: 'Send back' }));
    expect(await screen.findByText('Sent back to To review')).toBeTruthy();
    await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
  });

  it('for a manager, A moves it to To tailor and S skips it', async () => {
    renderStep(true);
    await screen.findByText('Backend Engineer');
    fireEvent.keyDown(window, { key: 'a' });
    await waitFor(() => expect(api.finalReview).toHaveBeenCalledWith('2026-12-02', { action: 'approve', ids: ['j1'] }));
    await waitFor(() => expect(onAdvance).toHaveBeenCalledTimes(1));
    fireEvent.keyDown(window, { key: 's' });
    await waitFor(() => expect(api.finalReview).toHaveBeenCalledWith('2026-12-02', { action: 'skip', ids: ['j1'] }));
    expect(screen.getByText(/A move to To tailor · S skip/)).toBeTruthy();
  });

  it('a manager edits the job and saves it', async () => {
    api.updateScrapedJob.mockResolvedValue({ ...WAITING, title: 'Staff Backend Engineer' });
    renderStep(true);
    await screen.findByText('Backend Engineer');
    const title = screen.getByLabelText('Title') as HTMLInputElement;
    expect(title.readOnly).toBe(false);
    fireEvent.change(title, { target: { value: 'Staff Backend Engineer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.updateScrapedJob).toHaveBeenCalledWith('j1', { title: 'Staff Backend Engineer' }));
  });

  it('anyone else can read it but not change or decide it', async () => {
    renderStep(false);
    await screen.findByText('Backend Engineer');
    for (const label of ['Company', 'Title', 'Location', 'Link', 'Description']) {
      expect((screen.getByLabelText(label) as HTMLInputElement).readOnly).toBe(true);
    }
    expect((screen.getByLabelText('Company size') as HTMLSelectElement).disabled).toBe(true);
    expect(screen.getByText("Only a manager can change this")).toBeTruthy();
    expect(screen.getByText("Waiting for a manager's check")).toBeTruthy();
    for (const label of ['Move to To tailor', 'Send back', 'Skip', 'Approve']) expect(screen.queryByRole('button', { name: label })).toBeNull();
    fireEvent.keyDown(window, { key: 'a' });
    fireEvent.keyDown(window, { key: 's' });
    expect(api.finalReview).not.toHaveBeenCalled();
    expect(api.reviewDayJobs).not.toHaveBeenCalled();
    fireEvent.keyDown(window, { key: 'j' });
    expect(onMove).toHaveBeenLastCalledWith(1);
  });
});
