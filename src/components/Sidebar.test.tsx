// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Sidebar from './Sidebar';

const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));

afterEach(cleanup);

describe('Sidebar', () => {
  it('staff sees Job scraper in the sidebar', () => {
    auth.role = 'staff';
    render(<MemoryRouter><Sidebar isCollapsed={false} /></MemoryRouter>);
    expect(screen.getByText('Job scraper')).toBeTruthy();
    expect(screen.queryByText('Users')).toBeNull();
  });

  it('admin sees Jobs above the old Apply items; staff does not', () => {
    auth.role = 'admin';
    const { unmount } = render(<MemoryRouter><Sidebar isCollapsed={false} /></MemoryRouter>);
    const jobs = screen.getByRole('link', { name: 'Jobs' });
    expect(jobs.getAttribute('href')).toBe('/jobs');
    expect(jobs.compareDocumentPosition(screen.getByText('Auto apply')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    unmount();
    auth.role = 'staff';
    render(<MemoryRouter><Sidebar isCollapsed={false} /></MemoryRouter>);
    expect(screen.queryByRole('link', { name: 'Jobs' })).toBeNull();
  });
});
