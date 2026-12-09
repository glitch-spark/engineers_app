// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useUrlFilters } from './useUrlFilters';
import { useRememberedFilters } from './useRememberedFilters';

const DEFAULTS = { mode: '', size: 'any', page: '1' };
const KEYS = ['mode', 'size'] as const;

function Page() {
  const [values, patch, reset] = useUrlFilters(DEFAULTS);
  useRememberedFilters('test-filters', KEYS, values, DEFAULTS, patch);
  return (
    <>
      <p data-testid="v">{`${values.mode}|${values.size}`}</p>
      <button type="button" onClick={() => patch({ mode: 'remote' })}>remote</button>
      <button type="button" onClick={reset}>clear</button>
    </>
  );
}

const at = (url: string) => render(<MemoryRouter initialEntries={[url]}><Page /></MemoryRouter>);
const shown = () => screen.getByTestId('v').textContent;

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('useRememberedFilters', () => {
  it('puts the last filters back when the page opens without any', async () => {
    at('/p');
    fireEvent.click(screen.getByRole('button', { name: 'remote' }));
    expect(shown()).toBe('remote|any');
    cleanup();
    at('/p');
    expect(await screen.findByText('remote|any')).toBeTruthy();
  });

  it('a link that carries filters wins, and is remembered', () => {
    localStorage.setItem('test-filters', JSON.stringify({ mode: 'remote', size: 'any' }));
    at('/p?size=small');
    expect(shown()).toBe('|small');
    expect(JSON.parse(localStorage.getItem('test-filters')!)).toEqual({ mode: '', size: 'small' });
  });

  it('Clear is remembered as cleared', () => {
    at('/p?mode=remote');
    fireEvent.click(screen.getByRole('button', { name: 'clear' }));
    cleanup();
    at('/p');
    expect(shown()).toBe('|any');
  });
});
