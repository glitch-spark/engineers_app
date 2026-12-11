// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import Select from './Select';

afterEach(cleanup);

const OPTIONS = [{ value: 'a', label: 'A' }, { value: 'b', label: 'B' }];

describe('Select invalid', () => {
  it('sets aria-invalid only when invalid', () => {
    const { rerender } = render(<Select label="Role" value="a" onChange={() => {}} options={OPTIONS} />);
    expect(screen.getByLabelText('Role').hasAttribute('aria-invalid')).toBe(false);
    rerender(<Select label="Role" value="a" onChange={() => {}} options={OPTIONS} invalid />);
    expect(screen.getByLabelText('Role').getAttribute('aria-invalid')).toBe('true');
  });
});
