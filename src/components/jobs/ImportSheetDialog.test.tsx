// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.hoisted(() => {
  process.env.VITE_API_BASE_URL = 'http://api.test';
});

const api = vi.hoisted(() => ({ previewJobSheet: vi.fn(), importJobSheet: vi.fn() }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

import ImportSheetDialog from './ImportSheetDialog';

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('ImportSheetDialog', () => {
  it('previews on Enter in the link field and does not block a link without https://', async () => {
    const link = 'docs.google.com/spreadsheets/d/abc123/edit';
    api.previewJobSheet.mockResolvedValue({ total: 2, duplicates: 0 });
    api.importJobSheet.mockResolvedValue({ added: 2, skipped: 0 });
    const onImported = vi.fn();
    render(<ImportSheetDialog day="2026-12-11" onClose={() => {}} onImported={onImported} />);
    const field = screen.getByLabelText('Google Sheet link');
    fireEvent.change(field, { target: { value: link } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(api.previewJobSheet).toHaveBeenCalledWith({ sheetUrl: link }));
    await screen.findByLabelText('Preview');
    // The form must not use native URL validation (the server adds the scheme).
    expect(document.querySelector('form')?.noValidate).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Import 2 jobs' }));
    await waitFor(() => expect(onImported).toHaveBeenCalled());
  });
});
