// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { emptyStory } from '../../lib/profileRecords';

vi.mock('../../api/endpoints', () => ({ saveStories: vi.fn() }));

import * as api from '../../api/endpoints';
import { ProfileSaveProvider } from './ProfileSave';
import StoriesEditor from './StoriesEditor';

afterEach(cleanup);

describe('StoriesEditor competencies', () => {
  it('Enter adds a custom competency, but not while an IME is still composing the text', () => {
    render(<StoriesEditor accountId="a1" saved={[emptyStory()]} onSaved={vi.fn()} />);
    const input = screen.getByLabelText('Add a custom competency') as HTMLInputElement;
    fireEvent.change(input, { target: { value: '粘り強さ' } });

    // The Enter that confirms the IME candidate must not add the tag.
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(screen.queryByRole('button', { name: '粘り強さ' })).toBeNull();
    expect(input.value).toBe('粘り強さ');

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(screen.getByRole('button', { name: '粘り強さ' }).getAttribute('aria-pressed')).toBe('true');
    expect(input.value).toBe('');
  });
});

describe('StoriesEditor rows', () => {
  it('removing a story moves focus to the story that takes its place, not to the page', () => {
    const first = { ...emptyStory(), title: 'First' };
    const second = { ...emptyStory(), title: 'Second' };
    render(<StoriesEditor accountId="a1" saved={[first, second]} onSaved={vi.fn()} />);
    const remove = screen.getByRole('button', { name: 'Remove story 1' });
    remove.focus();
    fireEvent.click(remove);
    expect(screen.queryByRole('heading', { name: 'First' })).toBeNull();
    expect(document.activeElement).toBe(screen.getByRole('group', { name: 'Story 1' }));
  });
});

describe('StoriesEditor saving', () => {
  it('has no Save of its own: the page bar saves the stories, or says why it can\'t', async () => {
    vi.mocked(api.saveStories).mockImplementation(async (_id, stories) => ({ stories }));
    const onSaved = vi.fn();
    render(<ProfileSaveProvider><StoriesEditor accountId="a1" saved={[{ ...emptyStory(), title: 'First' }]} onSaved={onSaved} /></ProfileSaveProvider>);
    expect(screen.queryByRole('button', { name: /^Save/ })).toBeNull();
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Second' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(vi.mocked(api.saveStories).mock.calls[0][1][0].title).toBe('Second');
  });
});
