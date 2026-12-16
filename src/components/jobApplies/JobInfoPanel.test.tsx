// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';

const api = vi.hoisted(() => ({
  getJobApplyRow: vi.fn(),
  updateJobApplyRowUrl: vi.fn(),
  updateJobApplyRowInfo: vi.fn(),
  syncJobApplyRunInfo: vi.fn(),
}));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

import JobInfoPanel from './JobInfoPanel';

const row = (url: string) => ({
  _id: 'row1', url, title: 'Backend Engineer', company: 'Acme', status: 'scored', screen: 'valid',
  extraction: {}, jdText: 'Build things', info: null, scores: [],
});

beforeEach(() => {
  let url = 'https://jobs.example.com/1';
  api.getJobApplyRow.mockImplementation(async () => row(url));
  api.updateJobApplyRowUrl.mockImplementation(async (_id: string, next: string) => row((url = next)));
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const renderPanel = (canEdit = true) => render(
  <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
    <JobInfoPanel rowId="row1" runId="run1" onClose={() => {}} canEdit={canEdit} />
  </SWRConfig>,
);

it('changes the link without saving the rest of the form', async () => {
  renderPanel();
  fireEvent.click(await screen.findByRole('button', { name: 'Change link' }));
  const input = screen.getByLabelText('Link');
  fireEvent.change(input, { target: { value: ' https://careers.acme.com/77 ' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(api.updateJobApplyRowUrl).toHaveBeenCalledWith('row1', 'https://careers.acme.com/77'));
  expect(api.updateJobApplyRowInfo).not.toHaveBeenCalled();
  expect(await screen.findByText('https://careers.acme.com/77')).toBeTruthy();
  expect(notify.success).toHaveBeenCalledWith('Link changed');
});

it('keeps the editor open and reports a refused link', async () => {
  api.updateJobApplyRowUrl.mockRejectedValue(new Error('Another job in this run already has that link.'));
  renderPanel();
  fireEvent.click(await screen.findByRole('button', { name: 'Change link' }));
  fireEvent.change(screen.getByLabelText('Link'), { target: { value: 'https://x.com/2' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save link' }));
  await waitFor(() => expect(notify.error).toHaveBeenCalled());
  expect(screen.getByLabelText('Link')).toBeTruthy();
});

it('has no link editor for people who cannot correct jobs', async () => {
  renderPanel(false);
  await screen.findByText('Job info');
  await waitFor(() => expect(api.getJobApplyRow).toHaveBeenCalled());
  expect(screen.queryByRole('button', { name: 'Change link' })).toBeNull();
});

it('asks before Escape or the X discards unsaved edits, and tells the page it is dirty', async () => {
  const onClose = vi.fn();
  const onDirty = vi.fn();
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <JobInfoPanel rowId="row1" runId="run1" onClose={onClose} onDirty={onDirty} canEdit />
    </SWRConfig>,
  );
  fireEvent.change(await screen.findByLabelText('Title'), { target: { value: 'Staff Engineer' } });
  await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(true));

  fireEvent.keyDown(screen.getByRole('complementary', { name: 'Job info' }), { key: 'Escape' });
  const ask = await screen.findByRole('dialog');
  expect(ask.textContent).toContain('Discard unsaved changes?');
  fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(onClose).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Close job info' }));
  fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Discard' }));
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  expect(onDirty).toHaveBeenLastCalledWith(false);
});

it('closes at once when nothing was edited', async () => {
  const onClose = vi.fn();
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <JobInfoPanel rowId="row1" runId="run1" onClose={onClose} canEdit />
    </SWRConfig>,
  );
  await screen.findByLabelText('Title');
  fireEvent.click(screen.getByRole('button', { name: 'Close job info' }));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole('dialog')).toBeNull();
});
