// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import FilterBar from './FilterBar';

afterEach(cleanup);

describe('FilterBar sticky', () => {
  it('pins only from md up, so it does not cover a phone', () => {
    render(<FilterBar sticky canClear={false} onClear={() => {}}>x</FilterBar>);
    const cls = screen.getByRole('group', { name: 'Filters' }).className.split(/\s+/);
    expect(cls).toContain('md:sticky');
    expect(cls).not.toContain('sticky');
  });
  it('is not sticky by default', () => {
    render(<FilterBar canClear={false} onClear={() => {}}>x</FilterBar>);
    expect(screen.getByRole('group', { name: 'Filters' }).className).not.toMatch(/sticky/);
  });
});
