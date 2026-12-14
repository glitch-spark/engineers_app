import { CheckCircle2, Circle } from 'lucide-react';
import { hasTarget } from '../../api/endpoints';
import type { PlanItem, WeekPlan } from '../../api/endpoints';
import Button from '../Button';

const unit = (i: PlanItem) => (i.kind === 'hours' ? 'h' : '');
const Mark = ({ done }: { done: boolean }) =>
  done ? <CheckCircle2 size={16} className="shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden />
    : <Circle size={16} className="shrink-0 text-zinc-300 dark:text-zinc-600" aria-hidden />;

/** The person's own daily and weekly to-dos and the recap; the week panel edits them. Ticking happens in the daily update. */
export default function WeekTodos({ week, readOnly, onOpen }: { week: WeekPlan; readOnly: boolean; onOpen: () => void }) {
  const routines = week.routines.filter((i) => !i.archived);
  const goals = week.weeklyGoals.filter((i) => !i.archived);
  const empty = routines.length === 0 && goals.length === 0 && !week.recapNotes;
  return (
    <div className="panel p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="card-title">To-dos</h2>
        <Button variant="outline" size="sm" onClick={onOpen}>{readOnly ? 'View' : 'Edit to-dos'}</Button>
      </div>
      {empty ? (
        <p className="mt-3 text-sm text-muted">{readOnly ? 'No to-dos for this week.' : 'No to-dos yet. Add the daily and weekly to-dos you want to track.'}</p>
      ) : (
        <div className="mt-3 grid gap-4 md:grid-cols-2">
          <div>
            <h3 className="form-label mb-1">Daily to-dos</h3>
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {routines.map((i) => (
                <li key={i.id} className="flex items-center gap-2 py-2 text-sm">
                  <span className="min-w-0 break-words text-body">{i.text}</span>
                  {hasTarget(i.kind) && i.target != null && <span className="ml-auto text-xs tabular-nums text-muted">{i.target}{unit(i)} per day</span>}
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h3 className="form-label mb-1">Weekly to-dos</h3>
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {goals.map((i) => {
                const p = week.progress[i.id];
                return (
                  <li key={i.id} className="flex items-center gap-2 py-2 text-sm">
                    <Mark done={!!p?.done} />
                    <span className={`min-w-0 break-words ${p?.done ? 'text-muted line-through' : 'text-body'}`}>{i.text}</span>
                    <span className="sr-only">{p?.done ? '(done)' : '(not done)'}</span>
                    {hasTarget(i.kind) && <span className="ml-auto text-xs tabular-nums text-muted">{p?.value ?? 0} / {i.target ?? 0}{unit(i)}</span>}
                  </li>
                );
              })}
            </ul>
          </div>
          {week.recapNotes && (
            <div className="md:col-span-2">
              <h3 className="form-label mb-1">Recap</h3>
              <p className="line-clamp-3 whitespace-pre-wrap break-words text-sm text-body">{week.recapNotes}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
