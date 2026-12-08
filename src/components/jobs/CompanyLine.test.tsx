// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import CompanyLine from './CompanyLine';

afterEach(cleanup);

describe('CompanyLine', () => {
  it('shows company and location, and a muted tag when the employer is hidden', () => {
    const { container } = render(<CompanyLine company="Workday" location="Remote" employerHidden />);
    expect(container.textContent).toBe('WorkdayEmployer hidden · Remote');
    const tag = screen.getByText('Employer hidden');
    expect(tag.getAttribute('title')).toMatch(/reposted/i);
  });

  it('has no tag for a real employer, and skips empty parts', () => {
    const { container } = render(<CompanyLine company="Acme" location="" />);
    expect(screen.queryByText('Employer hidden')).toBeNull();
    expect(container.textContent).toBe('Acme');
  });
});
