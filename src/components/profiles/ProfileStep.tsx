import useSWR from 'swr';
import { Link, useLocation } from 'react-router-dom';
import * as api from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { isoDay } from '../../lib/dateRange';
import { PROFILE_DEFAULT_RANGE, profileDays } from '../../lib/profileFilters';
import { needsWork, nextStep, stepAccount } from '../../lib/profileNextStep';
import type { ProfileDoc } from '../../lib/profileSetup';
import { useProfileArchive } from '../../lib/useProfileArchive';
import Button from '../Button';
import { SlotSkeleton } from '../states';

/** The Archive button leaves with the step: the open tab takes the focus instead of the page. */
const focusTab = () => setTimeout(() => document.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus(), 0);

/** The one thing to do next for this profile, with the button that does it. Nothing when it can't be worked out. */
export default function ProfileStep({ id, account }: { id: string; account: ProfileDoc }) {
  const { user } = useAuth();
  const { state } = useLocation();
  const { archive, busyId } = useProfileArchive();
  const today = isoDay(new Date());
  // Next steps don't depend on the dates; asking for the list's default range shares its answer.
  const days = profileDays({ range: PROFILE_DEFAULT_RANGE, from: '', to: '' }, today);
  const owner = user?.role === 'admin' ? account.createdBy ?? '' : '';
  const { data, isLoading } = useSWR(
    account.archived || !days ? null : (['account-metrics', days.from, days.to, owner] as const),
    () => api.getProfileMetrics({ ...days!, ...(owner ? { userId: owner } : {}) }),
    { revalidateOnFocus: false },
  );
  if (account.archived) return null;
  if (isLoading) return <SlotSkeleton label="Checking what to do next…" className="h-20" />;
  const step = nextStep(stepAccount({ ...account, _id: id }), data?.alerts, today);
  if (!step) return null;

  const work = needsWork(step);
  const { action } = step;
  return (
    <section
      aria-labelledby="next-step-title"
      className={`flex flex-wrap items-center justify-between gap-x-6 gap-y-3 rounded-xl border p-4 ${work
        ? 'border-amber-200 bg-amber-50/60 dark:border-amber-900/60 dark:bg-amber-950/20'
        : 'border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950'}`}
    >
      <div className="min-w-0 flex-1 basis-56">
        <h2 id="next-step-title" className="card-title break-words">
          {work ? `Next: ${step.title[0].toLowerCase()}${step.title.slice(1)}` : step.title}
        </h2>
        <p className="text-sm text-muted">{step.why}</p>
      </div>
      {action && (action.to ? (
        <Link to={action.to} state={state} className="btn shrink-0">{action.label}</Link>
      ) : (
        <Button
          busy={busyId === id}
          busyLabel="Archiving…"
          onClick={() => void archive({ _id: id, name: account.name ?? '' }).then((ok) => ok && focusTab())}
        >
          {action.label}
        </Button>
      ))}
    </section>
  );
}
