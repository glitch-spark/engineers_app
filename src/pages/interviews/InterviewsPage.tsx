import { useEffect, useRef, useState } from 'react';
import { Link, Navigate, useLocation, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import PageHeader from '../../components/PageHeader';
import InterviewTabs from '../../components/InterviewTabs';
import Button from '../../components/Button';
import Spinner from '../../components/Spinner';
import { useConfirmDialog } from '../../components/useConfirmDialog';
import InterviewPanel, { type PanelMode } from '../../components/interview/InterviewPanel';
import type { RoundPrefill } from '../../components/interview/InterviewForm';
import type { Interview } from '../../components/interview/types';
import { notify } from '../../lib/notify';
import InterviewFilters from './InterviewFilters';
import InterviewsCalendar from './InterviewsCalendar';
import InterviewsList from './InterviewsList';
import NeedsInput from './NeedsInput';
import { useInterviewFilters } from './useInterviewFilters';
import { legacyCallTarget } from '../../lib/interviewFilters';
import ZoneSelect from '../../components/interview/ZoneSelect';
import CallerRoundsList from './CallerRoundsList';
import { SUMMARY_KEY } from './InterviewTotals';
import CallersLegend from '../../components/interview/CallersLegend';
import CallersDirectory from './CallersDirectory';

type PanelState = { interview: Interview | null; mode: PanelMode; roundId?: string; focusRoundId?: string; prefill?: RoundPrefill };

type View = 'list' | 'calendar';

export default function InterviewsPage(props: { view: View; callers?: boolean; directory?: boolean }) {
  const { pathname, search } = useLocation();
  const target = props.callers || props.directory ? null : legacyCallTarget(pathname, search);
  if (target) return <Navigate to={target} replace />;
  return <InterviewsPageBody {...props} />;
}

/** Self interviews and Caller interviews tabs, each List (default) or Calendar, shared filters, one side panel.
 * `callers`: every user's caller rounds, coloured by caller; a click opens the side panel on that round, where
 * admins and interview managers assign the caller.
 * `directory`: the Manage callers tab (who the callers are, their load and pass rate) instead of rounds. */
function InterviewsPageBody({ view, callers = false, directory = false }: { view: View; callers?: boolean; directory?: boolean }) {
  const { filters, update, sharedQs, canClear, clear, pending } = useInterviewFilters(callers);
  const [params, setParams] = useSearchParams();
  const { mutate } = useSWRConfig();
  const [panel, setPanelState] = useState<PanelState | null>(null);
  // The panel stays mounted after it closes so it can slide out; each opening starts it afresh.
  const [panelKey, setPanelKey] = useState(0);
  const lastPanel = useRef<PanelState | null>(null);
  if (panel) lastPanel.current = panel;
  const openPanel = (next: PanelState) => {
    setPanelState(next);
    setPanelKey((k) => k + 1);
  };
  const [opening, setOpening] = useState(false);
  const [confirm, confirmDialog] = useConfirmDialog();

  const refresh = () => mutate(
    (key) => Array.isArray(key) && ['interviews-list', 'interview-rounds', 'caller-rounds-list', 'interviews-needs-input', SUMMARY_KEY].includes(key[0]),
  );

  // Dropping the deep-link param re-renders this page; only unmounting should discard a pending lookup.
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  /** A link that names an interview (Back from the full-screen page, Slack's "Assign caller"): load it, then open it. */
  const openLinked = (id: string, focusRoundId?: string) => {
    setOpening(true);
    api.getInterview(id)
      .then((iv) => { if (mounted.current) openPanel({ interview: iv as unknown as Interview, mode: 'view', focusRoundId }); })
      .catch((err) => { if (mounted.current) notify.error(err, "That interview can't be opened. It may have been deleted, or it isn't shared with you."); })
      .finally(() => { if (mounted.current) setOpening(false); });
  };

  // `?panel=:id` (e.g. "back" from the full-screen page) opens that interview.
  const panelParam = params.get('panel');
  useEffect(() => {
    if (!panelParam) return;
    const next = new URLSearchParams(params);
    next.delete('panel');
    setParams(next, { replace: true });
    openLinked(panelParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelParam]);

  // `?round=<interviewId>:<roundId>` (the Slack "Assign caller" button) opens the side panel on that round.
  const roundParam = params.get('round');
  useEffect(() => {
    if (!roundParam || !callers) return;
    const next = new URLSearchParams(params);
    next.delete('round');
    setParams(next, { replace: true });
    const [ivId, roundId] = roundParam.split(':');
    if (!ivId || !roundId) return;
    openLinked(ivId, roundId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roundParam, callers]);

  const askDelete = async (iv: Interview) => {
    const rounds = iv.stageHistory?.length || 1;
    const deleted = await confirm({
      title: 'Delete interview?',
      body: `Deletes this interview and its ${rounds} round${rounds === 1 ? '' : 's'}.`,
      confirmLabel: 'Delete interview',
      action: () => api.deleteInterview(iv._id),
    });
    if (!deleted) return;
    notify.success('Interview deleted');
    void refresh();
  };

  const newInterview = () => openPanel({ interview: null, mode: 'new' });
  const viewLink = (target: View, label: string) => (
    <Link
      to={`/interviews${callers ? '/callers' : ''}${target === 'calendar' ? '/calendar' : ''}${sharedQs}`}
      aria-current={view === target ? 'page' : undefined}
      className={`segmented-btn ${view === target ? 'segmented-btn-active-neutral' : ''}`}
    >
      {label}
    </Link>
  );
  const shown = lastPanel.current;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Interviews"
        action={<Button icon={<Plus size={16} aria-hidden />} onClick={newInterview}>New interview</Button>}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <InterviewTabs />
        {!directory && (
          <div className="flex flex-wrap items-center gap-3">
            {opening && (
              <span role="status" className="inline-flex items-center gap-1.5 text-xs text-muted">
                <Spinner size="xs" className="text-sky-600 dark:text-sky-400" /> Opening interview…
              </span>
            )}
            <ZoneSelect />
            <nav className="segmented" aria-label="Interview view">
              {viewLink('list', 'List')}
              {viewLink('calendar', 'Calendar')}
            </nav>
          </div>
        )}
      </div>

      {/* Self interviews only; waits for an admin's default user like the list below. */}
      {!directory && !callers && !pending && <NeedsInput filterUser={filters.user} onSaved={refresh} />}
      {!directory && <InterviewFilters filters={filters} update={update} canClear={canClear} onClear={clear} callers={callers} />}
      {callers && !directory && <CallersLegend />}

      {directory ? (
        <CallersDirectory />
      ) : pending && !callers ? (
        // An admin's default user (the first team member) is still loading: nothing is asked for until it is known.
        <div className="panel space-y-2 p-4" aria-busy="true" data-testid="interviews-pending">
          <span role="status" className="sr-only">Loading…</span>
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="skeleton h-10 w-full" aria-hidden="true" />)}
        </div>
      ) : callers && view === 'list' ? (
        <CallerRoundsList
          filters={filters}
          update={update}
          filtersActive={canClear}
          onClearFilters={clear}
          onOpenRound={(iv, roundId) => openPanel({ interview: iv, mode: 'view', focusRoundId: roundId })}
        />
      ) : callers ? (
        <InterviewsCalendar
          key="callers"
          callers
          filters={filters}
          update={update}
          onOpenRound={(iv, roundId) => openPanel({ interview: iv, mode: 'view', focusRoundId: roundId })}
          onNew={(prefill) => openPanel({ interview: null, mode: 'new', prefill: { ...prefill, caller: true } })}
        />
      ) : view === 'list' ? (
        <InterviewsList
          filters={filters}
          update={update}
          filtersActive={canClear}
          onClearFilters={clear}
          onNew={newInterview}
          onSaved={refresh}
          onOpen={(iv, mode = 'view', roundId) => openPanel({ interview: iv, mode, roundId })}
          onDelete={(iv) => void askDelete(iv)}
        />
      ) : (
        <InterviewsCalendar
          filters={filters}
          update={update}
          // Same as the list: the interview's summary first (Edit details, Add next round, edit a round from there).
          onOpenRound={(iv) => openPanel({ interview: iv, mode: 'view' })}
          onNew={(prefill) => openPanel({ interview: null, mode: 'new', prefill })}
        />
      )}

      {shown && (
        <InterviewPanel
          key={panelKey}
          open={!!panel}
          interview={shown.interview}
          initialMode={shown.mode}
          initialRoundId={shown.roundId}
          focusRoundId={shown.focusRoundId}
          prefill={shown.prefill}
          onClose={() => setPanelState(null)}
          onChanged={() => { void refresh(); }}
        />
      )}

      {confirmDialog}
    </div>
  );
}
