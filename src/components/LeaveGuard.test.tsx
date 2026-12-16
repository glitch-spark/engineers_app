// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { Link, RouterProvider, createMemoryRouter, useSearchParams } from 'react-router-dom';
import { LeaveGuardProvider, useUnsavedGuard } from './LeaveGuard';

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

function Editor() {
  const [text, setText] = useState('');
  const [, setParams] = useSearchParams();
  useUnsavedGuard(text !== '');
  return (
    <>
      <label htmlFor="t">Prompt</label>
      <input id="t" value={text} onChange={(e) => setText(e.target.value)} />
      <button type="button" onClick={() => setText('')}>Save</button>
      <button type="button" onClick={() => setParams({ tab: 'b' })}>Other tab</button>
      <Link to="/other">Other page</Link>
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

  it('stops guarding once the work is saved', () => {
    const router = renderApp();
    fireEvent.change(screen.getByLabelText('Prompt'), { target: { value: 'draft' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    fireEvent.click(screen.getByRole('link', { name: 'Other page' }));
    expect(router.state.location.pathname).toBe('/other');
  });
});
