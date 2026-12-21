// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ProfileSaveProvider, useSaveSection } from './ProfileSave';

const saved = vi.fn<(id: string, value: string) => Promise<void>>();

function Section({ id, label, error }: { id: string; label: string; error?: string }) {
  const [stored, setStored] = useState('');
  const [value, setValue] = useState('');
  useSaveSection(id, {
    label, error, dirty: value !== stored,
    save: async () => { await saved(id, value); setStored(value); },
    discard: () => setValue(stored),
  });
  return <input aria-label={label} value={value} onChange={(e) => setValue(e.target.value)} />;
}
const show = (error?: string) => render(
  <ProfileSaveProvider>
    <Section id="details" label="Details" error={error} />
    <Section id="prompts" label="Prompts" />
    <Section id="stories" label="Stories" />
  </ProfileSaveProvider>,
);
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const save = () => screen.getByRole('button', { name: 'Save changes' }) as HTMLButtonElement;

beforeEach(() => { saved.mockResolvedValue(undefined); });
afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe('the profile save bar', () => {
  it('is hidden while nothing changed, then names what is unsaved', () => {
    show();
    expect(screen.queryByRole('button', { name: 'Save changes' })).toBeNull();
    type('Prompts', 'x');
    type('Details', 'y');
    expect(screen.getByText('Unsaved: Details, Prompts')).toBeTruthy();
    type('Details', '');
    expect(screen.getByText('Unsaved: Prompts')).toBeTruthy();
  });

  it('saves only what changed, one after another, once per section however often it is clicked', async () => {
    let release = () => {};
    saved.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
    show();
    type('Details', 'a');
    type('Prompts', 'b');
    const button = save();
    fireEvent.click(button);
    fireEvent.click(button);
    expect(saved.mock.calls).toEqual([['details', 'a']]);
    release();
    await waitFor(() => expect(screen.queryByText(/Unsaved/)).toBeNull());
    expect(saved.mock.calls).toEqual([['details', 'a'], ['prompts', 'b']]);
  });

  it('a part that fails stays unsaved and is named; the parts that worked are done', async () => {
    saved.mockImplementation(async (id) => { if (id === 'prompts') throw new Error('The prompt is too long.'); });
    show();
    for (const label of ['Details', 'Prompts', 'Stories']) type(label, 'a');
    fireEvent.click(save());
    expect((await screen.findByRole('alert')).textContent).toBe("Couldn't save prompts. The prompt is too long.");
    expect(screen.getByText('Unsaved: Prompts')).toBeTruthy();
    expect(saved).toHaveBeenCalledTimes(3);
    saved.mockResolvedValue(undefined);
    fireEvent.click(save());
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull());
    expect(screen.queryByText(/Unsaved/)).toBeNull();
  });

  it('an invalid part says why and nothing is sent', () => {
    show('A profile needs a name.');
    expect(screen.queryByText('A profile needs a name.')).toBeNull();
    type('Details', 'a');
    type('Prompts', 'b');
    expect(screen.getByText('A profile needs a name.')).toBeTruthy();
    expect(save().disabled).toBe(true);
    fireEvent.click(save());
    expect(saved).not.toHaveBeenCalled();
  });

  it('Discard asks first, then puts every part back', async () => {
    show();
    type('Details', 'a');
    type('Prompts', 'b');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(screen.getByText('Unsaved: Details, Prompts')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    await waitFor(() => expect(screen.queryByText(/Unsaved/)).toBeNull());
    expect((screen.getByLabelText('Details') as HTMLInputElement).value).toBe('');
    expect(saved).not.toHaveBeenCalled();
    await waitFor(() => expect(document.activeElement?.contains(screen.getByLabelText('Details'))).toBe(true));
    expect(document.activeElement).not.toBe(document.body);
  });
});
