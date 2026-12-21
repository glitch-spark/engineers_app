// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import CompanySizeField from './CompanySizeField';

const api = vi.hoisted(() => ({ setCompanySize: vi.fn() }));
vi.mock('../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const notify = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock('../lib/notify', async (orig) => ({ ...(await orig<object>()), notify }));

const RESULT = {
  companyKey: 'acme', companySize: '630 employees', sizeBand: 'le1k', suspectCompany: false, jobsUpdated: 3,
  sizeManual: { by: 'Ana', at: '2026-12-16T10:00:00' },
};
const props = (over = {}) => ({ company: 'Acme', size: null as string | null, manual: null, onChanged: vi.fn(), ...over });
const box = () => screen.getByLabelText('Company size') as HTMLInputElement;
const type = (value: string) => fireEvent.change(box(), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save size' }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('CompanySizeField', () => {
  it('is empty with Unknown as its placeholder when there is no size, and says who it applies to', () => {
    render(<CompanySizeField {...props()} />);
    expect(box().value).toBe('');
    expect(box().placeholder).toBe('Unknown');
    expect(screen.getByText(/Saved for every job at this company\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
  });

  it('shows the stored size in its clean form, and one it cannot read as it is', () => {
    const { rerender } = render(<CompanySizeField {...props({ size: '10,001+ employees' })} />);
    expect(box().value).toBe('10001+ employees');
    rerender(<CompanySizeField {...props({ size: 'about 300' })} />);
    expect(box().value).toBe('about 300');
  });

  it('suggests the eight bands and Cannot be verified, and says it can be picked', () => {
    render(<CompanySizeField {...props()} />);
    const list = document.getElementById(box().getAttribute('list')!)!;
    expect([...list.querySelectorAll('option')].map((o) => o.value)).toEqual([
      '2-10 employees', '11-50 employees', '51-200 employees', '201-500 employees', '501-1000 employees',
      '1001-5000 employees', '5001-10000 employees', '10001+ employees', 'Cannot be verified',
    ]);
    expect(screen.getByText(/or Cannot be verified\./)).toBeTruthy();
  });

  it('saves a typed "cannot verified" as it was typed, with no error', async () => {
    api.setCompanySize.mockResolvedValue({ ...RESULT, companySize: 'Cannot be verified', sizeBand: 'unverified' });
    render(<CompanySizeField {...props()} />);
    type('cannot verified');
    save();
    expect(screen.queryByRole('alert')).toBeNull();
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', 'cannot verified'));
    await waitFor(() => expect(box().value).toBe('Cannot be verified'));
  });

  it('shows a stored Cannot be verified as it is', () => {
    render(<CompanySizeField {...props({ size: 'Cannot be verified' })} />);
    expect(box().value).toBe('Cannot be verified');
  });

  it('changes nothing until Save, however much is typed', () => {
    const p = props();
    render(<CompanySizeField {...p} />);
    type('6'); type('63'); type('630');
    expect(api.setCompanySize).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Save size' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Cancel' })).toBeTruthy();
    expect(p.onChanged).not.toHaveBeenCalled();
  });

  it('typing the size it already has in another form is not a change', () => {
    render(<CompanySizeField {...props({ size: '51-200 employees' })} />);
    type('51–200');
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
  });

  it('Save sends what was typed once, shows it is working, then shows the saved size without a flash', async () => {
    let finish: (r: unknown) => void = () => {};
    api.setCompanySize.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const p = props({ size: '51-200 employees' });
    render(<CompanySizeField {...p} />);
    type('630');
    save();
    const busy = await screen.findByRole('button', { name: /Saving/ });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(box().disabled).toBe(true);
    fireEvent.click(busy);
    expect(api.setCompanySize).toHaveBeenCalledTimes(1);
    expect(api.setCompanySize).toHaveBeenCalledWith('Acme', '630');
    finish(RESULT);
    await waitFor(() => expect(p.onChanged).toHaveBeenCalledWith(RESULT));
    expect(box().value).toBe('630 employees'); // the parent has not re-read the job yet: still the new size, not the old one
    expect(screen.getByText(/Set by Ana/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Save size|Saving/ })).toBeNull();
  });

  it('Enter in the box saves, like the button', async () => {
    api.setCompanySize.mockResolvedValue(RESULT);
    render(<CompanySizeField {...props()} />);
    type('630');
    fireEvent.submit(box().closest('form')!);
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', '630'));
  });

  it('does not send a text it cannot read; it says why, marks the box and keeps the focus there', () => {
    render(<CompanySizeField {...props()} />);
    type('about 300');
    save();
    expect(api.setCompanySize).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a number or a range, like 51-200 or 10001+');
    expect(box().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(box());
  });

  it('Cancel puts the saved value back and returns the focus to the box', () => {
    render(<CompanySizeField {...props({ size: '51-200 employees' })} />);
    type('10001+');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(box().value).toBe('51-200 employees');
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it('says who set the size; Undo clears it for the company and returns the focus to the box', async () => {
    api.setCompanySize.mockResolvedValue({ ...RESULT, companySize: null, sizeManual: null });
    const p = props({ size: '51-200 employees', manual: { by: 'Ana', at: '2026-12-16T10:00:00' } });
    render(<CompanySizeField {...p} />);
    expect(screen.getByText(/Set by Ana/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(p.onChanged).toHaveBeenCalled());
    expect(api.setCompanySize).toHaveBeenCalledWith('Acme', null);
    await waitFor(() => expect(document.activeElement).toBe(box())); // once the request has settled and the box is enabled again
  });

  it('keeps what was typed and shows the error when the save fails', async () => {
    api.setCompanySize.mockRejectedValue(new Error('boom'));
    const p = props();
    render(<CompanySizeField {...p} />);
    type('630');
    save();
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
    expect(p.onChanged).not.toHaveBeenCalled();
    expect(box().value).toBe('630');
    expect(screen.getByRole('button', { name: 'Save size' })).toBeTruthy();
  });

  it('cannot be changed while blocked, says why, and cannot save a text typed before it was blocked', () => {
    const { rerender } = render(<CompanySizeField {...props()} />);
    type('630');
    rerender(<CompanySizeField {...props({ blocked: 'Save the company change first' })} />);
    expect(box().disabled).toBe(true);
    expect(screen.getByText('Save the company change first')).toBeTruthy();
    expect(screen.queryByText(/Saved for every job at this company\./)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
    expect(api.setCompanySize).not.toHaveBeenCalled();
  });

  it('tells the panel about an unsaved text', () => {
    const onDirty = vi.fn();
    render(<CompanySizeField {...props({ onDirty })} />);
    type('630');
    expect(onDirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });
});
