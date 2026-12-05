import { Plus, Trash2 } from 'lucide-react';
import Select from '../Select';
import type { RoundInterviewer } from '../../api/endpoints';
import type { RoundFormState } from '../../lib/interviewForm';
import { INTERVIEW_TYPE_OPTIONS, MAX_INTERVIEWERS, blankInterviewer, isHttpUrl } from '../../lib/roundDetails';

/** Interviewers (with prep notes), interview type and meeting link of an existing round. Owner / admin only. */
export default function RoundDetailsFields({
  round,
  onChange,
  disabled,
  idPrefix,
}: {
  round: RoundFormState;
  onChange: (patch: Partial<RoundFormState>) => void;
  disabled?: boolean;
  idPrefix: string;
}) {
  const id = (k: string) => `${idPrefix}-round-${k}`;
  const rows = round.interviewers;
  const setRow = (rowId: string, patch: Partial<RoundInterviewer>) =>
    onChange({ interviewers: rows.map((r) => (r.id === rowId ? { ...r, ...patch } : r)) });
  const meetingBad = !!round.meetingUrl.trim() && !isHttpUrl(round.meetingUrl);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={id('type')} className="block text-sm font-medium mb-1">Interview type</label>
          <Select
            id={id('type')}
            value={round.interviewType}
            onChange={(v) => onChange({ interviewType: v })}
            options={[{ value: '', label: 'Not set' }, ...INTERVIEW_TYPE_OPTIONS]}
            disabled={disabled}
          />
        </div>
        <div>
          <label htmlFor={id('meeting')} className="block text-sm font-medium mb-1">Meeting link</label>
          <input id={id('meeting')} className="input" type="url" value={round.meetingUrl} disabled={disabled} maxLength={512}
            placeholder="https://…" aria-invalid={meetingBad || undefined}
            onChange={(e) => onChange({ meetingUrl: e.target.value })} />
          {meetingBad && <p className="mt-1 text-xs text-red-700 dark:text-red-400">Must start with http:// or https://</p>}
        </div>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between gap-2">
          <span className="text-sm font-medium">Interviewers</span>
          <button type="button" className="btn-outline btn-sm" disabled={disabled || rows.length >= MAX_INTERVIEWERS}
            onClick={() => onChange({ interviewers: [...rows, blankInterviewer()] })}>
            <Plus size={13} aria-hidden /> Add interviewer
          </button>
        </div>
        {rows.length === 0 && <p className="hint">Nobody added yet.</p>}
        <ul className="space-y-2">
          {rows.map((r, i) => {
            const rid = (k: string) => `${idPrefix}-iv-${r.id}-${k}`;
            return (
              <li key={r.id} className="space-y-2 rounded-lg border border-zinc-200 p-2.5 dark:border-zinc-800">
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <label htmlFor={rid('name')} className="block text-xs font-medium mb-1">Name</label>
                    <input id={rid('name')} className="input" value={r.name} disabled={disabled} maxLength={120}
                      onChange={(e) => setRow(r.id, { name: e.target.value })} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <label htmlFor={rid('role')} className="block text-xs font-medium mb-1">Role</label>
                    <input id={rid('role')} className="input" value={r.roleTitle} disabled={disabled} maxLength={120}
                      placeholder="e.g. Engineering Manager"
                      onChange={(e) => setRow(r.id, { roleTitle: e.target.value })} />
                  </div>
                  <button type="button" className="btn-icon" disabled={disabled} title="Remove interviewer"
                    aria-label={`Remove interviewer ${i + 1}${r.name.trim() ? `: ${r.name.trim()}` : ''}`}
                    onClick={() => onChange({ interviewers: rows.filter((x) => x.id !== r.id) })}>
                    <Trash2 size={15} aria-hidden />
                  </button>
                </div>
                <div>
                  <label htmlFor={rid('linkedin')} className="block text-xs font-medium mb-1">LinkedIn</label>
                  <input id={rid('linkedin')} className="input" type="url" value={r.linkedinUrl} disabled={disabled}
                    maxLength={512} placeholder="https://linkedin.com/in/…"
                    onChange={(e) => setRow(r.id, { linkedinUrl: e.target.value })} />
                </div>
                <div>
                  <label htmlFor={rid('notes')} className="block text-xs font-medium mb-1">Prep notes</label>
                  <textarea id={rid('notes')} className="input min-h-[56px]" value={r.notes} disabled={disabled} maxLength={5000}
                    onChange={(e) => setRow(r.id, { notes: e.target.value })} />
                </div>
                <div>
                  <label htmlFor={rid('background')} className="block text-xs font-medium mb-1">Background</label>
                  <textarea id={rid('background')} className="input min-h-[56px]" value={r.background} disabled={disabled}
                    maxLength={5000} onChange={(e) => setRow(r.id, { background: e.target.value })} />
                </div>
              </li>
            );
          })}
        </ul>
        {rows.length >= MAX_INTERVIEWERS && <p className="hint mt-1">A round can have at most {MAX_INTERVIEWERS} interviewers.</p>}
      </div>
    </div>
  );
}
