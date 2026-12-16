// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { RoleGuard } from './RoleGuard';

const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('./useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));

afterEach(cleanup);

const at = (path: string) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/dashboard" element={<p>dash</p>} />
      <Route path="*" element={<RoleGuard><p>page</p></RoleGuard>} />
    </Routes>
  </MemoryRouter>,
);

describe('RoleGuard', () => {
  it('staff can open /jobs', () => {
    auth.role = 'staff';
    at('/jobs');
    expect(screen.getByText('page')).toBeTruthy();
  });
  it('staff opening /users is told it is off limits, with a way home', () => {
    auth.role = 'staff';
    at('/users');
    expect(screen.queryByText('page')).toBeNull();
    expect(screen.getByText("You don't have access to this page")).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to Home' }).getAttribute('href')).toBe('/dashboard');
  });
});
