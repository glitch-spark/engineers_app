import type { ReactNode } from 'react';
import Tabs from '../Tabs';

export type Step = 'review' | 'ready' | 'tailored' | 'applied';
export const STEPS: Step[] = ['review', 'ready', 'tailored', 'applied'];
const LABEL: Record<Step, string> = { review: 'Review', ready: 'Needs tailoring', tailored: 'Resumes ready', applied: 'Applied' };

/** A tab label with its count in a pill (the Jobs page's step tabs and Review sub-tabs). */
export const countLabel = (label: string, count: number, active: boolean) => (
  <>
    {label}{' '}
    <span className={`rounded-full px-1.5 py-px text-xs ${active ? 'bg-sky-100 text-sky-800 dark:bg-sky-900/60 dark:text-sky-200' : 'bg-zinc-100 text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300'}`}>
      {count.toLocaleString('en-US')}
    </span>
  </>
);

/** The four steps of a day, each with its count; the body is the current step's content. */
export default function StepTabs({ value, counts, onChange, children, disabled = {} }: {
  value: Step;
  counts: Record<Step, number>;
  onChange: (step: Step) => void;
  children: ReactNode;
  /** Steps shown but not selectable, with the reason. */
  disabled?: Partial<Record<Step, string>>;
}) {
  return (
    <Tabs ariaLabel="Steps" navGap="mb-0" value={value} onChange={(k) => onChange(k as Step)}
      tabs={STEPS.map((s) => ({
        key: s, disabled: !!disabled[s], title: disabled[s],
        label: <>{countLabel(LABEL[s], counts[s], s === value)}{disabled[s] && <span className="text-xs font-normal">· {disabled[s].toLowerCase()}</span>}</>,
      }))}>
      {children}
    </Tabs>
  );
}
