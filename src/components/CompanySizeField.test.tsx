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
const band = () => screen.getByLabelText('Company size') as HTMLSelectElement;
const exact = () => screen.getByLabelText('Exact size (optional)') as HTMLInputElement;
const pick = (value: string) => fireEvent.change(band(), { target: { value } });
const type = (value: string) => fireEvent.change(exact(), { target: { value } });
const save = () => fireEvent.click(screen.getByRole('button', { name: 'Save size' }));

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('CompanySizeField', () => {
  it('offers the Size filter choices, in its order', () => {
    render(<CompanySizeField {...props()} />);
    expect([...band().options].map((o) => [o.value, o.textContent])).toEqual([
      ['le1k', '≤1k'], ['1k_5k', '1k–5k'], ['gt5k', '5k+'], ['unknown', 'Unknown'], ['unverified', 'Cannot be verified'],
    ]);
  });

  it('shows Unknown and an empty exact size when there is no size, and says who it applies to', () => {
    render(<CompanySizeField {...props()} />);
    expect(band().value).toBe('unknown');
    expect(exact().value).toBe('');
    expect(exact().placeholder).toBe('e.g. 35-70');
    expect(screen.getByText(/Saved for every job at this company\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
  });

  it.each([
    ['35-70 employees', 'le1k', '35-70'],
    ['1,001–2,000 employees', '1k_5k', '1001-2000'],
    ['6600 employees', 'gt5k', '6600'],
    ['10001+ employees', 'gt5k', '10001+'],
    ['Cannot be verified', 'unverified', ''],
    ['about 300', 'unknown', 'about 300'],
  ])('shows a stored %j as the band %j with the exact size %j', (size, b, text) => {
    render(<CompanySizeField {...props({ size })} />);
    expect(band().value).toBe(b);
    expect(exact().value).toBe(text);
  });

  it.each([['1-1000 employees', 'le1k'], ['1001-5000 employees', '1k_5k'], ['5001+ employees', 'gt5k']])(
    'a band saved without a number (%j) shows the band and an empty exact size', (size, b) => {
      render(<CompanySizeField {...props({ size })} />);
      expect(band().value).toBe(b);
      expect(exact().value).toBe('');
    },
  );

  it('typing an exact size picks its band by the smallest headcount', () => {
    render(<CompanySizeField {...props()} />);
    type('35-70');
    expect(band().value).toBe('le1k');
    type('2,500');
    expect(band().value).toBe('1k_5k');
    type('6600');
    expect(band().value).toBe('gt5k');
  });

  it('a band alone saves as its range', async () => {
    api.setCompanySize.mockResolvedValue(RESULT);
    render(<CompanySizeField {...props()} />);
    pick('1k_5k');
    save();
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', '1001-5000 employees'));
  });

  it('an exact size saves as typed', async () => {
    api.setCompanySize.mockResolvedValue(RESULT);
    render(<CompanySizeField {...props()} />);
    type('35-70');
    save();
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', '35-70'));
  });

  it('picking a band the exact size does not fit clears the exact size', () => {
    render(<CompanySizeField {...props()} />);
    type('35-70');
    pick('gt5k');
    expect(exact().value).toBe('');
    type('6600');
    pick('gt5k');
    expect(exact().value).toBe('6600');
  });

  it('Cannot be verified empties the exact size and saves the mark', async () => {
    api.setCompanySize.mockResolvedValue({ ...RESULT, companySize: 'Cannot be verified', sizeBand: 'unverified' });
    render(<CompanySizeField {...props({ size: '51-200 employees' })} />);
    pick('unverified');
    expect(exact().value).toBe('');
    save();
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', 'Cannot be verified'));
  });

  it('Unknown empties the exact size and clears the size set by hand', async () => {
    api.setCompanySize.mockResolvedValue({ ...RESULT, companySize: null, sizeBand: 'unknown', sizeManual: null });
    render(<CompanySizeField {...props({ size: '51-200 employees' })} />);
    pick('unknown');
    expect(exact().value).toBe('');
    save();
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', null));
  });

  it('choosing what is already saved, in another form, is not a change', () => {
    render(<CompanySizeField {...props({ size: '1001-5000 employees' })} />);
    pick('1k_5k');
    type('1,001 - 5,000');
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
  });

  it('Save sends once, shows it is working, then shows the saved size without a flash', async () => {
    let finish: (r: unknown) => void = () => {};
    api.setCompanySize.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    const p = props({ size: '51-200 employees' });
    render(<CompanySizeField {...p} />);
    type('630');
    save();
    const busy = await screen.findByRole('button', { name: /Saving/ });
    expect((busy as HTMLButtonElement).disabled).toBe(true);
    expect(exact().disabled).toBe(true);
    expect(band().disabled).toBe(true);
    fireEvent.click(busy);
    expect(api.setCompanySize).toHaveBeenCalledTimes(1);
    finish(RESULT);
    await waitFor(() => expect(p.onChanged).toHaveBeenCalledWith(RESULT));
    expect(exact().value).toBe('630'); // the parent has not re-read the job yet: still the new size, not the old one
    expect(band().value).toBe('le1k');
    expect(screen.getByText(/Set by Ana/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Save size|Saving/ })).toBeNull();
  });

  it('Enter in the exact size saves, like the button', async () => {
    api.setCompanySize.mockResolvedValue(RESULT);
    render(<CompanySizeField {...props()} />);
    type('630');
    fireEvent.submit(exact().closest('form')!);
    await waitFor(() => expect(api.setCompanySize).toHaveBeenCalledWith('Acme', '630'));
  });

  it('does not send an exact size it cannot read; it says why, marks the box and keeps the focus there', () => {
    render(<CompanySizeField {...props({ size: '51-200 employees' })} />);
    type('about 300');
    save();
    expect(api.setCompanySize).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('Enter a number or a range, like 51-200 or 10001+');
    expect(exact().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(exact());
  });

  it('Cancel puts the saved value back', () => {
    render(<CompanySizeField {...props({ size: '51-200 employees' })} />);
    type('10001+');
    expect(band().value).toBe('gt5k');
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(band().value).toBe('le1k');
    expect(exact().value).toBe('51-200');
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
  });

  it('says who set the size; Undo clears it for the company', async () => {
    api.setCompanySize.mockResolvedValue({ ...RESULT, companySize: null, sizeManual: null });
    const p = props({ size: '51-200 employees', manual: { by: 'Ana', at: '2026-12-16T10:00:00' } });
    render(<CompanySizeField {...p} />);
    expect(screen.getByText(/Set by Ana/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(p.onChanged).toHaveBeenCalled());
    expect(api.setCompanySize).toHaveBeenCalledWith('Acme', null);
    await waitFor(() => expect(document.activeElement).toBe(band()));
  });

  it('keeps what was chosen and shows the error when the save fails', async () => {
    api.setCompanySize.mockRejectedValue(new Error('boom'));
    const p = props();
    render(<CompanySizeField {...p} />);
    type('630');
    save();
    await waitFor(() => expect(notify.error).toHaveBeenCalled());
    expect(p.onChanged).not.toHaveBeenCalled();
    expect(exact().value).toBe('630');
    expect(screen.getByRole('button', { name: 'Save size' })).toBeTruthy();
  });

  it('cannot be changed while blocked, says why, and cannot save what was chosen before it was blocked', () => {
    const { rerender } = render(<CompanySizeField {...props()} />);
    type('630');
    rerender(<CompanySizeField {...props({ blocked: 'Save the company change first' })} />);
    expect(band().disabled).toBe(true);
    expect(exact().disabled).toBe(true);
    expect(screen.getByText('Save the company change first')).toBeTruthy();
    expect(screen.queryByText(/Saved for every job at this company\./)).toBeNull();
    expect(screen.queryByRole('button', { name: 'Save size' })).toBeNull();
    expect(api.setCompanySize).not.toHaveBeenCalled();
  });

  it('tells the panel about an unsaved change', () => {
    const onDirty = vi.fn();
    render(<CompanySizeField {...props({ onDirty })} />);
    pick('gt5k');
    expect(onDirty).toHaveBeenLastCalledWith(true);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onDirty).toHaveBeenLastCalledWith(false);
  });
});
