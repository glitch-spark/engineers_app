// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import ApplicationQuestions, { AskForm, CoverLetterSection } from './ApplicationQuestions';
import type { ResumeJob } from '../../api/endpoints';

const { notifySuccess } = vi.hoisted(() => ({ notifySuccess: vi.fn() }));
vi.mock('../../lib/notify', async (orig) => {
  const real = await orig<{ notify: Record<string, unknown> }>();
  return { ...real, notify: { ...real.notify, success: notifySuccess } };
});

const api = vi.hoisted(() => ({ askResumeJobScreening: vi.fn(), regenerateCoverLetter: vi.fn(), listResumeModels: vi.fn() }));
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' } }) }));
vi.mock('../../api/endpoints', async (orig) => ({ ...(await orig<object>()), ...api }));
const { saveCoverLetter } = vi.hoisted(() => ({ saveCoverLetter: vi.fn() }));
vi.mock('../../lib/coverLetterFile', () => ({ saveCoverLetter }));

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

const LETTER = 'Dear Acme,\n\nI would love to join.'; // 7 words
const PAIRS = [{ question: 'Why us?', answer: 'Because.' }, { question: 'Notice?', answer: 'Two weeks.' }];
const answerItems = () => within(screen.getByRole('list', { name: 'Answers' })).getAllByRole('listitem');
const showLetter = () => fireEvent.click(screen.getByRole('button', { name: /Show cover letter/ }));

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  api.listResumeModels.mockImplementation(async (task: string) => ({
    task, defaultId: 'sonnet', providers: [{ id: 'anthropic', label: 'Anthropic' }, { id: 'openai', label: 'OpenAI' }],
    models: [model('sonnet', 'Claude Sonnet 5.5', true), model('haiku', 'Claude Haiku 5.5'), model('opus', 'Claude Opus 5.5')],
  }));
  api.askResumeJobScreening.mockResolvedValue({ pairs: [] });
  api.regenerateCoverLetter.mockResolvedValue({});
  saveCoverLetter.mockImplementation(async (_j: unknown, _t: string, f: string) => ({ mode: 'folder', path: `Resumes/Kyle/Acme/Cover letter.${f}` }));
  writeText.mockResolvedValue(undefined);
  Object.assign(navigator, { clipboard: { writeText } });
});
afterEach(() => { window.getSelection()?.removeAllRanges(); cleanup(); vi.clearAllMocks(); });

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

  describe('model settings', () => {
    it('show the model as plain text; the settings button opens provider + model for that one action and closes them again', async () => {
      renderBox();
      await waitFor(() => expect(screen.getAllByText('Sonnet 5.5')).toHaveLength(2)); // cover letter + answers, default model
      expect(screen.queryByRole('combobox')).toBeNull(); // no provider toggle or model select until asked
      const gear = screen.getByRole('button', { name: 'Cover letter model settings' });
      expect(gear.getAttribute('aria-expanded')).toBe('false');
      fireEvent.click(gear);
      expect(gear.getAttribute('aria-expanded')).toBe('true');
      expect(((await screen.findByRole('combobox', { name: /Write with/ })) as HTMLSelectElement).value).toBe('sonnet');
      expect(screen.queryByRole('combobox', { name: /Answer with/ })).toBeNull(); // the answer model stays closed
      fireEvent.click(gear);
      expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('are closed again on the next card: opening them once keeps nothing open for the session', async () => {
      renderBox();
      fireEvent.click(await screen.findByRole('button', { name: 'Cover letter model settings' }));
      expect(await screen.findByRole('combobox', { name: /Write with/ })).toBeTruthy();
      cleanup();
      renderBox();
      await screen.findByRole('button', { name: 'Cover letter model settings' });
      expect(screen.queryByRole('combobox')).toBeNull();
    });

    it('a model picked there is the one "Write cover letter" sends, and the text shows it', async () => {
      renderBox();
      fireEvent.click(await screen.findByRole('button', { name: 'Cover letter model settings' }));
      fireEvent.change(await screen.findByRole('combobox', { name: /Write with/ }), { target: { value: 'haiku' } });
      fireEvent.click(screen.getByRole('button', { name: 'Write cover letter' }));
      await waitFor(() => expect(api.regenerateCoverLetter).toHaveBeenCalledWith('j1', { model: 'haiku' }));
      expect(screen.getByText('Haiku 5.5')).toBeTruthy();
    });

    it('a picked cover letter model is the one the next card starts on, so it is picked once', async () => {
      renderBox();
      fireEvent.click(await screen.findByRole('button', { name: 'Cover letter model settings' }));
      fireEvent.change(await screen.findByRole('combobox', { name: /Write with/ }), { target: { value: 'haiku' } });
      cleanup();
      renderBox(); // the next job's card
      expect(await screen.findByText('Haiku 5.5')).toBeTruthy(); // cover letter
      expect(screen.getByText('Sonnet 5.5')).toBeTruthy(); // the answers did not change
      fireEvent.click(screen.getByRole('button', { name: 'Write cover letter' }));
      await waitFor(() => expect(api.regenerateCoverLetter).toHaveBeenCalledWith('j1', { model: 'haiku' }));
    });

    it('a picked answer model is the one the next card starts on, and the cover letter stays on its own', async () => {
      renderBox();
      fireEvent.click(await screen.findByRole('button', { name: 'Answer model settings' }));
      fireEvent.change(await screen.findByRole('combobox', { name: /Answer with/ }), { target: { value: 'opus' } });
      cleanup();
      renderBox();
      expect(await screen.findByText('Opus 5.5')).toBeTruthy(); // answers
      expect(screen.getByText('Sonnet 5.5')).toBeTruthy(); // the cover letter did not change
    });

    it('a model saved by an older version of the app is not picked up: both start on the default', async () => {
      localStorage.setItem('resume-model:u1:cover_letter', 'opus');
      localStorage.setItem('resume-model:u1:screening', 'opus');
      renderBox();
      await waitFor(() => expect(screen.getAllByText('Sonnet 5.5')).toHaveLength(2));
    });
  });

  describe('cover letter', () => {
    it('is folded once written: the text is hidden, "Show cover letter" opens it with a word count, "Hide" folds it again', async () => {
      renderBox(job({ coverLetterText: LETTER }));
      expect(screen.queryByText(/I would love to join/)).toBeNull();
      const toggle = screen.getByRole('button', { name: /Show cover letter/ });
      expect(toggle.getAttribute('aria-expanded')).toBe('false');
      expect(toggle.textContent).toContain('7 words');
      fireEvent.click(toggle);
      expect(screen.getByText(/I would love to join/)).toBeTruthy();
      expect(screen.getByRole('button', { name: /Hide cover letter/ }).getAttribute('aria-expanded')).toBe('true');
      fireEvent.click(screen.getByRole('button', { name: /Hide cover letter/ }));
      expect(screen.queryByText(/I would love to join/)).toBeNull();
    });

    it('"Copy cover letter" copies the whole letter without unfolding it', async () => {
      renderBox(job({ coverLetterText: LETTER }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy cover letter' }));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith(LETTER));
      expect(screen.queryByText(/I would love to join/)).toBeNull();
    });

    it('clicking the unfolded letter itself copies it', async () => {
      renderBox(job({ coverLetterText: LETTER }));
      showLetter();
      fireEvent.click(screen.getByText(/I would love to join/));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(writeText).toHaveBeenCalledWith(LETTER);
    });

    it('selecting text inside the letter does not copy it, so part of it can be copied by hand', async () => {
      renderBox(job({ coverLetterText: LETTER }));
      showLetter();
      const body = screen.getByText(/I would love to join/);
      const range = document.createRange();
      range.selectNodeContents(body);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      fireEvent.click(body); // the click that ends a drag-select
      expect(writeText).not.toHaveBeenCalled();
    });

    it('with a letter, Regenerate (not "Write cover letter") writes again with the selected model', async () => {
      renderBox(job({ coverLetterText: LETTER }));
      expect(screen.queryByRole('button', { name: 'Write cover letter' })).toBeNull();
      await screen.findAllByText('Sonnet 5.5'); // the model list has loaded: the default is what gets sent
      fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
      await waitFor(() => expect(api.regenerateCoverLetter).toHaveBeenCalledWith('j1', { model: 'sonnet' }));
    });

    it('previous versions sit inside the fold, and clicking one copies it', async () => {
      const history = [{ text: 'Old letter', provider: 'anthropic', model: 'claude-sonnet-5-5', createdAt: '2026-12-09T10:00:00Z' }];
      renderBox(job({ coverLetterText: LETTER, coverLetterHistory: history } as never));
      expect(screen.queryByRole('button', { name: /previous versions/ })).toBeNull();
      showLetter();
      fireEvent.click(screen.getByRole('button', { name: /Show previous versions \(1\)/ }));
      fireEvent.click(screen.getByText('Old letter'));
      await waitFor(() => expect(writeText).toHaveBeenCalledWith('Old letter'));
    });

    it('a fallback-model warning stays visible while the letter is folded', async () => {
      renderBox(job({ coverLetterText: LETTER, coverLetterLlmFallbackReason: 'Anthropic was unavailable' } as never));
      expect(screen.getByText(/Written by a fallback model: Anthropic was unavailable/)).toBeTruthy();
      expect(screen.queryByText(/I would love to join/)).toBeNull();
    });

    describe('download', () => {
      it('is offered only once a letter is written', async () => {
        renderBox();
        await screen.findByRole('button', { name: 'Write cover letter' });
        expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
      });

      it.each(['txt', 'pdf'])('"Download .%s" saves the letter next to the resume and says where', async (format) => {
        const j = job({ coverLetterText: LETTER, profileName: 'Kyle', companyName: 'Acme' } as never);
        renderBox(j);
        fireEvent.click(screen.getByRole('button', { name: `Download .${format}` }));
        await waitFor(() => expect(notifySuccess).toHaveBeenCalledWith(`Saved to Resumes/Kyle/Acme/Cover letter.${format}`));
        expect(saveCoverLetter).toHaveBeenCalledWith(j, LETTER, format);
        expect(screen.queryByText(/I would love to join/)).toBeNull(); // still folded
      });

      it('is busy while saving and cannot be pressed twice', async () => {
        let finish!: (v: unknown) => void;
        saveCoverLetter.mockImplementationOnce(() => new Promise((r) => { finish = r; }));
        renderBox(job({ coverLetterText: LETTER }));
        const pdf = screen.getByRole('button', { name: 'Download .pdf' });
        fireEvent.click(pdf);
        const busy = await screen.findByRole('button', { name: 'Saving .pdf…' });
        expect(screen.getByRole('button', { name: 'Download .txt' })).toBeTruthy(); // the other one keeps its own name
        expect(busy.getAttribute('aria-busy')).toBe('true');
        fireEvent.click(busy);
        expect(saveCoverLetter).toHaveBeenCalledTimes(1);
        finish({ mode: 'cancelled' });
        await screen.findByRole('button', { name: 'Download .pdf' });
      });

      it('a cancelled folder picker or a browser download says nothing', async () => {
        saveCoverLetter.mockResolvedValueOnce({ mode: 'cancelled' }).mockResolvedValueOnce({ mode: 'download', filename: 'Acme - Cover letter.txt' });
        renderBox(job({ coverLetterText: LETTER }));
        fireEvent.click(screen.getByRole('button', { name: 'Download .txt' }));
        await waitFor(() => expect(saveCoverLetter).toHaveBeenCalledTimes(1));
        fireEvent.click(await screen.findByRole('button', { name: 'Download .txt' }));
        await waitFor(() => expect(saveCoverLetter).toHaveBeenCalledTimes(2));
        await new Promise((r) => setTimeout(r, 0));
        expect(notifySuccess).not.toHaveBeenCalled();
      });

      it('is off while Regenerate writes a new letter (it would save the old one)', async () => {
        api.regenerateCoverLetter.mockImplementationOnce(() => new Promise(() => {}));
        renderBox(job({ coverLetterText: LETTER }));
        fireEvent.click(screen.getByRole('button', { name: 'Regenerate' }));
        await screen.findByRole('button', { name: /Writing/ });
        expect((screen.getByRole('button', { name: 'Download .txt' }) as HTMLButtonElement).disabled).toBe(true);
        expect((screen.getByRole('button', { name: 'Download .pdf' }) as HTMLButtonElement).disabled).toBe(true);
      });
    });

    it('the Generated page shows who wrote the letter (showProvider), inside the unfolded letter', async () => {
      render(<SWRConfig value={{ provider: () => new Map() }}><CoverLetterSection job={job({ coverLetterText: 'Dear Acme', coverLetterLlmProvider: 'anthropic', coverLetterLlmModel: 'claude-sonnet-5-5' } as never)} onChanged={vi.fn()} showProvider /></SWRConfig>);
      showLetter();
      expect(screen.getByText('Written by')).toBeTruthy();
      expect(screen.getByText('Anthropic')).toBeTruthy();
    });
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
    await waitFor(() => expect(screen.getAllByText('Sonnet 5.5')).toHaveLength(2));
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

  it('questions being answered are not unsaved work: leaving asks nothing, and the answers still land after the box closes', async () => {
    let finish!: (v: { pairs: never[] }) => void;
    api.askResumeJobScreening.mockReturnValue(new Promise((r) => { finish = r; }));
    const onDirty = vi.fn();
    const onChanged = vi.fn();
    const { unmount } = render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <AskForm job={job({ companyName: 'Acme' })} onChanged={onChanged} onDirty={onDirty} />
      </SWRConfig>,
    );
    paste('1. Why us?\n2. Notice period?');
    expect(onDirty).toHaveBeenLastCalledWith(true); // pasted, not sent: leaving asks first
    fireEvent.click(screen.getByRole('button', { name: 'Answer 2 questions' }));
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(false)); // answering: leaving is silent
    unmount(); // the panel closes mid-answer
    finish({ pairs: [] });
    await waitFor(() => expect(onChanged).toHaveBeenCalled());
    expect(notifySuccess).toHaveBeenCalledWith('Answered 2 questions for Acme');
  });

  it('questions that failed to send count as unsaved again', async () => {
    api.askResumeJobScreening.mockRejectedValue(new Error('boom'));
    const onDirty = vi.fn();
    render(
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <AskForm job={job()} onChanged={vi.fn()} onDirty={onDirty} />
      </SWRConfig>,
    );
    paste('Why us?');
    fireEvent.click(screen.getByRole('button', { name: 'Answer 1 question' }));
    await waitFor(() => expect(api.askResumeJobScreening).toHaveBeenCalled());
    await waitFor(() => expect(onDirty).toHaveBeenLastCalledWith(true));
    expect(box().value).toBe('Why us?');
  });

  describe('answers', () => {
    it('clicking an answer block copies just that answer, whichever line of it is hit; Copy all answers copies question and answer blocks', async () => {
      renderBox(job({ screeningPairs: PAIRS }));
      const answers = answerItems();
      expect(answers[0].textContent).toContain('Why us?');
      expect(answers[0].textContent).toContain('Because.');
      fireEvent.click(within(answers[1]).getByText('Two weeks.'));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(writeText).toHaveBeenLastCalledWith('Two weeks.'); // not "Notice?\nTwo weeks."
      fireEvent.click(within(answers[0]).getByText('Why us?')); // the question line is part of the block
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Because.'));
      fireEvent.click(screen.getByRole('button', { name: 'Copy all answers' }));
      await waitFor(() => expect(writeText).toHaveBeenLastCalledWith('Why us?\nBecause.\n\nNotice?\nTwo weeks.'));
      expect(screen.queryByRole('button', { name: /Regenerate/ })).toBeNull(); // re-asking appends: no per-answer regenerate
    });

    it('keyboard and screen-reader users copy an answer with its own "Copy answer N" button, and it copies once, not twice', async () => {
      renderBox(job({ screeningPairs: PAIRS }));
      fireEvent.click(screen.getByRole('button', { name: 'Copy answer 2' }));
      await waitFor(() => expect(writeText).toHaveBeenCalled());
      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText).toHaveBeenCalledWith('Two weeks.');
    });

    it('selecting text inside an answer does not copy the whole answer', async () => {
      renderBox(job({ screeningPairs: PAIRS }));
      const line = within(answerItems()[0]).getByText('Because.');
      const range = document.createRange();
      range.selectNodeContents(line);
      window.getSelection()!.removeAllRanges();
      window.getSelection()!.addRange(range);
      fireEvent.click(line);
      expect(writeText).not.toHaveBeenCalled();
    });

    it('a copied answer says "Copied ✓" for a moment, then goes back; a copy the browser refuses never says it', async () => {
      renderBox(job({ screeningPairs: PAIRS }));
      const answers = answerItems();
      fireEvent.click(within(answers[0]).getByText('Because.'));
      expect(await within(answers[0]).findByText('Copied ✓')).toBeTruthy();
      writeText.mockRejectedValueOnce(new Error('denied'));
      fireEvent.click(within(answers[1]).getByText('Two weeks.'));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(2));
      await new Promise((r) => setTimeout(r, 20)); // the rejection settles
      expect(within(answers[1]).queryByText('Copied ✓')).toBeNull();
      await waitFor(() => expect(within(answers[0]).queryByText('Copied ✓')).toBeNull(), { timeout: 3000 });
    });
  });
});
