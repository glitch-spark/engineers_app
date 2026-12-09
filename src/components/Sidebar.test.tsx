// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Sidebar from './Sidebar';

const auth = vi.hoisted(() => ({ role: 'staff' }));
vi.mock('../auth/useAuth', () => ({ useAuth: () => ({ user: { role: auth.role } }) }));

afterEach(cleanup);

describe('Sidebar', () => {
  it('everyone sees Job pipeline in place of Auto apply and Job scraper, and Tailor resume', () => {
    for (const role of ['staff', 'admin']) {
      auth.role = role;
      render(<MemoryRouter><Sidebar isCollapsed={false} /></MemoryRouter>);
      expect(screen.getByRole('link', { name: 'Job pipeline' }).getAttribute('href')).toBe('/jobs');
      expect(screen.getByRole('link', { name: 'Tailor resume' }).getAttribute('href')).toBe('/resume');
      ['Auto apply', 'Job scraper'].forEach((old) => expect(screen.queryByText(old)).toBeNull());
      expect(!!screen.queryByText('Users')).toBe(role === 'admin');
      cleanup();
    }
  });

  it('Job pipeline is highlighted on its pages, Tailor resume on Generate and Generated resumes', () => {
    auth.role = 'staff';
    render(<MemoryRouter initialEntries={['/jobs/days/2026-12-07']}><Sidebar isCollapsed={false} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Job pipeline' }).getAttribute('aria-current')).toBe('page');
    cleanup();
    for (const path of ['/resume', '/resume/generated']) {
      render(<MemoryRouter initialEntries={[path]}><Sidebar isCollapsed={false} /></MemoryRouter>);
      expect(screen.getByRole('link', { name: 'Tailor resume' }).getAttribute('aria-current')).toBe('page');
      expect(screen.getByRole('link', { name: 'Job pipeline' }).getAttribute('aria-current')).toBeNull();
      expect(screen.getByRole('link', { name: 'Prompt tests' }).getAttribute('aria-current')).toBeNull();
      cleanup();
    }
  });

  it('Profiles is highlighted on Shared prompts', () => {
    auth.role = 'staff';
    render(<MemoryRouter initialEntries={['/accounts/shared-prompts']}><Sidebar isCollapsed={false} /></MemoryRouter>);
    expect(screen.getByRole('link', { name: 'Profiles' }).getAttribute('aria-current')).toBe('page');
    expect(screen.getByRole('link', { name: 'Job pipeline' }).getAttribute('aria-current')).toBeNull();
  });
});
