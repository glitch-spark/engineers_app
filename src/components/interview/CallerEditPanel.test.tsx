// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import CallerEditPanel from './CallerEditPanel';
import { CALLER_COLORS } from '../../lib/callerColors';

const m = vi.hoisted(() => ({ createCaller: vi.fn(), updateCaller: vi.fn(), listCallerTeams: vi.fn() }));
vi.mock('../../api/endpoints', async () => ({
  ...(await vi.importActual<typeof import('../../api/endpoints')>('../../api/endpoints')),
  ...m,
}));
vi.mock('../../lib/notify', () => ({ notify: { success: vi.fn(), error: vi.fn() } }));

const omar = { _id: 'c1', kind: 'external', name: 'Omar', color: 'sky', archived: false, slackUserId: '', teamId: '', teamName: '' };

const renderPanel = (caller: unknown = null) => {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <CallerEditPanel caller={caller as never} onClose={onClose} onSaved={onSaved} />
    </SWRConfig>,
  );
  return { onSaved, onClose };
};
const typeName = (v: string) => fireEvent.change(screen.getByLabelText('Name'), { target: { value: v } });
const addButton = () => screen.getByRole('button', { name: /Add caller/ }) as HTMLButtonElement;

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('CallerEditPanel, adding a caller', () => {
  it('adds a caller with a login by default', async () => {
    m.createCaller.mockResolvedValue({});
    const { onSaved } = renderPanel();
    expect((screen.getByRole('checkbox', { name: 'Create a desktop app login' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('123456');
    expect(screen.getByText('They sign in with their name and this password, and can change it in Settings.')).toBeTruthy();
    typeName('Gemrun');
    fireEvent.click(addButton());
    await waitFor(() => expect(m.createCaller).toHaveBeenCalledWith({ name: 'Gemrun', color: CALLER_COLORS[0], login: true, password: '123456' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it('adds a caller without a login when the box is unticked', async () => {
    m.createCaller.mockResolvedValue({});
    renderPanel();
    typeName('Gemrun');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
    expect(screen.queryByLabelText('Password')).toBeNull();
    fireEvent.click(addButton());
    await waitFor(() => expect(m.createCaller).toHaveBeenCalled());
    const body = m.createCaller.mock.calls[0][0];
    expect(body).toEqual({ name: 'Gemrun', color: CALLER_COLORS[0] });
    expect('login' in body).toBe(false);
    expect('password' in body).toBe(false);
  });

  it('sends a typed password', async () => {
    m.createCaller.mockResolvedValue({});
    renderPanel();
    typeName('Gemrun');
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret99' } });
    fireEvent.click(addButton());
    await waitFor(() => expect(m.createCaller).toHaveBeenCalledWith({ name: 'Gemrun', color: CALLER_COLORS[0], login: true, password: 'secret99' }));
  });

  it('blocks Add caller for a password under 6 characters', () => {
    renderPanel();
    typeName('Gemrun');
    expect(addButton().disabled).toBe(false);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '12345' } });
    expect(addButton().disabled).toBe(true);
    fireEvent.submit(document.getElementById('caller-edit-form')!);
    expect(m.createCaller).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
    expect(addButton().disabled).toBe(false);
  });
});

describe('CallerEditPanel, editing', () => {
  it('shows no login box when editing', () => {
    m.listCallerTeams.mockResolvedValue([]);
    renderPanel(omar);
    expect(screen.queryByRole('checkbox', { name: 'Create a desktop app login' })).toBeNull();
    expect(screen.queryByLabelText('Password')).toBeNull();
  });
});
