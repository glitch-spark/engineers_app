import { useEffect, useState } from 'react';
import useSWR from 'swr';
import { Save } from 'lucide-react';
import * as api from '../api/endpoints';
import { useAsyncAction } from '../lib/useAsyncAction';
import ResumePromptField from '../components/ResumePromptField';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import { ErrorState } from '../components/states';
import { SkeletonText } from '../components/LoadingSpinner';
import { useUnsavedGuard } from '../components/LeaveGuard';

/** Profiles › Shared prompts (`/accounts/shared-prompts`): your global prompts, the defaults every profile inherits. */
export default function SharedPromptsPage() {
  return (
    <div className="space-y-6">
      <PageHeader title="Shared prompts" backTo="/accounts" />
      <p className="text-sm text-muted">
        Defaults for every one of your profiles. A profile overrides them on its own Resumes and prompts tab.
      </p>

      <GlobalPromptsCard />
    </div>
  );
}

const SECTIONS = [
  {
    title: 'Resume generating prompt — global',
    desc: 'Default content prompt for every profile. A profile can override this on its Resumes and prompts tab.',
  },
  {
    title: 'Screening Q&A answering prompt — global',
    desc: 'Default screening-answer prompt for every profile. A profile can override this on its Resumes and prompts tab.',
  },
  {
    title: 'Cover letter prompt — global',
    desc: 'Default cover-letter prompt used when "Also generate a cover letter" is checked at submit time. A profile can override this on its Resumes and prompts tab.',
  },
];

function GlobalPromptsCard() {
  const { data, error, isValidating, mutate } = useSWR('preferences-profile', () => api.getProfile());
  const [resumePrompt, setResumePrompt] = useState('');
  const [screeningPrompt, setScreeningPrompt] = useState('');
  const [coverLetterPrompt, setCoverLetterPrompt] = useState('');
  // The editors appear only once the saved prompts are in, so nothing typed can be replaced when they arrive.
  const [loaded, setLoaded] = useState(false);
  // What is stored, to tell typed changes apart (set on load and after each save).
  const [saved, setSaved] = useState({ resume: '', screening: '', coverLetter: '' });

  useEffect(() => {
    if (data && !loaded) {
      const stored = {
        resume: data.user.resumePromptBody || '',
        screening: data.user.screeningPromptBody || '',
        coverLetter: data.user.coverLetterPromptBody || '',
      };
      setResumePrompt(stored.resume);
      setScreeningPrompt(stored.screening);
      setCoverLetterPrompt(stored.coverLetter);
      setSaved(stored);
      setLoaded(true);
    }
  }, [data, loaded]);

  const dirty = loaded && (resumePrompt !== saved.resume || screeningPrompt !== saved.screening
    || coverLetterPrompt !== saved.coverLetter);
  useUnsavedGuard(dirty);

  const save = useAsyncAction(
    async () => {
      // PUT /profile also writes the name, email and picture (and clears a picture it isn't sent). Send them as stored
      // right now, read again here, so a rename made elsewhere isn't undone and the profile picture is kept.
      const { user } = await api.getProfile();
      const prompts = {
        resumePromptBody: resumePrompt,
        screeningPromptBody: screeningPrompt,
        coverLetterPromptBody: coverLetterPrompt,
      };
      await api.updateProfile({ username: user.username, email: user.email, image: user.image, ...prompts });
      setSaved({ resume: prompts.resumePromptBody, screening: prompts.screeningPromptBody, coverLetter: prompts.coverLetterPromptBody });
      await mutate({ user: { ...user, ...prompts } }, { revalidate: false });
    },
    { success: 'Shared prompts saved', error: "Couldn't save the prompts" },
  );

  if (error && !data) {
    return (
      <ErrorState
        title="Couldn't load your shared prompts"
        error={error}
        onRetry={() => void mutate()}
        retrying={isValidating}
      />
    );
  }

  const fields = [
    <ResumePromptField
      key="resume"
      value={resumePrompt}
      onChange={setResumePrompt}
      label="Global resume content prompt"
      hint="Empty = no global guidance is sent to the LLM."
    />,
    <ResumePromptField
      key="screening"
      kind="screening"
      value={screeningPrompt}
      onChange={setScreeningPrompt}
      label="Global screening prompt"
      hint="Empty = no global guidance is sent to the LLM."
    />,
    <ResumePromptField
      key="coverLetter"
      kind="coverLetter"
      value={coverLetterPrompt}
      onChange={setCoverLetterPrompt}
      label="Global cover letter prompt"
      hint="Empty = no global guidance; cover letter will be generic."
    />,
  ];

  return (
    <div className="space-y-5">
      {!loaded && <p role="status" className="sr-only">Loading shared prompts…</p>}
      {SECTIONS.map((s, i) => (
        <section key={s.title} className="panel p-6 space-y-3">
          <div>
            <h2 className="card-title">{s.title}</h2>
            <p className="text-xs text-muted mt-1">{s.desc}</p>
          </div>
          {/* Shaped like the editor (label row, a tall box, the hint line) so nothing moves when it arrives. */}
          {loaded ? fields[i] : (
            <div aria-hidden="true" className="space-y-2">
              <SkeletonText lines={1} className="max-w-[12rem]" />
              <div className="skeleton h-60 animate-pulse" />
              <SkeletonText lines={1} className="max-w-xs" />
            </div>
          )}
        </section>
      ))}

      {/* Stays in reach at the bottom of the window while the long editors scroll. */}
      <div className="sticky bottom-0 z-10 -mx-1 flex items-center justify-end gap-3 bg-gradient-to-t from-zinc-50 via-zinc-50/90 px-1 pb-4 pt-6 dark:from-zinc-900 dark:via-zinc-900/90">
        {loaded && (
          <span className="text-xs text-muted" role="status">
            {save.pending ? 'Saving…' : dirty ? 'Unsaved changes' : 'Saved'}
          </span>
        )}
        <Button
          onClick={() => void save.run()}
          disabled={!dirty}
          busy={save.pending}
          busyLabel="Saving…"
          icon={<Save className="h-4 w-4" aria-hidden />}
        >
          Save prompts
        </Button>
      </div>
    </div>
  );
}
