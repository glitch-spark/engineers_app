import { Fragment, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import useSWR, { useSWRConfig } from 'swr';
import * as api from '../../api/endpoints';
import type { Caller, CallerLogin } from '../../api/endpoints';
import ActionMenu, { type ActionItem } from '../../components/ActionMenu';
import ConfirmDialog from '../../components/ConfirmDialog';
import CallerEditPanel from '../../components/interview/CallerEditPanel';
import CallerLoginDialog from '../../components/interview/CallerLoginDialog';
import CallerTeamsPanel, { TEAMS_KEY } from './CallerTeamsPanel';
import { CALLER_DOT } from '../../lib/callerColors';
import { loginActions, loginChip } from '../../lib/callerLogin';
import { notify } from '../../lib/notify';
import { useCallers } from '../../lib/useCallers';

const OVERVIEW_KEY = ['caller-overview'];
const ZERO = { upcoming: 0, thisWeek: 0, passRate: null, rounds: 0 };

/** The App login chip: a button that opens the create / reset dialog, except for a closed login (plain badge). */
function LoginChip({ caller, login, className, onOpen }: {
  caller: Caller;
  login: CallerLogin;
  className: string;
  onOpen: (mode: 'create' | 'reset') => void;
}) {
  const lc = loginChip(login, caller.archived);
  if (login.state === 'closed') {
    return <span className={`badge badge-${lc.tone}`} title={lc.title}>{lc.label}</span>;
  }
  const mode = login.state === 'none' ? 'create' : 'reset';
  return (
    <button
      type="button"
      className={`${className} badge-${lc.tone}`}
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
  const { byId, canManage, isLoading, mutate: mutateCallers } = useCallers();
  const { data: overview, mutate: mutateOverview } = useSWR(OVERVIEW_KEY, api.getCallerOverview);
  const [showArchived, setShowArchived] = useState(false);
  const [editing, setEditing] = useState<Caller | 'new' | null>(null);
  const [focus, setFocus] = useState<'team' | 'slack'>();
  const { data: teams } = useSWR(canManage ? TEAMS_KEY : null, api.listCallerTeams);
  const activeTeams = (teams ?? []).filter((t) => !t.archived);
  const [deleteTarget, setDeleteTarget] = useState<Caller | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [loginDialog, setLoginDialog] = useState<{ caller: Caller; mode: 'create' | 'reset' } | null>(null);

  // byId holds every caller including archived ones.
  const all = useMemo(() => [...byId.values()], [byId]);
  // An older backend sends no login key: then there is no column and no login action.
  const hasLogin = canManage && all.some((c) => c.kind === 'external' && c.login);
  const external = all.filter((c) => c.kind === 'external' && (showArchived || !c.archived));
  const archivedCount = all.filter((c) => c.kind === 'external' && c.archived).length;

  const changed = () => {
    void mutateCallers();
    void mutateOverview();
    // Names and colours show on interview rounds and the caller schedule.
    void mutateAll((key) => Array.isArray(key) && ['interviews-list', 'interview-rounds', 'caller-rounds-list', 'caller-teams'].includes(key[0]));
  };

  const setArchived = async (c: Caller, archived: boolean) => {
    try {
      await api.updateCaller(c._id, { archived });
      notify.success(archived ? `${c.name} archived` : `${c.name} unarchived`);
      changed();
    } catch (err) {
      notify.error(err, archived ? 'Failed to archive the caller' : 'Failed to unarchive the caller');
    }
  };

  const changeLoginOpen = async (c: Caller, action: 'close' | 'reopen') => {
    try {
      await api.setCallerLogin(c._id, { action });
      notify.success(action === 'close' ? `${c.name} is signed out and can no longer sign in` : `${c.name} can sign in again`);
    } catch (err) {
      notify.error(err, action === 'close' ? 'Failed to close the login' : 'Failed to reopen the login');
    }
    changed();
  };

  const remove = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteCaller(deleteTarget._id);
      notify.success(`${deleteTarget.name} deleted`);
      changed();
    } catch (err) {
      // A 409 carries the server's message ("This caller has rounds — archive them instead.").
      notify.error(err, 'Failed to delete the caller');
      changed();
    } finally {
      setDeleting(false);
      setDeleteTarget(null);
    }
  };

  const schedule = (c: Caller) => `/interviews/callers?caller=${encodeURIComponent(c._id)}`;

  const menuItems = (c: Caller): ActionItem[] => {
    if (!canManage) return [];
    const items: ActionItem[] = [{ label: 'Edit', onSelect: () => { setEditing(c); setFocus(undefined); } }];
    if (c.kind === 'external' && c.login) {
      const labels = { create: 'Create login', reset: 'Reset password', close: 'Close login', reopen: 'Reopen login' };
      for (const a of loginActions(c.login)) {
        items.push({
          label: labels[a],
          onSelect: () => {
            if (a === 'close' || a === 'reopen') void changeLoginOpen(c, a);
            else setLoginDialog({ caller: c, mode: a });
          },
        });
      }
    }
    if (c.kind === 'external') {
      items.push({ label: c.archived ? 'Unarchive' : 'Archive', onSelect: () => void setArchived(c, !c.archived) });
      // Delete only for a caller who never had a round (needs the overview loaded to know).
      if (overview && (overview[c._id] ?? ZERO).rounds === 0) {
        items.push({ label: 'Delete', danger: true, onSelect: () => setDeleteTarget(c) });
      }
    }
    return items;
  };

  const chip = 'badge cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500';
  const edit = (c: Caller, focus: 'team' | 'slack') => (e: React.MouseEvent) => { e.stopPropagation(); setEditing(c); setFocus(focus); };

  const row = (c: Caller) => {
    const o = overview?.[c._id] ?? ZERO;
    const team = activeTeams.find((t) => t._id === c.teamId);
    return (
      <tr key={c._id} className={`table-row cursor-pointer ${c.archived ? 'opacity-60' : ''}`} onClick={() => navigate(schedule(c))}>
        <td className="px-3 py-2.5 text-left">
          <span className={`mr-2.5 inline-block h-2.5 w-2.5 rounded-full align-middle ${CALLER_DOT[c.color] ?? 'bg-zinc-400'}`} aria-hidden />
          <Link to={schedule(c)} className="font-medium text-strong hover:underline" onClick={(e) => e.stopPropagation()}>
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
            {c.slackUserId ? <button type="button" className={`${chip} badge-success`} title={c.slackUserId} onClick={edit(c, 'slack')}>✓ Linked</button>
              : team ? <button type="button" className={`${chip} badge-warning`} title="Team posts show their name without a tag" onClick={edit(c, 'slack')}>⚠ Add Slack ID</button>
              : <span className="text-faint">—</span>}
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
          <td className="w-12 px-3 py-1.5 text-right">
            <ActionMenu label={`Actions for ${c.name}`} items={menuItems(c)} />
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

  return (
    <div className="space-y-6">
      {canManage && <CallerTeamsPanel onChanged={changed} />}


      <section className="space-y-3" aria-labelledby="external-callers-h">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="external-callers-h" className="text-base font-semibold text-strong">External callers</h2>
          {canManage && (
            <button type="button" className="btn btn-sm" onClick={() => { setEditing('new'); setFocus(undefined); }}>
              <Plus size={14} aria-hidden /> Add external caller
            </button>
          )}
        </div>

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
                {isLoading && all.length === 0 ? (
                  <tr><td colSpan={cols} className="px-3 py-6 text-sm text-muted" role="status">Loading…</td></tr>
                ) : external.length === 0 ? (
                  <tr><td colSpan={cols} className="px-3 py-3 text-sm text-muted">No external callers yet.</td></tr>
                ) : canManage ? (
                  <>
                    {activeTeams.map((t) => group(t.name, external.filter((c) => c.teamId === t._id)))}
                    {group('Individual callers', external.filter((c) => !teamIds.has(c.teamId)))}
                  </>
                ) : external.map(row)}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 px-3 py-2.5 text-sm text-muted dark:border-zinc-800">
            <label className="flex w-fit items-center gap-2">
              <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
              Show archived{archivedCount > 0 ? ` (${archivedCount})` : ''}
            </label>
            <span>People in the app are internal callers and can be picked on any round.</span>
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
      <ConfirmDialog
        open={!!deleteTarget}
        title="Delete caller?"
        body={`Deletes ${deleteTarget?.name ?? 'this caller'}. They have never had a round, so no history is lost.`}
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
