// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { Link, RouterProvider, createMemoryRouter, useSearchParams } from 'react-router-dom';
import { LeaveGuardProvider, SAVED, useUnsavedGuard } from './LeaveGuard';

afterEach(cleanup);

// A data router builds a fetch `Request` per navigation with an AbortSignal; jsdom's AbortSignal is not the class
// Node's `Request` accepts. These tests never abort, so drop the signal.
const NodeRequest = globalThis.Request;
globalThis.Request = class extends NodeRequest {
  constructor(input: RequestInfo | URL, init: RequestInit = {}) {
    const { signal: _signal, ...rest } = init;
    super(input, rest);
  }
} as typeof Request;

function Editor({ query = false }: { query?: boolean }) {
  const [text, setText] = useState('');
  const [, setParams] = useSearchParams();
  useUnsavedGuard(text !== '', { query });
  return (
    <>
      <label htmlFor="t">Prompt</label>
      <input id="t" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" onClick={() => setText('')}>Save</button>
      <button type="button" onClick={() => setParams({ tab: 'b' })}>Other tab</button>
      <Link to="/other">Other page</Link>
      <Link to="/edit?tab=a">Same place</Link>
      <Link to="/edit?tab=b" state={SAVED}>After a save</Link>
    </>
  );
}

const renderApp = () => {
  const router = createMemoryRouter(
    [{ path: '*', element: <LeaveGuardProvider><Editor /></LeaveGuardProvider> }],
    { initialEntries: ['/edit'] },
  );
  render(<RouterProvider router={router} />);
  return router;
};

describe('LeaveGuardProvider + useUnsavedGuard', () => {
  it('lets a clean page navigate freely', () => {
    const router = renderApp();
    fireEvent.click(screen.getByRole('link', { name: 'Other page' }));
    expect(router.state.location.pathname).toBe('/other');
  });

  it('asks before a link to another page drops unsaved work; Cancel stays, Discard leaves', async () => {
    const router = renderApp();
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'draft' } });
    fireEvent.click(screen.getByRole('link', { name: 'Other page' }));
    expect(await screen.findByText('Leave without saving?')).toBeTruthy();
    expect(router.state.location.pathname).toBe('/edit');

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    await act(async () => {});
    expect(router.state.location.pathname).toBe('/edit');
    expect((screen.getByLabelText('Prompt') as HTMLInputElement).value).toBe('draft');

    fireEvent.click(screen.getByRole('link', { name: 'Other page' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Discard changes' }));
    await act(async () => {});
    expect(router.state.location.pathname).toBe('/other');
  });

  it('does not block query-string changes on the same page', () => {
    const router = renderApp();
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Other tab' }));
    expect(router.state.location.search).toBe('?tab=b');
    expect(screen.queryByText('Leave without saving?')).toBeNull();
  });

  it('a move to another page with the state SAVED passes (the record was deleted)', async () => {
    const router = renderApp();
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'draft' } });
    await act(async () => { void router.navigate('/other', { state: SAVED }); });
    expect(router.state.location.pathname).toBe('/other');
  });

  it('stops guarding once the work is saved', () => {
    const router = renderApp();
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('link', { name: 'Other page' }));
    expect(router.state.location.pathname).toBe('/other');
  });
});

describe('useUnsavedGuard with query: true', () => {
  const setup = async () => {
    const router = createMemoryRouter(
      [{ path: '*', element: <LeaveGuardProvider><Editor query /></LeaveGuardProvider> }],
      { initialEntries: ['/edit', '/edit?tab=a', '/edit?tab=c'], initialIndex: 1 },
    );
    render(<RouterProvider router={router} />);
    return router;
  };
  const type = () => fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'draft' } });
  const dialogs = () => screen.queryAllByRole('dialog', { name: 'Leave without saving?' });
  const press = (name: string) => act(async () => { fireEvent.click(screen.getByRole('button', { name })); });
  const go = (router: { navigate: (n: number) => Promise<void> }, n: number) => act(async () => { void router.navigate(n); });

  it.each([[-1, ''], [1, '?tab=c']])('asks before history moves by %i; Cancel keeps text and URL, Discard goes', async (n, search) => {
    const router = await setup();
    type();
    await go(router, n);
    expect(dialogs()).toHaveLength(1);
    await press('Cancel');
    expect(router.state.location.search).toBe('?tab=a');
    expect((screen.getByLabelText('Prompt') as HTMLInputElement).value).toBe('draft');
    await waitFor(() => expect(dialogs()).toHaveLength(0));
    await go(router, n);
    await press('Discard changes');
    expect(router.state.location.search).toBe(search);
  });

  it('several Back presses show one dialog, and one answer ends it', async () => {
    const router = await setup();
    type();
    await go(router, -1);
    await go(router, -1);
    expect(dialogs()).toHaveLength(1);
    await press('Cancel');
    await waitFor(() => expect(dialogs()).toHaveLength(0));
    expect(router.state.location.search).toBe('?tab=a');
  });

  it('asks nothing when nothing is typed, or the URL stays the same', async () => {
    const router = await setup();
    await go(router, -1);
    expect(router.state.location.search).toBe('');
    await go(router, 1);
    type();
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'Same place' })); });
    expect(dialogs()).toHaveLength(0);
  });

  it('a move after a save passes, but Back to it later asks', async () => {
    const router = await setup();
    type();
    await act(async () => { fireEvent.click(screen.getByRole('link', { name: 'After a save' })); });
    expect(dialogs()).toHaveLength(0);
    expect(router.state.location.search).toBe('?tab=b');
    await press('Save');
    await press('Other tab');
    await act(async () => { void router.navigate('/edit?tab=d'); });
    type();
    await go(router, -2);
    expect(dialogs()).toHaveLength(1);
  });

  it('a save that moves on while the question is open closes it', async () => {
    const router = await setup();
    type();
    await go(router, -1);
    expect(dialogs()).toHaveLength(1);
    await act(async () => { void router.navigate('/edit?tab=b', { state: SAVED }); });
    await waitFor(() => expect(dialogs()).toHaveLength(0));
    expect(router.state.location.search).toBe('?tab=b');
  });

  it('a save that ends behind the question closes it: the move is dropped, and works when made again', async () => {
    const router = await setup();
    type();
    await go(router, -1);
    expect(dialogs()).toHaveLength(1);
    await act(async () => { fireEvent.click(screen.getByText('Save')); }); // the post that was running lands
    await waitFor(() => expect(dialogs()).toHaveLength(0));
    expect(router.state.location.search).toBe('?tab=a');
    await go(router, -1);
    expect(dialogs()).toHaveLength(0);
    expect(router.state.location.search).toBe('');
  });
});
