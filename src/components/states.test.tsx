// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { ApiError } from '../api/client';
import { EmptyState, ErrorState, LoadingState, TableStateRow } from './states';

afterEach(cleanup);

const inTable = (row: ReactNode) => render(<table><tbody>{row}</tbody></table>);

describe('TableStateRow', () => {
  it('error wins over empty', () => {
    inTable(
      <TableStateRow
        colSpan={4}
        error={new ApiError(500, null)}
        onRetry={() => {}}
        empty={<EmptyState compact title="No users found" />}
        errorTitle="Couldn't load users"
      />,
    );
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toContain("Couldn't load users");
    expect(alert.textContent).toContain('The server had a problem. Try again in a moment.');
    expect(within(alert).getByRole('button', { name: 'Retry' })).toBeTruthy();
    expect(screen.queryByText('No users found')).toBeNull();
    expect(screen.getByRole('cell').getAttribute('colspan')).toBe('4');
  });

  it('Retry calls onRetry', () => {
    const onRetry = vi.fn();
    inTable(<TableStateRow colSpan={2} error={new Error('Pick a profile first')} onRetry={onRetry} />);
    expect(screen.getByRole('alert').textContent).toContain('Pick a profile first');
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('shows skeleton rows while loading, even when there is an error or an empty row', () => {
    const { container } = inTable(
      <TableStateRow colSpan={3} loading skeletonRows={2} error={new Error('x')} empty={<p>Nothing yet</p>} />,
    );
    expect(container.querySelectorAll('tbody tr')).toHaveLength(2);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Nothing yet')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });

  it('shows the empty row only without an error, and nothing when no state applies', () => {
    inTable(<TableStateRow colSpan={3} empty={<EmptyState compact title="No users found" />} />);
    expect(screen.getByText('No users found')).toBeTruthy();
    cleanup();
    const { container } = inTable(<TableStateRow colSpan={3} empty={false} />);
    expect(container.querySelectorAll('tr')).toHaveLength(0);
  });
});

describe('LoadingState', () => {
  it('is a status with its label', () => {
    render(<LoadingState label="Loading interviews…" />);
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Loading interviews…');
    expect(status.querySelector('.spinner')?.getAttribute('aria-hidden')).toBe('true');
  });

  it('says "Loading…" by default', () => {
    render(<LoadingState size="sm" />);
    expect(screen.getByRole('status').textContent).toBe('Loading…');
  });
});

describe('EmptyState', () => {
  it('renders title, description and action', () => {
    const onClear = vi.fn();
    render(
      <EmptyState
        icon={<svg data-testid="icon" />}
        title="No interviews match these filters"
        description="Try a wider date range."
        action={<button type="button" onClick={onClear}>Clear filters</button>}
      />,
    );
    expect(screen.getByText('No interviews match these filters')).toBeTruthy();
    expect(screen.getByText('Try a wider date range.')).toBeTruthy();
    expect(screen.getByTestId('icon')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe('ErrorState', () => {
  it('shows a human message, never the raw status, and a busy Retry while retrying', () => {
    render(<ErrorState title="Couldn't load interviews" error={new ApiError(502, null, 'Bad Gateway')} onRetry={() => {}} retrying />);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).not.toContain('Bad Gateway');
    const retry = within(alert).getByRole('button', { name: 'Retrying…' });
    expect(retry.getAttribute('aria-busy')).toBe('true');
    expect(retry).toHaveProperty('disabled', true);
  });

  it('falls back to a sentence when there is no error to describe, and has no Retry without onRetry', () => {
    render(<ErrorState title="Couldn't load interviews" />);
    expect(screen.getByRole('alert').textContent).toContain('Check your connection and try again.');
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('TableStateRow retrying', () => {
  it('passes retrying to the error row: Retry is busy and disabled', () => {
    inTable(<TableStateRow colSpan={2} error={new Error('x')} onRetry={() => {}} retrying />);
    const retry = screen.getByRole('button', { name: 'Retrying…' });
    expect(retry.getAttribute('aria-busy')).toBe('true');
    expect(retry).toHaveProperty('disabled', true);
  });

  it('keeps Retry usable when not retrying', () => {
    inTable(<TableStateRow colSpan={2} error={new Error('x')} onRetry={() => {}} />);
    expect(screen.getByRole('button', { name: 'Retry' })).toHaveProperty('disabled', false);
  });
});
