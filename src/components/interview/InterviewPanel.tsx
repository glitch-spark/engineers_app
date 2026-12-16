import { useEffect, useId, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import * as api from '../../api/endpoints';
import { useAuth } from '../../auth/useAuth';
import { notify } from '../../lib/notify';
import { profileText } from '../../lib/interviewPanelInfo';
import NameWithAvatar from '../NameWithAvatar';
import ActionMenu from '../ActionMenu';
import Button from '../Button';
import SidePanel from '../SidePanel';
import { useConfirmDialog } from '../useConfirmDialog';
import InterviewSummary from './InterviewSummary';
import type { InterviewFormMode } from '../../lib/interviewForm';
import {
  interviewStatusBadgeClass, interviewStatusLabel, stageBadgeClass, stageLabel, statusNotePrompt,
} from '../../lib/stageBadge';
import { useStatusNotePrompt } from './StatusNoteDialog';
import InterviewForm, { CLEAN_FORM, InterviewFormFooter, type InterviewFormState, type RoundPrefill } from './InterviewForm';
import RescheduleDialog from './RescheduleDialog';
import { canUpdateRound } from '../../lib/canConfirm';
import type { Interview } from './types';
import { useInterviewTimezone } from '../../lib/useInterviewTimezone';

export type PanelMode = 'view' | InterviewFormMode;

/** What a form is doing, shown under the interview's name (a new interview has no name yet). */
const MODE_LABEL: Record<InterviewFormMode, string> = {
  new: 'New interview',
  editDetails: 'Edit details',
  addRound: 'Add next round',
  editRound: 'Edit round',
};

function creatorId(iv: Interview): string {
  return typeof iv.createdBy === 'object' ? iv.createdBy._id : iv.createdBy;
}

/** The owner's name: the list sends `ownerName`, the read-only summary only the populated `createdBy`. */
function ownerLabel(iv: Interview): string {
  return iv.ownerName || iv.ownerEmail || (typeof iv.createdBy === 'object' ? iv.createdBy.name || '' : '');
}

/** The id of the Rounds heading in the summary (focused after a round is deleted, so focus stays in the panel). */
export const roundsHeadingId = (interviewId: string) => `interview-rounds-${interviewId}`;

/**
 * One side panel for viewing an interview and every create/edit action, on the shared `SidePanel`: closing a form with
 * typed changes (Escape, the overlay, the X) asks first, nothing closes it while a save runs, and it slides in and out.
 */
export default function InterviewPanel({
  open,
  interview,
  initialMode = 'view',
  initialRoundId,
  focusRoundId,
  prefill,
  flushTop = false,
  onClose,
  onChanged,
}: {
  open: boolean;
  interview?: Interview | null;
  initialMode?: PanelMode;
  initialRoundId?: string;
  /** Opens the summary scrolled to this round, which is highlighted (a caller round from the Caller interviews tab). */
  focusRoundId?: string;
  prefill?: RoundPrefill;
  /** The page has no top bar (the interview page): the panel covers the full height, header included. */
  flushTop?: boolean;
  onClose: () => void;
  /** Called with the saved interview, or null after it was deleted. */
  onChanged?: (iv: Interview | null) => void;
}) {
  const { user } = useAuth();
  const { tz } = useInterviewTimezone();
  const formId = useId();
  const [iv, setIv] = useState<Interview | null>(interview ?? null);
  const [mode, setMode] = useState<PanelMode>(interview ? initialMode : 'new');
  const [roundId, setRoundId] = useState<string | undefined>(initialRoundId);
  const [rescheduleId, setRescheduleId] = useState<string | null>(null);
  const [form, setForm] = useState<InterviewFormState>(CLEAN_FORM);
  const [confirm, confirmDialog] = useConfirmDialog();
  const { prompt: askStatusNote, dialog: statusNoteDialog } = useStatusNotePrompt();

  // Reset the mode only when the panel opens or switches interview — a refreshed
  // copy of the same interview (after a save) must not reopen the form.
  useEffect(() => {
    if (!open) return;
    setMode(interview ? initialMode : 'new');
    setRoundId(initialRoundId);
    setRescheduleId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, interview?._id, initialMode, initialRoundId]);
  useEffect(() => {
    if (open && interview) setIv(interview);
  }, [open, interview]);

  const canEdit = !iv || (!iv.summaryOnly && (user?.role === 'admin' || creatorId(iv) === user?.id));
  // Status and time: also interview managers, on any interview (the server allows only those fields for them).
  const canSetStatus = !!iv && canUpdateRound(user, iv);
  // Read-only for everyone else, whatever mode the caller asked for.
  const shownMode: PanelMode = canEdit ? mode : 'view';
  const formMode: InterviewFormMode = mode === 'view' ? 'new' : mode;
  const inForm = shownMode !== 'view' || !iv;
  const roundCount = iv?.stageHistory?.length ?? 0;
  const account = iv && typeof iv.accountId === 'object' ? iv.accountId : null;

  const applySaved = (saved: Interview | null) => {
    // Someone else's interview stays view-only: the save endpoints return the full interview without the flag.
    const next = saved && iv?.summaryOnly ? { ...saved, summaryOnly: true } : saved;
    setIv(next);
    onChanged?.(next);
  };

  /** The round's status select. Resolves false when the user backed out of the reason / feedback question (the select
   *  goes back), throws when the save failed. */
  const setRoundStatus = async (id: string, status: string): Promise<boolean> => {
    if (!iv) return false;
    const save = async (extra: api.InterviewStageInput) => {
      const saved = await api.updateInterviewStage(iv._id, id, { status, ...extra });
      applySaved(saved as unknown as Interview);
      notify.success('Status updated');
    };
    if (statusNotePrompt(status)) {
      const entry = iv.stageHistory?.find((e) => e.id === id);
      const same = entry?.status === status;
      // The dialog saves, and stays open with the typed reason if that fails.
      const answer = await askStatusNote(status, stageLabel(entry?.stage), same ? entry?.statusNote : '', same ? entry?.statusReason : '',
        (a) => save({ statusNote: a.note, ...(a.reason ? { statusReason: a.reason } : {}) }));
      return !!answer;
    }
    try {
      await save({});
      return true;
    } catch (err) {
      notify.error(err, 'Failed to update status');
      throw err;
    }
  };

  const deleteRound = async (id: string) => {
    if (!iv) return;
    const deleted = await confirm({
      title: 'Delete round?',
      body: 'Deletes this round and its notes.',
      confirmLabel: 'Delete round',
      action: async () => {
        const saved = await api.deleteInterviewStage(iv._id, id);
        applySaved(saved as unknown as Interview);
      },
    });
    if (!deleted) return;
    notify.success('Round deleted');
    // Its ⋯ button is gone: keep focus in the panel, on the list of rounds.
    requestAnimationFrame(() => document.getElementById(roundsHeadingId(iv._id))?.focus());
  };

  const deleteInterview = async () => {
    if (!iv) return;
    const deleted = await confirm({
      title: 'Delete interview?',
      body: `Deletes this interview and its ${roundCount} round${roundCount === 1 ? '' : 's'}.`,
      confirmLabel: 'Delete interview',
      action: () => api.deleteInterview(iv._id),
    });
    if (!deleted) return;
    notify.success('Interview deleted');
    onChanged?.(null);
    onClose();
  };

  /** A form's Cancel on a saved interview: back to its summary, asking first when something was typed. (A new interview
   *  has no summary: its Cancel is the panel's own, which closes through the same question.) */
  const backToView = async () => {
    if (form.saving) return;
    if (form.dirty) {
      const discard = await confirm({
        title: 'Discard unsaved changes?',
        body: "Your changes in this panel haven't been saved.",
        confirmLabel: 'Discard',
        tone: 'danger',
      });
      if (!discard) return;
    }
    setMode('view');
  };

  const openForm = (next: PanelMode, id?: string) => {
    setRoundId(id);
    setMode(next);
  };

  const title = inForm && formMode === 'new' ? 'New interview' : iv?.companyName || 'Interview';
  const details = iv ? [iv.appliedPosition, profileText(account)].filter(Boolean).join(' · ') || 'Profile' : '';
  const subtitle = inForm ? (
    formMode === 'new' ? undefined : <p className="truncate">{MODE_LABEL[formMode]}{details ? ` · ${details}` : ''}</p>
  ) : iv ? (
    <>
      <p className="truncate">{details}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {iv.stage && <span className={`badge ${stageBadgeClass(iv.stage)}`}>{stageLabel(iv.stage)}</span>}
        {iv.status && <span className={`badge ${interviewStatusBadgeClass(iv.status)}`}>{interviewStatusLabel(iv.status)}</span>}
        {ownerLabel(iv) && (
          <span className="ml-1 inline-flex items-center gap-1 text-xs text-muted">
            Owner <NameWithAvatar name={ownerLabel(iv)} size="sm" />
          </span>
        )}
      </div>
    </>
  ) : undefined;

  const footer = inForm ? (cancel: ReactNode) => (
    <InterviewFormFooter
      formId={formId}
      mode={formMode}
      saving={form.saving}
      cancel={iv ? undefined : cancel}
      onCancel={() => void backToView()}
    />
  ) : iv && canEdit ? (
    <>
      <Button size="sm" icon={<Plus size={14} aria-hidden />} onClick={() => openForm('addRound')}>Add next round</Button>
      <Button variant="outline" size="sm" onClick={() => openForm('editDetails')}>Edit details</Button>
      <span className="ml-auto">
        <ActionMenu
          label="More actions"
          items={[
            { label: 'Open full screen', onSelect: () => window.open(
              `/interview/${iv._id}?from=${encodeURIComponent(window.location.pathname + window.location.search)}`,
              '_blank',
              'noopener',
            ) },
            { label: 'Delete interview', danger: true, onSelect: () => void deleteInterview() },
          ]}
        />
      </span>
    </>
  ) : iv ? (
    <p className="mr-auto text-xs text-muted">View only{ownerLabel(iv) ? ` · owned by ${ownerLabel(iv)}` : ''}</p>
  ) : undefined;

  return (
    <>
      <SidePanel
        open={open}
        title={title}
        subtitle={subtitle}
        onClose={onClose}
        dirty={inForm && form.dirty}
        busy={inForm && form.saving}
        flushTop={flushTop}
        cancelLabel={inForm && !iv ? 'Cancel' : undefined}
        cancelSize="sm"
        footer={footer}
      >
        {!inForm && iv ? (
          <InterviewSummary
            iv={iv}
            tz={tz}
            canEdit={canEdit}
            canSetStatus={canSetStatus}
            onStatus={setRoundStatus}
            onEditRound={(id) => openForm('editRound', id)}
            onDeleteRound={(id) => void deleteRound(id)}
            onEditDetails={() => openForm('editDetails')}
            onReschedule={setRescheduleId}
            focusRoundId={focusRoundId}
            onCallerSaved={applySaved}
          />
        ) : (
          <InterviewForm
            key={`${mode}:${roundId ?? ''}`}
            formId={formId}
            hideFooter
            onStateChange={setForm}
            mode={formMode}
            interview={iv}
            roundId={roundId}
            prefill={prefill}
            onSaved={(saved) => {
              applySaved(saved);
              setMode('view');
            }}
            onCancel={() => void backToView()}
            onResearched={(res) => iv && applySaved({ ...iv, ...res })}
          />
        )}
      </SidePanel>

      {statusNoteDialog}
      {confirmDialog}

      {iv && rescheduleId && (
        <RescheduleDialog
          open
          interview={iv}
          roundId={rescheduleId}
          tz={tz}
          onClose={() => setRescheduleId(null)}
          onSaved={(saved) => {
            applySaved(saved);
            setRescheduleId(null);
          }}
        />
      )}
    </>
  );
}
