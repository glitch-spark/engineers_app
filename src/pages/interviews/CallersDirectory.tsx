import { Fragment, useMemo, useState, type MouseEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertTriangle, Check, Plus, Users } from 'lucide-react';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import type { Caller, CallerLogin } from '../../api/endpoints';
import ActionMenu, { type ActionItem } from '../../components/ActionMenu';
import Button from '../../components/Button';
import Spinner from '../../components/Spinner';
import { EmptyState, InlineError, TableStateRow } from '../../components/states';
import { useConfirmDialog } from '../../components/useConfirmDialog';
import CallerEditPanel from '../../components/interview/CallerEditPanel';
import CallerLoginDialog from '../../components/interview/CallerLoginDialog';
import CallerTeamsPanel, { TEAMS_KEY } from './CallerTeamsPanel';
import { CALLER_DOT } from '../../lib/callerColors';
import { loginActions, loginChip } from '../../lib/callerLogin';
import { notify } from '../../lib/notify';
import { useCallers } from '../../lib/useCallers';

const OVERVIEW_KEY = ['caller-overview'];
const ZERO = { upcoming: 0, thisWeek: 0, passRate: null, rounds: 0 };

/** Login chip tones as whole class names (Tailwind keeps only names it can see in the source). */
const LOGIN_TONE: Record<'neutral' | 'success' | 'warning', string> = {
  neutral: 'badge-neutral',
  success: 'badge-success',
  warning: 'badge-warning',
};

/** A row action that is running: its ⋯ menu item is busy, and the row says what is happening. */
type Busy = { id: string; label: string; doing: string };

/** The App login chip: a button that opens the create / reset dialog, except for a closed login (plain badge). */
function LoginChip({ caller, login, className, onOpen }: {
  caller: Caller;
  login: CallerLogin;
  className: string;
  onOpen: (mode: 'create' | 'reset') => void;
}) {
  const lc = loginChip(login, caller.archived);
  if (login.state === 'closed') {
    return <span className={LOGIN_TONE[lc.tone]} title={lc.title}>{lc.label}</span>;
  }
  const mode = login.state === 'none' ? 'create' : 'reset';
  return (
    <button
      type="button"
      className={`${className} ${LOGIN_TONE[lc.tone]}`}
      title={lc.title}
      aria-label={`${lc.label}. ${mode === 'create' ? 'Create login for' : 'Reset password for'} ${caller.name}`}
      onClick={(e) => { e.stopPropagation(); onOpen(mode); }}
    >
      {lc.label}
    </button>
  );
}

