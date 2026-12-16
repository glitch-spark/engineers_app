import { Fragment } from 'react';
import Modal from '../Modal';
import { APPLIED_UI } from './appliedUi';

const SHORTCUTS: [string, string][] = [
  ['j / k', 'Next / previous job'],
  ['o', 'Open the job posting in a new tab'],
  ['t', 'Tailor a resume for every profile on this job that doesn’t have one'],
  ['d', 'Download the first ready tailored PDF, otherwise the top uploaded PDF'],
  ...(APPLIED_UI
    ? ([
        ['1 – 9', 'Toggle “applied” for suggestion 1–9'],
        ['a', 'Mark the job applied for every profile with a resume ready (tailored, else the matching upload), and go to the next job'],
      ] as [string, string][])
    : []),
  ['x', APPLIED_UI ? 'Select / unselect the job (for copying links, tailoring or marking several at once)' : 'Select / unselect the job (for copying links or tailoring several at once)'],
  ['c', 'Copy the links of the selected jobs (or of this job when none are selected)'],
  ['Enter', 'Show / hide the score breakdown'],
  ['?', 'Show this list'],
];

/** The run table's keyboard shortcuts (`?`). */
export default function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts" size="sm">
      <p className="hint mb-3">The highlighted job is the one the keys act on. Click a row to highlight it.</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {SHORTCUTS.map(([k, what]) => (
          <Fragment key={k}>
            <dt>
              <kbd className="rounded-md border border-zinc-300 bg-zinc-50 px-1.5 py-0.5 font-mono text-xs dark:border-zinc-600 dark:bg-zinc-800">
                {k}
              </kbd>
            </dt>
            <dd className="text-zinc-700 dark:text-zinc-300">{what}</dd>
          </Fragment>
        ))}
      </dl>
    </Modal>
  );
}
