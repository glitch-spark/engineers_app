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
  it('staff can open /job-scraper', () => {
    auth.role = 'staff';
    at('/job-scraper');
    expect(screen.getByText('page')).toBeTruthy();
  });
  it('staff is still sent away from /users', () => {
    auth.role = 'staff';
    at('/users');
    expect(screen.getByText('dash')).toBeTruthy();
  });
  it('staff can open /offers', () => {
    auth.role = 'staff';
    at('/offers');
    expect(screen.getByText('page')).toBeTruthy();
  });
});
