// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import ApplicationQuestions, { CoverLetterSection } from './ApplicationQuestions';
import type { ResumeJob } from '../../api/endpoints';

const api = vi.hoisted(() => ({ askResumeJobScreening: vi.fn(), regenerateCoverLetter: vi.fn(), listResumeModels: vi.fn() }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));

const model = (id: string, label: string, isDefault = false) => ({ id, label, provider: 'anthropic', tier: 'standard', bestFor: '', estCostUsd: null, isDefault, recommended: isDefault, tag: '' });
const job = (extra: Partial<ResumeJob> = {}) => ({ _id: 'j1', status: 'completed', screeningPairs: [], coverLetterText: '', ...extra }) as unknown as ResumeJob;
const renderBox = (j = job(), onChanged = vi.fn()) => {
  render(<SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}><ApplicationQuestions job={j} onChanged={onChanged} /></SWRConfig>);
  return onChanged;
};
const box = () => screen.getByLabelText('Paste the questions') as HTMLTextAreaElement;
const paste = (text: string) => fireEvent.change(box(), { target: { value: text } });
const found = () => within(screen.getByRole('list', { name: 'Questions found' })).getAllByRole('listitem').map((li) => li.textContent);
const writeText = vi.fn();

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  api.listResumeModels.mockImplementation(async (task: string) => ({
    task, defaultId: 'sonnet', providers: [{ id: 'anthropic', label: 'Anthropic' }, { id: 'openai', label: 'OpenAI' }],
    models: [model('sonnet', 'Claude Sonnet 5.5', true), model('haiku', 'Claude Haiku 5.5'), model('opus', 'Claude Opus 5.5')],
  }));
  api.askResumeJobScreening.mockResolvedValue({ pairs: [] });
  writeText.mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
});
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('Application questions box', () => {
  it('generates nothing on open and offers "Write cover letter"', async () => {
    renderBox();
    expect(await screen.findByRole('button', { name: 'Write cover letter' })).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Answer questions' }) as HTMLButtonElement).disabled).toBe(true);
    // no empty-state clutter: no "Answers (0)", no "No cover letter yet"
    expect(screen.queryByText(/Answers \(/)).toBeNull();
    expect(screen.queryByText(/No cover letter yet|No questions asked yet/)).toBeNull();
    expect(api.askResumeJobScreening).not.toHaveBeenCalled();
    expect(api.regenerateCoverLetter).not.toHaveBeenCalled();
  });

  it('cover letter and answers default to Sonnet 5.5 as small text; "change" reveals provider + model inline and stays open this session', async () => {
    renderBox();
    await waitFor(() => expect(screen.getAllByText(/Sonnet 5\.5 ·/)).toHaveLength(2));
    expect(screen.queryByRole('combobox')).toBeNull(); // no provider toggle or model select until asked
    fireEvent.click(screen.getByRole('button', { name: 'Change cover letter model' }));
    const pick = await screen.findByRole('combobox', { name: /Write with/ }) as HTMLSelectElement;
    expect(pick.value).toBe('sonnet');
    expect(screen.getByRole('button', { name: 'Change answer model' })).toBeTruthy(); // the other one stays compact
    cleanup();
    renderBox();
    expect(await screen.findByRole('combobox', { name: /Write with/ })).toBeTruthy();
  });

  it('after writing: the letter in a box with Copy and Regenerate; answers listed once there are some', async () => {
    renderBox(job({ coverLetterText: 'Dear Acme', screeningPairs: [{ question: 'Why?', answer: 'Because.' }] }));
    expect(screen.getByText('Dear Acme')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Dear Acme'));
    expect(screen.getByRole('button', { name: 'Regenerate' })).toBeTruthy();
    expect(screen.getByText('Answers (1)')).toBeTruthy();
  });

  it('the Generated page shows who wrote the letter (showProvider)', async () => {
    render(<SWRConfig value={{ provider: () => new Map() }}><CoverLetterSection job={job({ coverLetterText: 'Dear Acme', coverLetterLlmProvider: 'anthropic', coverLetterLlmModel: 'claude-sonnet-5-5' } as never)} onChanged={vi.fn()} showProvider /></SWRConfig>);
    expect(screen.getByText('Written by')).toBeTruthy();
    expect(screen.getByText('Anthropic')).toBeTruthy();
  });

  it('a pick remembered before the Sonnet default (old key) is not used: cover letter and answer picks start on v2', async () => {
    localStorage.setItem('resume-model:u1:cover_letter', 'opus');
    localStorage.setItem('resume-model:u1:screening', 'opus');
    renderBox();
    await waitFor(() => expect(screen.getAllByText(/Sonnet 5\.5 ·/)).toHaveLength(2));
  });

  it('a messy paste lists the questions it found, with a count', async () => {
    renderBox();
    paste('Why do you want to work at Acme? *\n\nDescribe a project you led end to end,\nincluding the team size. *\n\n• Notice period?');
    expect(screen.getByRole('button', { name: 'Answer 3 questions' })).toBeTruthy();
    expect(found()).toEqual([
      '1.Why do you want to work at Acme?×',
      '2.Describe a project you led end to end, including the team size.×',
      '3.Notice period?×',
    ]);
  });

  it('× removes a question and rewrites the box as a numbered list', async () => {
    renderBox();
    paste('- Why us?\n- Salary?\n- Start date?');
    fireEvent.click(screen.getByRole('button', { name: 'Remove question 2' }));
    expect(box().value).toBe('1. Why us?\n2. Start date?');
    expect(found()).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Answer 2 questions' })).toBeTruthy();
  });

  it('Answer N questions sends the list in one request with the default model (Claude Sonnet 5.5), then clears the box', async () => {
    const onChanged = renderBox();
    await waitFor(() => expect(screen.getAllByText(/Sonnet 5\.5 ·/)).toHaveLength(2));
    paste('1. Why us?\n2. Notice period?');
    fireEvent.click(screen.getByRole('button', { name: 'Answer 2 questions' }));
    await waitFor(() => expect(api.askResumeJobScreening).toHaveBeenCalledTimes(1));
    expect(api.askResumeJobScreening).toHaveBeenCalledWith('j1', ['Why us?', 'Notice period?'], 'sonnet');
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(box().value).toBe('');
  });

  it('says which answer choices it ignored', async () => {
    renderBox();
    paste('Are you authorized to work in the US? *\nYes\nNo\nWhy us?');
    expect(found()).toEqual(['1.Are you authorized to work in the US?×', '2.Why us?×']);
    expect(screen.getByText('Ignored answer choices: Yes, No. To keep one as a question, number it (e.g. 3. Gender).')).toBeTruthy();
  });

  it('more than 10 questions cannot be sent at once', async () => {
    renderBox();
    paste(Array.from({ length: 11 }, (_, i) => `${i + 1}. Question number ${i + 1}?`).join('\n'));
    expect((screen.getByRole('button', { name: 'Answer 11 questions' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(/Up to 10 questions at a time/)).toBeTruthy();
  });

  it('each answer sits under its question with Copy; Copy all answers copies question and answer blocks', async () => {
    renderBox(job({ screeningPairs: [{ question: 'Why us?', answer: 'Because.' }, { question: 'Notice?', answer: 'Two weeks.' }] }));
    const answers = within(screen.getByRole('list', { name: 'Answers' })).getAllByRole('listitem');
    expect(answers[0].textContent).toContain('Why us?');
    expect(answers[0].textContent).toContain('Because.');
    fireEvent.click(within(answers[1]).getByRole('button', { name: 'Copy answer 2' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('Two weeks.'));
    fireEvent.click(screen.getByRole('button', { name: 'Copy all answers' }));
    await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Why us?\nBecause.\n\nNotice?\nTwo weeks.'));
    expect(screen.queryByRole('button', { name: /Regenerate/ })).toBeNull(); // re-asking appends: no per-answer regenerate
  });
});
