import type { ReactNode } from 'react';
import Tabs from '../Tabs';

export type Step = 'review' | 'ready' | 'tailored' | 'applied';
export const STEPS: Step[] = ['review', 'ready', 'tailored', 'applied'];
const LABEL: Record<Step, string> = { review: 'Review', ready: 'Needs tailoring', tailored: 'Resumes ready', applied: 'Applied' };

/** The four steps of a day, each with its count; the body is the current step's content. */
export default function StepTabs({ value, counts, onChange, children }: {
  value: Step;
  counts: Record<Step, number>;
  onChange: (step: Step) => void;
  children: ReactNode;
}) {
  return (
    <Tabs ariaLabel="Steps" value={value} onChange={(k) => onChange(k as Step)}
      tabs={STEPS.map((s) => ({ key: s, label: `${LABEL[s]} ${counts[s].toLocaleString('en-US')}` }))}>
      {children}
    </Tabs>
  );
}
