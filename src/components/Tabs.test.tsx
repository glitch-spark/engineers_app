// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import Tabs from './Tabs';

afterEach(cleanup);

describe('Tabs', () => {
  it('has no aria-controls on tabs and the row scrolls sideways instead of wrapping', () => {
    render(
      <Tabs tabs={[{ key: 'a', label: 'A' }, { key: 'b', label: 'B' }]} value="a" onChange={() => {}}>
        body
      </Tabs>,
    );
    for (const tab of screen.getAllByRole('tab')) expect(tab.hasAttribute('aria-controls')).toBe(false);
    expect(screen.getByRole('tabpanel').getAttribute('aria-labelledby')).toBe(screen.getAllByRole('tab')[0].id);
    const list = screen.getByRole('tablist');
    expect(list.className).toContain('overflow-x-auto');
    expect(list.className).not.toContain('flex-wrap');
  });
});
