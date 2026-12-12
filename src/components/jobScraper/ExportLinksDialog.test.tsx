// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import ExportLinksDialog, { sheetLinkProblem } from './ExportLinksDialog';

const api = vi.hoisted(() => ({ exportCompanyLinks: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), info: vi.fn(), warn: vi.fn(), link: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const LINK = 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit#gid=0';
const field = () => screen.getByLabelText(/Google Sheet link/);
const submit = () => fireEvent.click(screen.getByRole('button', { name: 'Export 2 jobs' }));

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe('ExportLinksDialog', () => {
  it('checks the link after interaction, not while typing', () => {
    render(<ExportLinksDialog day="2026-12-12" ids={['a', 'b']} serviceAccount="bot@x.iam.gserviceaccount.com" onClose={() => {}} />);
    expect(screen.getByText('bot@x.iam.gserviceaccount.com')).toBeTruthy();
    expect(screen.getByText('2026-12-12 - unknown sized company')).toBeTruthy();
    fireEvent.change(field(), { target: { value: 'https://example.com' } });
    expect(field().getAttribute('aria-invalid')).toBe('false'); // still typing
    fireEvent.blur(field());
    expect(field().getAttribute('aria-invalid')).toBe('true');
    expect(screen.getByText(/paste a Google Sheets link/)).toBeTruthy();
    submit();
    expect(api.exportCompanyLinks).not.toHaveBeenCalled();
  });

  it('exports the ticked jobs and closes with a link to the tab', async () => {
    api.exportCompanyLinks.mockResolvedValue({ count: 2, added: 1, alreadyInTab: 1, tab: '2026-12-12 - unknown sized company',
      tabUrl: 'https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit#gid=7', sheetTitle: 'S', sheetUrl: LINK });
    const onClose = vi.fn();
    render(<ExportLinksDialog day="2026-12-12" ids={['a', 'b']} serviceAccount={null} onClose={onClose} />);
    fireEvent.change(field(), { target: { value: ` ${LINK} ` } });
    submit();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.exportCompanyLinks).toHaveBeenCalledWith('2026-12-12', { sheetUrl: LINK, ids: ['a', 'b'] });
    expect(notify.link.mock.calls[0][0]).toBe('Added 1 company to “2026-12-12 - unknown sized company” · 1 already there');
  });

  it('keeps the dialog open with the server error', async () => {
    api.exportCompanyLinks.mockRejectedValue(new Error("The app can't edit that sheet. Share it with bot as Editor, then try again."));
    const onClose = vi.fn();
    render(<ExportLinksDialog day="2026-12-12" ids={['a', 'b']} serviceAccount={null} onClose={onClose} />);
    fireEvent.change(field(), { target: { value: LINK } });
    submit();
    expect((await screen.findByRole('alert')).textContent).toMatch(/Share it with bot as Editor/);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('offers every matching job (counted by a dry run) and exports by filters', async () => {
    const filters = { size: 'unknown', posted: '30d' };
    api.exportCompanyLinks.mockImplementation(async (_day: string, body: { dryRun?: boolean }) => (body.dryRun
      ? { count: 162, capped: false }
      : { count: 162, added: 162, alreadyInTab: 0, tab: '2026-12-12 - unknown sized company', tabUrl: 'u', sheetTitle: 'S', sheetUrl: LINK }));
    const onClose = vi.fn();
    render(<ExportLinksDialog day="2026-12-12" ids={['a', 'b']} filters={filters} serviceAccount={null} onClose={onClose} />);
    expect(api.exportCompanyLinks).toHaveBeenCalledWith('2026-12-12', { filters, dryRun: true });
    const all = await screen.findByRole('radio', { name: /All 162 jobs matching the filters/ });
    expect((screen.getByRole('radio', { name: 'The 2 jobs selected' }) as HTMLInputElement).checked).toBe(true);
    fireEvent.click(all);
    fireEvent.change(field(), { target: { value: LINK } });
    fireEvent.click(screen.getByRole('button', { name: 'Export 162 jobs' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(api.exportCompanyLinks).toHaveBeenLastCalledWith('2026-12-12', { sheetUrl: LINK, filters });
  });

  it('no choice when every matching job is already ticked', async () => {
    api.exportCompanyLinks.mockResolvedValue({ count: 2, capped: false });
    render(<ExportLinksDialog day="2026-12-12" ids={['a', 'b']} filters={{}} serviceAccount={null} onClose={() => {}} />);
    await waitFor(() => expect(screen.queryByRole('radio')).toBeNull());
    expect(screen.getByRole('button', { name: 'Export 2 jobs' })).toBeTruthy();
  });

  it('rejects published links', () => {
    expect(sheetLinkProblem('https://docs.google.com/spreadsheets/d/e/2PACX/pubhtml')).toMatch(/published/);
    expect(sheetLinkProblem('docs.google.com/spreadsheets/u/0/d/1AbCdEfGhIjKlMnOp/edit')).toBe('');
    expect(sheetLinkProblem('https://docs.google.com/spreadsheets/d/short/edit')).toMatch(/Google Sheets link/);
  });
});
