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
});