/** Manage callers tab: external callers with their load, pass rate, Slack ID and team; managers also get the teams admin. */
export default function CallersDirectory() {
  const navigate = useNavigate();
  const { mutate: mutateAll } = useSWRConfig();
  const { byId, canManage, isLoading, isValidating, error, mutate: mutateCallers } = useCallers();
  const {
    data: overview, error: overviewError, isValidating: overviewLoading, mutate: mutateOverview,
  } = useSWR(OVERVIEW_KEY, api.getCallerOverview);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Caller | 'new' | null>(null);
  const [focus, setFocus] = useState<'team' | 'slack'>();
  const { data: teams } = useSWR(canManage ? TEAMS_KEY : null, api.listCallerTeams);
  const activeTeams = (teams ?? []).filter((t) => !t.archived);
  const [loginDialog, setLoginDialog] = useState<{ caller: Caller; mode: 'create' | 'reset' } | null>(null);
  const [busy, setBusy] = useState<Busy | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();

  // byId holds every caller including archived ones.
  const all = useMemo(() => [...byId.values()], [byId]);
  // An older backend sends no login key: then there is no column and no login action.
  const hasLogin = canManage && all.some((c) => c.kind === 'external' && c.login);
  const external = all.filter((c) => c.kind === 'external' && (showArchived || !c.archived));
  const archivedCount = all.filter((c) => c.kind === 'external' && c.archived).length;
  const firstLoad = isLoading && all.length === 0;
  // A failed load says so (with Retry), never "No external callers yet".
  const failed = !!error && all.length === 0;

  const changed = () => {
    void mutateCallers();
    void mutateOverview();
    // Names and colours show on interview rounds and the caller schedule.
    void mutateAll((key) => Array.isArray(key) && ['interviews-list', 'interview-rounds', 'caller-rounds-list', 'caller-teams'].includes(key[0]));
  };

  /** One row action at a time per row; the menu item spins and can't be picked again until it is done. */
  const runRow = async (c: Caller, label: string, doing: string, send: () => Promise<unknown>, done: string, failedText: string) => {
    if (busy?.id === c._id) return;
    setBusy({ id: c._id, label, doing });
    try {
      await send();
      notify.success(done);
    } catch (err) {
      notify.error(err, failedText);
    } finally {
      setBusy((b) => (b?.id === c._id ? null : b));
      changed();
    }
  };

  const setArchived = (c: Caller, archived: boolean) =>
    runRow(c, archived ? 'Archive' : 'Unarchive', archived ? 'Archiving…' : 'Unarchiving…',
      () => api.updateCaller(c._id, { archived }),
      archived ? `${c.name} archived` : `${c.name} unarchived`,
      archived ? 'Failed to archive the caller' : 'Failed to unarchive the caller');

  const reopenLogin = (c: Caller) =>
    runRow(c, 'Reopen login', 'Reopening login…', () => api.setCallerLogin(c._id, { action: 'reopen' }),
      `${c.name} can sign in again`, 'Failed to reopen the login');

  /** Closing signs the caller out at once: ask first. A failure stays in the question with the server's message. */
  const closeLogin = async (c: Caller) => {
    const closed = await confirm({
      title: `Close ${c.name}'s login?`,
      body: "They are signed out of the desktop app at once and can't sign in again until the login is reopened.",
      confirmLabel: 'Close login',
      busyLabel: 'Closing login…',
      action: async () => {
        try {
          await api.setCallerLogin(c._id, { action: 'close' });
        } finally {
          changed();
        }
      },
    });
    if (closed) notify.success(`${c.name} is signed out and can no longer sign in`);
  };

  const remove = async (c: Caller) => {
    const deleted = await confirm({
      title: 'Delete caller?',
      body: `Deletes ${c.name}. They have never had a round, so no history is lost.`,
      confirmLabel: 'Delete caller',
      action: async () => {
        try {
          await api.deleteCaller(c._id);
        } finally {
          // A 409 ("This caller has rounds — archive them instead.") is shown in the question; refresh either way.
          changed();
        }
      },
    });
    if (deleted) notify.success(`${c.name} deleted`);
  };

  const schedule = (c: Caller) => `/interviews/callers?caller=${encodeURIComponent(c._id)}`;

  const menuItems = (c: Caller): ActionItem[] => {
    if (!canManage) return [];
    const rowBusy = busy?.id === c._id ? busy : null;
    const item = (label: string, onSelect: () => void, extra: Partial<ActionItem> = {}): ActionItem => ({
      label, onSelect, busy: rowBusy?.label === label, disabled: !!rowBusy && rowBusy.label !== label, ...extra,
    });
    const items: ActionItem[] = [item('Edit', () => { setEditing(c); setFocus(undefined); })];
    if (c.kind === 'external' && c.login) {
      const labels = { create: 'Create login', reset: 'Reset password', close: 'Close login', reopen: 'Reopen login' };
      for (const a of loginActions(c.login)) {
        items.push(item(labels[a], () => {
          if (a === 'close') void closeLogin(c);
          else if (a === 'reopen') void reopenLogin(c);
          else setLoginDialog({ caller: c, mode: a });
        }));
      }
    }
    if (c.kind === 'external') {
      items.push(item(c.archived ? 'Unarchive' : 'Archive', () => void setArchived(c, !c.archived)));
      // Delete only for a caller who never had a round (needs the overview loaded to know).
      if (overview && (overview[c._id] ?? ZERO).rounds === 0) {
        items.push(item('Delete', () => void remove(c), { danger: true }));
      }
    }
    return items;
  };

  const chip = 'badge cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500';
  const edit = (c: Caller, field: 'team' | 'slack') => (e: MouseEvent) => { e.stopPropagation(); setEditing(c); setFocus(field); };

  const row = (c: Caller) => {
    const o = overview?.[c._id] ?? ZERO;
    const team = activeTeams.find((t) => t._id === c.teamId);
    const rowBusy = busy?.id === c._id ? busy : null;
    return (
      <tr key={c._id} className={`table-row cursor-pointer ${c.archived ? 'opacity-60' : ''}`} onClick={() => navigate(schedule(c))}>
        <td className="min-w-[10rem] px-3 py-2.5 text-left">
          <span className={`mr-2.5 inline-block h-2.5 w-2.5 rounded-full align-middle ${CALLER_DOT[c.color] ?? 'bg-zinc-400'}`} aria-hidden />
          <Link to={schedule(c)} className="break-words font-medium text-strong hover:underline" onClick={(e) => e.stopPropagation()}>
            {c.name}
          </Link>
          {team?.managerCallerId === c._id && <span className="badge badge-info ml-2">Manager</span>}
          {c.archived && <span className="badge badge-neutral ml-2">Archived</span>}
        </td>
        {canManage && (
          <td className="px-3 py-2.5 text-left">
            <button type="button" className={`${chip} ${team ? 'badge-neutral' : 'badge-neutral text-muted'}`} onClick={edit(c, 'team')}>
              {team ? team.name : '+ Team'}
            </button>
          </td>
        )}
        {canManage && (
          <td className="px-3 py-2.5 text-left">
            {c.slackUserId ? (
              <button type="button" className={`${chip} badge-success gap-1`} title={c.slackUserId} onClick={edit(c, 'slack')}>
                <Check size={12} aria-hidden /> Linked
              </button>
            ) : team ? (
              <button type="button" className={`${chip} badge-warning gap-1`} title="Team posts show their name without a tag" onClick={edit(c, 'slack')}>
                <AlertTriangle size={12} aria-hidden /> Add Slack ID
              </button>
            ) : <span className="text-faint">—</span>}
          </td>
        )}
        {hasLogin && (
          <td className="px-3 py-2.5 text-left">
            {c.login ? (
              <LoginChip
                caller={c}
                login={c.login}
                className={chip}
                onOpen={(mode) => setLoginDialog({ caller: c, mode })}
              />
            ) : <span className="text-faint">—</span>}
          </td>
        )}
        <td className="px-3 py-2.5 text-right">{overview ? o.upcoming : '—'}</td>
        <td className="px-3 py-2.5 text-right">{overview ? o.thisWeek : '—'}</td>
        <td className="px-3 py-2.5 text-right">
          {!overview || o.passRate == null ? (
            <span className="text-faint">—</span>
          ) : (
            <span className="tabular-nums">{Math.round(o.passRate * 100)}%</span>
          )}
        </td>
        {canManage && (
          <td className="w-12 px-3 py-1.5 text-right" onClick={(e) => e.stopPropagation()}>
            <span className="inline-flex items-center justify-end gap-1.5">
              {rowBusy && <span role="status" className="sr-only">{rowBusy.doing}</span>}
              <ActionMenu label={`Actions for ${c.name}`} items={menuItems(c)} busy={!!rowBusy} />
            </span>
          </td>
        )}
      </tr>
    );
  };

  const cols = (canManage ? 7 : 4) + (hasLogin ? 1 : 0);
  const group = (title: string, rows: Caller[]) => rows.length > 0 && (
    <Fragment key={title}>
      <tr className="bg-zinc-50 dark:bg-zinc-900/60">
        <th colSpan={cols} scope="colgroup" className="px-3 py-2 text-left text-xs font-semibold text-muted">{title} · {rows.length}</th>
      </tr>
      {rows.map(row)}
    </Fragment>
  );
  const teamIds = new Set(activeTeams.map((t) => t._id));
  const newCaller = () => { setEditing('new'); setFocus(undefined); };

  return (
    <div className="space-y-6">
      {/* Managers get the teams above the table. While the callers load (who may manage is not known yet) its place is
          held, so the table doesn't jump down when the teams arrive. */}
      {firstLoad ? (
        <div className="space-y-3" data-testid="caller-teams-loading" aria-hidden="true">
          <div className="skeleton h-7 w-40 animate-pulse" />
          <div className="skeleton h-[19rem] w-full animate-pulse md:w-[min(100%,28rem)]" />
        </div>
      ) : canManage ? (
        <CallerTeamsPanel onChanged={changed} />
      ) : null}

      <section className="space-y-3" aria-labelledby="external-callers-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="external-callers-h" className="section-title">External callers</h2>
          {canManage && (
            <Button size="sm" icon={<Plus size={14} aria-hidden />} onClick={newCaller}>New external caller</Button>
          )}
        </div>

        {/* Without the counts the columns show "—" and Delete is hidden (it needs to know a caller has no rounds). */}
        {overviewError && !overview && (
          <InlineError
            title="Couldn't load the round counts"
            error={overviewError}
            onRetry={() => void mutateOverview()}
            retrying={overviewLoading}
          />
        )}

        <div className="panel overflow-hidden">
          <div className="table-wrap rounded-none border-0">
            <table className="min-w-full text-sm tabular-nums">
              <caption className="sr-only">External callers with their team, Slack link, {hasLogin ? 'app login, ' : ''}upcoming rounds, rounds this week and pass rate</caption>
              <thead className="table-head">
                <tr>
                  <th scope="col" className="px-3 py-2.5 text-left">Name</th>
                  {canManage && <th scope="col" className="px-3 py-2.5 text-left">Team</th>}
                  {canManage && <th scope="col" className="px-3 py-2.5 text-left">Slack</th>}
                  {hasLogin && <th scope="col" className="px-3 py-2.5 text-left">App login</th>}
                  <th scope="col" className="px-3 py-2.5 text-right">Upcoming</th>
                  <th scope="col" className="px-3 py-2.5 text-right">This week</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Pass rate</th>
                  {canManage && <th scope="col" className="w-12 px-3 py-2.5"><span className="sr-only">Actions</span></th>}
                </tr>
              </thead>
              <tbody>
                <TableStateRow
                  colSpan={cols}
                  loading={firstLoad}
                  error={failed ? error : undefined}
                  errorTitle="Couldn't load the callers"
                  onRetry={() => void mutateCallers()}
                  empty={external.length === 0 && (
                    <EmptyState
                      compact
                      icon={<Users size={24} />}
                      title={archivedCount && !showArchived ? 'No active external callers' : 'No external callers yet'}
                      description="People in the app can already be picked on any round. Add callers from outside the app here."
                      action={canManage ? <Button size="sm" icon={<Plus size={14} aria-hidden />} onClick={newCaller}>New external caller</Button> : undefined}
                    />
                  )}
                />
                {!firstLoad && !failed && external.length > 0 && (canManage ? (
                  <>
                    {activeTeams.map((t) => group(t.name, external.filter((c) => c.teamId === t._id)))}
                    {group('Individual callers', external.filter((c) => !teamIds.has(c.teamId)))}
                  </>
                ) : external.map(row))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-3 py-2.5 text-sm text-muted dark:border-zinc-800">
            <label className="flex w-fit items-center gap-2">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived{archivedCount > 0 ? ` (${archivedCount})` : ''}
            </label>
            <span>People in the app are internal callers and can be picked on any round.</span>
            {isValidating && !firstLoad && (
              <span role="status" className="inline-flex items-center gap-1.5 text-xs">
                <Spinner size="xs" className="text-sky-600 dark:text-sky-400" /> Refreshing…
              </span>
            )}
          </div>
        </div>
      </section>

      {editing && (
        <CallerEditPanel
          caller={editing === 'new' ? null : editing}
          focus={focus}
          onClose={() => setEditing(null)}
          onSaved={changed}
        />
      )}
      {loginDialog && (
        <CallerLoginDialog
          caller={byId.get(loginDialog.caller._id) ?? loginDialog.caller}
          mode={loginDialog.mode}
          onClose={() => setLoginDialog(null)}
          onSaved={changed}
        />
      )}
      {confirmDialog}
    </div>
  );
}
