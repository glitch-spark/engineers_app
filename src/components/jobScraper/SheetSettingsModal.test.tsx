// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import SheetSettingsModal from './SheetSettingsModal';

const api = vi.hoisted(() => ({ saveSheetSettings: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
vi.mock('../../lib/notify', async (orig) => ({ ...(await orig<object>()), notify: { error: vi.fn(), success: vi.fn() } }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

const sheet = { sheetUrl: 'https://docs.google.com/spreadsheets/d/master', manualSheetUrl: '' };
const renderModal = (onSaved = vi.fn(), onClose = vi.fn()) =>
  render(<SheetSettingsModal sheet={sheet} serviceAccount="sa@x.iam" onClose={onClose} onSaved={onSaved} />);

describe('SheetSettingsModal', () => {
  it('has the two links with Open ↗ for filled ones, no descriptive texts and no tab-name fields', () => {
    renderModal();
    expect(screen.getByLabelText('Master sheet (backup)')).toBeTruthy();
    expect(screen.getByLabelText('Manual sheet')).toBeTruthy();
    expect(screen.getAllByRole('link', { name: /^Open / })).toHaveLength(1); // only the filled link
    expect(screen.queryByText(/Link \| Company/)).toBeNull();
    expect(screen.queryByText(/jobs people add/)).toBeNull();
    expect(screen.queryByText(/Manual\(Raw\)|Manual\(Filtered\)|Scraped tab/)).toBeNull();
  });

  it('the service account shows once, behind a collapsed Sharing help, with Copy', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, { clipboard: { writeText } });
    renderModal();
    expect(screen.getAllByText(/sa@x.iam/)).toHaveLength(1);
    expect((screen.getByText(/Sharing help/).closest('details') as HTMLDetailsElement).open).toBe(false);
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('sa@x.iam'));
  });

  it('Cancel is the quiet button, Save the primary one', () => {
    renderModal();
    expect(screen.getByRole('button', { name: 'Save' }).classList.contains('btn')).toBe(true); // the primary button
    expect(screen.getByRole('button', { name: 'Cancel' }).className).toContain('btn-outline');
  });

  it('save sends only the changed link', async () => {
    api.saveSheetSettings.mockResolvedValue({});
    const onSaved = vi.fn();
    renderModal(onSaved);
    fireEvent.change(screen.getByLabelText('Manual sheet'), { target: { value: ' https://docs.google.com/spreadsheets/d/manual ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.saveSheetSettings).toHaveBeenCalledWith({ manualSheetUrl: 'https://docs.google.com/spreadsheets/d/manual' });
  });

  it('closes without a request when nothing changed', () => {
    const onClose = vi.fn();
    renderModal(vi.fn(), onClose);
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(api.saveSheetSettings).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });

  it('blocks a non-Google-Sheets link; empty clears', async () => {
    api.saveSheetSettings.mockResolvedValue({});
    const onSaved = vi.fn();
    renderModal(onSaved);
    fireEvent.change(screen.getByLabelText('Manual sheet'), { target: { value: 'https://evil.example/x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getByRole('alert').textContent).toMatch(/Google Sheets/);
    expect(api.saveSheetSettings).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Manual sheet'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Master sheet (backup)'), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(api.saveSheetSettings).toHaveBeenCalledWith({ sheetUrl: '' });
  });

  it('a failed save shows the error inline with the account to share with', async () => {
    api.saveSheetSettings.mockRejectedValue(new Error('Sheet not found'));
    renderModal();
    fireEvent.change(screen.getByLabelText('Manual sheet'), { target: { value: 'https://docs.google.com/spreadsheets/d/m' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/Sheet not found.*sa@x\.iam/);
  });

  it('tolerates a settings response without manualSheetUrl', () => {
    render(<SheetSettingsModal sheet={{ sheetUrl: sheet.sheetUrl } as never} serviceAccount={null} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect((screen.getByLabelText('Manual sheet') as HTMLInputElement).value).toBe('');
    expect(screen.queryByText(/Sharing help/)).toBeNull();
  });
});
