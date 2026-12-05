// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import RoundDetailsView, { CompanyResearchView } from './RoundDetailsView';

afterEach(cleanup);

const person = (over = {}) => ({ id: 'p1', name: 'Ann', roleTitle: 'CTO', linkedinUrl: '', notes: '', background: '', ...over });

describe('RoundDetailsView', () => {
  it('links http(s) meeting and LinkedIn urls', () => {
    render(<RoundDetailsView round={{
      id: 'r', stage: 'tech1', interviewType: 'video', meetingUrl: 'https://zoom.us/j/1',
      interviewers: [person({ linkedinUrl: 'https://linkedin.com/in/ann' })],
    }} />);
    expect(screen.getByText('Video')).toBeTruthy();
    expect((screen.getByText('Meeting link').closest('a') as HTMLAnchorElement).href).toBe('https://zoom.us/j/1');
    expect((screen.getByText('LinkedIn').closest('a') as HTMLAnchorElement).href).toBe('https://linkedin.com/in/ann');
  });

  it('never makes a javascript: url an href', () => {
    const { container } = render(<RoundDetailsView round={{
      id: 'r', stage: 'tech1', meetingUrl: 'javascript:alert(1)',
      interviewers: [person({ linkedinUrl: 'javascript:alert(2)' })],
    }} />);
    expect(container.querySelector('a')).toBeNull();
    expect(container.textContent).toContain('javascript:alert(1)');
  });

  it('shows prep notes only after expanding, as text', () => {
    render(<RoundDetailsView round={{ id: 'r', stage: 'x', interviewers: [person({ notes: '<b>hi</b>' })] }} />);
    expect(screen.queryByText('<b>hi</b>')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Prep notes/ }));
    expect(screen.getByText('<b>hi</b>')).toBeTruthy();
  });

  it('renders nothing for a round without details', () => {
    const { container } = render(<RoundDetailsView round={{ id: 'r', stage: 'x' }} />);
    expect(container.innerHTML).toBe('');
  });
});

describe('CompanyResearchView', () => {
  it('is collapsed, then shows plain text', () => {
    render(<dl><CompanyResearchView url="javascript:x" research={'line1\n<script>x</script>'} /></dl>);
    expect(document.querySelector('a')).toBeNull();
    expect(document.querySelector('script')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Company research/ }));
    expect(document.querySelector('p')?.textContent).toBe('line1\n<script>x</script>');
  });
});
