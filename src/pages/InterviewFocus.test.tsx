// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { SWRConfig } from 'swr';
import InterviewFocusPage, { backTarget } from './InterviewFocus';
import { notify } from '../lib/notify';

const m = vi.hoisted(() => ({
  getInterview: vi.fn(),
  updateInterviewStage: vi.fn(),
  deleteInterview: vi.fn(),
  listCallers: vi.fn(),
}));

vi.mock('../api/endpoints', async () => ({
  ...(await vi.importActual<typeof import('../api/endpoints')>('../api/endpoints')),
  ...m,
}));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'me', role: 'staff' } }) }));
vi.mock('../components/ThemeToggle', () => ({ default: () => null }));
vi.mock('../components/interview/ApplicationFields', () => ({ default: () => null }));
vi.mock('../components/interview/CallerFields', () => ({ default: () => null }));
vi.mock('../components/interview/RoundEvaluationSection', () => ({ default: () => null }));

const interview = (note = '') => ({
  _id: 'iv1', accountId: 'a1', createdBy: 'me', companyName: 'Acme Corp', status: 'scheduled',
  stageHistory: [{ id: 'r1', stage: 'intro', status: 'scheduled', scheduledAt: '2030-01-01T10:00:00Z', note }],
});

function Where() {
  const { pathname } = useLocation();
  return <p data-testid="where">{pathname}</p>;
}

function renderPage(url = '/interview/iv1') {
  return render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route path="/interview/:id" element={<InterviewFocusPage />} />
          <Route path="/interviews" element={<Where />} />
          <Route path="/away" element={<Where />} />
        </Routes>
      </MemoryRouter>
    </SWRConfig>,
  );
}

const deferred = () => {
  let resolve: (v: unknown) => void = () => {};
  const promise = new Promise((res) => { resolve = res; });
  return { promise, resolve };
};

