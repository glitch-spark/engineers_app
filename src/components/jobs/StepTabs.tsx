import type { ReactNode } from 'react';
import Tabs from '../Tabs';

/** The pipeline's steps as the URL names them (`?step=`). */
export type Step = 'review' | 'ready' | 'prepare' | 'ready-to-apply' | 'applied' | 'all-jobs';
export const STEPS: Step[] = ['review', 'ready', 'prepare', 'ready-to-apply', 'applied', 'all-jobs'];
const LABEL: Record<Step, string> = {
  review: 'Review', ready: 'Needs tailoring', prepare: 'Prepare', 'ready-to-apply': 'Ready to apply', applied: 'Applied', 'all-jobs': 'All jobs',
};
/** The jobs API's name of each table step (Prepare is the API's `tailored`). */
export const API_STEP = { ready: 'ready', prepare: 'tailored', 'ready-to-apply': 'ready_to_apply', applied: 'applied' } as const;
export type TableStep = keyof typeof API_STEP;

/** A tab label with its count in a pill (the Jobs page's step tabs and Review sub-tabs). */
export const countLabel = (label: string, count: number, active: boolean) => (
  <>
    {label}{' '}
    <span className={`rounded-full px-1.5 py-px text-xs ${active ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}`}>
      {count.toLocaleString('en-US')}
    </span>
  </>
);

/** The Jobs pipeline's steps; a step with a known count shows it in a pill. The body is the current step's content. */
export default function StepTabs({ value, counts, onChange, children }: {
  value: Step;
  counts: Partial<Record<Step, number>>;
  onChange: (step: Step) => void;
  children: ReactNode;
}) {
  return (
    <Tabs ariaLabel="Steps" navGap="mb-0" value={value} onChange={(k) => onChange(k as Step)}
      tabs={STEPS.map((s) => {
        const n = counts[s];
        return { key: s, label: n === undefined ? LABEL[s] : countLabel(LABEL[s], n, s === value) };
      })}>
      {children}
    </Tabs>
  );
}
