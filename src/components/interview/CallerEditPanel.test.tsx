// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { SWRConfig } from 'swr';
import CallerEditPanel from './CallerEditPanel';
import { CALLER_COLORS } from '../../lib/callerColors';
import { notify } from '../../lib/notify';

const m = vi.hoisted(() => ({ createCaller: vi.fn(), updateCaller: vi.fn(), listCallerTeams: vi.fn() }));
vi.mock('../../api/endpoints', async () => ({
  ...(await vi.importActual<typeof import('../../api/endpoints')>('../../api/endpoints')),
  ...m,
}));
vi.mock('../../lib/notify', () => ({ notify: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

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
  it('adds a caller with a login when the box is ticked', async () => {
    m.createCaller.mockResolvedValue({ login: { state: 'temporary', lastLoginAt: null } });
    const { onSaved } = renderPanel();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
    expect((screen.getByLabelText('Password') as HTMLInputElement).value).toBe('123456');
    expect(screen.getByText('They sign in with their name and this password, and can change it in Settings.')).toBeTruthy();
    typeName('Gemrun');
    fireEvent.click(addButton());
    await waitFor(() => expect(m.createCaller).toHaveBeenCalledWith({ name: 'Gemrun', color: CALLER_COLORS[0], login: true, password: '123456' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(notify.success).toHaveBeenCalledWith('Caller added with a desktop app login');
  });

  it('starts with the login box unticked and sends no login by default', async () => {
    m.createCaller.mockResolvedValue({});
    renderPanel();
    expect((screen.getByRole('checkbox', { name: 'Create a desktop app login' }) as HTMLInputElement).checked).toBe(false);
    expect(screen.queryByLabelText('Password')).toBeNull();
    typeName('Gemrun');
    fireEvent.click(addButton());
    await waitFor(() => expect(m.createCaller).toHaveBeenCalled());
    const body = m.createCaller.mock.calls[0][0];
    expect(body).toEqual({ name: 'Gemrun', color: CALLER_COLORS[0] });
    expect('login' in body).toBe(false);
    expect('password' in body).toBe(false);
    expect(notify.success).toHaveBeenCalledWith('Caller added');
  });

  it('says so when an older server ignores the login', async () => {
    m.createCaller.mockResolvedValue({ _id: 'c9', name: 'Gemrun' });
    renderPanel();
    typeName('Gemrun');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
    fireEvent.click(addButton());
    await waitFor(() => expect(notify.info).toHaveBeenCalledWith('Caller added. This server cannot create app logins yet.'));
    expect(notify.success).not.toHaveBeenCalled();
  });

  it('sends a typed password', async () => {
    m.createCaller.mockResolvedValue({ login: {} });
    renderPanel();
    typeName('Gemrun');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret99' } });
    fireEvent.click(addButton());
    await waitFor(() => expect(m.createCaller).toHaveBeenCalledWith({ name: 'Gemrun', color: CALLER_COLORS[0], login: true, password: 'secret99' }));
  });

  it('trims the password before the length rule and before sending', async () => {
    m.createCaller.mockResolvedValue({ login: {} });
    renderPanel();
    typeName('Gemrun');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'abc12 ' } });
    expect(addButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: '      ' } });
    expect(addButton().disabled).toBe(true);
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: ' abc123 ' } });
    fireEvent.click(addButton());
    await waitFor(() => expect(m.createCaller).toHaveBeenCalledWith({ name: 'Gemrun', color: CALLER_COLORS[0], login: true, password: 'abc123' }));
  });

  it('links the password hints to the input', () => {
    renderPanel();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
    const input = screen.getByLabelText('Password');
    const described = () => (input.getAttribute('aria-describedby') ?? '').split(' ').map((id) => document.getElementById(id)?.textContent).join(' ');
    expect(described()).toContain('can change it in Settings');
    fireEvent.change(input, { target: { value: '123' } });
    expect(described()).toContain('6 characters or more.');
  });

  it('blocks Add caller for a password under 6 characters', () => {
    renderPanel();
    typeName('Gemrun');
    expect(addButton().disabled).toBe(false);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Create a desktop app login' }));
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