beforeEach(() => {
  // jsdom has no scrollIntoView (the stage stepper scrolls the picked stage into view).
  Element.prototype.scrollIntoView = vi.fn();
  m.getInterview.mockResolvedValue(interview());
  m.listCallers.mockResolvedValue({ callers: [], canManage: false });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('InterviewFocus', () => {
  it('Delete asks first, sends one request on a double click, then goes back to Interviews', async () => {
    const del = deferred();
    m.deleteInterview.mockReturnValue(del.promise);
    renderPage();
    fireEvent.click(await screen.findByRole('button', { name: 'Delete interview' }));
    const dialog = await screen.findByRole('dialog', { name: 'Delete interview?' });
    const confirm = within(dialog).getByRole('button', { name: 'Delete interview' });
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    expect(m.deleteInterview).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole('button', { name: 'Deleting interview…' })).toBeTruthy();
    expect(screen.getByRole('dialog', { name: 'Delete interview?' })).toBeTruthy();
    await act(async () => { del.resolve({}); });
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/interviews'));
  });

  it('a failed load says so with Retry and a way back', async () => {
    m.getInterview.mockRejectedValue(new TypeError('Failed to fetch'));
    renderPage();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain("Couldn't load this interview");
    expect(screen.getByRole('link', { name: /Back to Interviews/ })).toBeTruthy();
    m.getInterview.mockResolvedValue(interview());
    fireEvent.click(within(alert).getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('heading', { name: 'Acme Corp' })).toBeTruthy();
  });

  it('note autosaves never overlap: newer text waits for the save in flight, then goes in one request', async () => {
    const first = deferred();
    m.updateInterviewStage.mockReturnValueOnce(first.promise).mockResolvedValue(interview('Prep the system design'));
    renderPage();
    const notes = await screen.findByLabelText('Notes for this round');
    fireEvent.change(notes, { target: { value: 'Prep' } });
    fireEvent.blur(notes);
    await waitFor(() => expect(m.updateInterviewStage).toHaveBeenCalledTimes(1));
    expect(m.updateInterviewStage.mock.calls[0][2]).toEqual({ note: 'Prep' });
    expect(await screen.findByText('Saving…')).toBeTruthy();
    fireEvent.change(notes, { target: { value: 'Prep the system' } });
    fireEvent.blur(notes);
    fireEvent.change(notes, { target: { value: 'Prep the system design' } });
    fireEvent.blur(notes);
    await act(async () => {});
    expect(m.updateInterviewStage).toHaveBeenCalledTimes(1);
    await act(async () => { first.resolve(interview('Prep')); });
    await waitFor(() => expect(m.updateInterviewStage).toHaveBeenCalledTimes(2));
    expect(m.updateInterviewStage.mock.calls[1][2]).toEqual({ note: 'Prep the system design' });
    await waitFor(() => expect(screen.getByText('Saved')).toBeTruthy());
    // The older response did not put the older text back.
    expect((notes as HTMLTextAreaElement).value).toBe('Prep the system design');
  });

  it('a failed note save says so, with Retry', async () => {
    m.updateInterviewStage.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(interview('Prep'));
    renderPage();
    const notes = await screen.findByLabelText('Notes for this round');
    fireEvent.change(notes, { target: { value: 'Prep' } });
    fireEvent.blur(notes);
    expect(await screen.findByText(/Couldn't save/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Retry saving the notes' }));
    await waitFor(() => expect(m.updateInterviewStage).toHaveBeenCalledTimes(2));
    expect(m.updateInterviewStage.mock.calls[1][2]).toEqual({ note: 'Prep' });
    expect(await screen.findByText('Saved')).toBeTruthy();
  });

  it('notes saved from the round form replace the shown notes (nothing typed is pending)', async () => {
    m.getInterview.mockResolvedValue(interview('old notes'));
    m.updateInterviewStage.mockResolvedValue(interview('notes from the form'));
    renderPage();
    const notes = await screen.findByLabelText('Notes for this round');
    expect((notes as HTMLTextAreaElement).value).toBe('old notes');
    fireEvent.click(screen.getByRole('button', { name: 'Edit round' }));
    const panel = await screen.findByRole('dialog', { name: 'Acme Corp' });
    fireEvent.change(within(panel).getByLabelText('Notes'), { target: { value: 'notes from the form' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(m.updateInterviewStage).toHaveBeenCalledTimes(1));
    await waitFor(() => expect((screen.getByLabelText('Notes for this round') as HTMLTextAreaElement).value).toBe('notes from the form'));
  });

  it('says "round" for entries: Round 1, Add round', async () => {
    renderPage();
    expect(await screen.findByText('Round 1')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add round' })).toBeTruthy();
    expect(screen.queryByText(/Stage 1|Add stage/)).toBeNull();
  });

  it('Back goes to the page it was opened from (?from=), else the interview on Interviews', async () => {
    renderPage('/interview/iv1?from=%2Finterviews%2Fcallers%3Fcaller%3Dc1');
    const back = await screen.findByRole('link', { name: 'Interviews' });
    expect(back.getAttribute('href')).toBe('/interviews/callers?caller=c1');
    expect(backTarget(undefined, null, 'iv1')).toBe('/interviews?panel=iv1');
    expect(backTarget('/interviews/calendar?range=next_week', null, 'iv1')).toBe('/interviews/calendar?range=next_week');
    // Another site is never a way back.
    expect(backTarget(undefined, '//evil.test/x', 'iv1')).toBe('/interviews?panel=iv1');
    expect(backTarget(undefined, 'https://evil.test', 'iv1')).toBe('/interviews?panel=iv1');
  });

  it('a notes save that fails after leaving the round shows an error toast with Retry, which sends the text', async () => {
    const action = vi.spyOn(notify, 'action').mockImplementation(() => '');
    m.getInterview.mockResolvedValue({
      ...interview(),
      stageHistory: [
        { id: 'r1', stage: 'intro', status: 'scheduled', scheduledAt: '2030-01-01T10:00:00Z', note: '' },
        { id: 'r2', stage: 'tech1', status: 'scheduled', scheduledAt: '2030-01-02T10:00:00Z', note: '' },
      ],
    });
    m.updateInterviewStage.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValue(interview('Last words'));
    renderPage('/interview/iv1?stage=r1');
    const notes = await screen.findByLabelText('Notes for this round');
    fireEvent.change(notes, { target: { value: 'Last words' } });
    // Switching rounds unmounts the workspace, whose last save fails.
    fireEvent.click(screen.getByRole('tab', { name: /Tech/ }));
    await waitFor(() => expect(action).toHaveBeenCalledTimes(1));
    const [msg, label, retry] = action.mock.calls[0];
    expect(msg).toBe("Couldn't save your notes for this round.");
    expect(label).toBe('Retry');
    (retry as () => void)();
    await waitFor(() => expect(m.updateInterviewStage).toHaveBeenCalledTimes(2));
    expect(m.updateInterviewStage.mock.calls[1].slice(1)).toEqual(['r1', { note: 'Last words' }]);
    action.mockRestore();
  });

  it('closing the tab with typed notes not sent yet sends them with keepalive', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', { status: 200 }));
    // The unmount save at the end of the test never settles (the page is gone by then).
    m.updateInterviewStage.mockReturnValue(new Promise(() => {}));
    renderPage();
    const notes = await screen.findByLabelText('Notes for this round');
    fireEvent.change(notes, { target: { value: 'Typed just now' } });
    window.dispatchEvent(new Event('pagehide'));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toContain('/interviews/iv1/stages/r1');
    expect(init).toMatchObject({ method: 'PATCH', keepalive: true, body: JSON.stringify({ note: 'Typed just now' }) });
    fetchSpy.mockRestore();
  });
});
