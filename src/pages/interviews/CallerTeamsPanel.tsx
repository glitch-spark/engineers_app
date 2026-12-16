import { useState } from 'react';
import { AlertTriangle, Check, Plus, Send, X } from 'lucide-react';
import useSWR from 'swr';
import * as api from '../../api/endpoints';
import type { CallerTeam, TeamTestResult } from '../../api/endpoints';
import Button from '../../components/Button';
import { ErrorState } from '../../components/states';
import { useAsyncAction } from '../../lib/useAsyncAction';
import { friendlyMessage } from '../../lib/notify';
import { useCallers } from '../../lib/useCallers';
import CallerTeamPanel, { TEAM_TIMEZONES } from './CallerTeamPanel';

export const TEAMS_KEY = ['caller-teams'];

type TestRun = { channel: TeamTestResult; reminderChannel: TeamTestResult; at: Date };

const fmtTime = (t: string) => {
  const [h, m] = t.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};

/** Slack's error codes for a failed post, in words a manager can act on. */
const SLACK_ERRORS: Record<string, string> = {
  channel_not_found: 'Channel not found: check the channel ID',
  not_in_channel: 'The Slack app isn\'t in this channel: invite it',
  is_archived: 'The channel is archived',
  invalid_auth: 'Slack isn\'t connected any more: reconnect it',
  not_authed: 'Slack isn\'t connected any more: reconnect it',
  token_revoked: 'Slack isn\'t connected any more: reconnect it',
  account_inactive: 'Slack isn\'t connected any more: reconnect it',
  missing_scope: 'The Slack app lacks permission to post',
  restricted_action: 'This workspace doesn\'t allow the app to post here',
  ratelimited: 'Slack is busy: try again in a minute',
};

export function slackErrorText(code: string | null | undefined): string {
  const fallback = "Slack didn't accept the post";
  if (!code) return fallback;
  // Any other snake_case code is still a code, not a sentence.
  return SLACK_ERRORS[code] ?? (/^[a-z_]+$/.test(code) ? fallback : friendlyMessage(code, fallback));
}

function TestPill({ r }: { r?: TeamTestResult }) {
  if (!r) return <span className="badge badge-neutral">not tested</span>;
  return r.ok ? (
    <span className="badge badge-success gap-1"><Check size={12} aria-hidden />works</span>
  ) : (
    <span className="badge badge-danger gap-1 break-words"><X size={12} className="shrink-0" aria-hidden />{slackErrorText(r.error)}</span>
  );
}

/** One team card's Send test post: busy while it posts, one post per click. */
function SendTest({ team, onDone }: { team: CallerTeam; onDone: (r: TestRun) => void }) {
  const { run, pending } = useAsyncAction(() => api.testCallerTeam(team._id), {
    error: 'Failed to send the test post',
    onSuccess: (r) => onDone({ ...r, at: new Date() }),
  });
  return (
    <Button variant="outline" size="sm" busy={pending} busyLabel="Sending…" icon={<Send size={13} aria-hidden />} onClick={() => void run()}>
      Send test post
    </Button>
  );
}

/** Admin / interview manager: summary cards for the teams rounds are posted for, and the slide-over to edit them. */
export default function CallerTeamsPanel({ onChanged }: { onChanged?: () => void }) {
  const { external, byId } = useCallers();
  const { data: teams, error, isLoading, isValidating, mutate } = useSWR(TEAMS_KEY, api.listCallerTeams);
  const { data: conn } = useSWR(['caller-teams-connection'], api.getCallerTeamsConnection);
  const [editing, setEditing] = useState<CallerTeam | 'new' | null>(null);
  // Last test result per team; not persisted by the server.
  const [tests, setTests] = useState<Record<string, TestRun>>({});
  const changed = () => { void mutate(); onChanged?.(); };
  const active = (teams ?? []).filter((t) => !t.archived);

  const card = (t: CallerTeam) => {
    const members = external.filter((c) => c.teamId === t._id);
    const manager = byId.get(t.managerCallerId);
    const missing = members.filter((c) => !c.slackUserId).length + (manager && !manager.slackUserId && !members.some((c) => c._id === manager._id) ? 1 : 0);
    const test = tests[t._id];
    return (
      <article key={t._id} className="panel space-y-3 p-4" aria-label={`Team ${t.name}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <h3 className="card-title break-words">{t.name}</h3>
            <p className="text-xs text-muted">{members.length} {members.length === 1 ? 'caller' : 'callers'} · daily list {fmtTime(t.dailyTime)} {TEAM_TIMEZONES[t.timezone] ?? t.timezone}</p>
          </div>
          {missing > 0 ? <span className="badge badge-warning shrink-0">{missing} missing Slack ID</span> : <span className="badge badge-success shrink-0">All tagged</span>}
        </div>
        <dl className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-x-3 gap-y-2 text-sm">
          <dt className="text-xs text-muted">Manager</dt>
          <dd><span className="badge badge-info break-words">{manager?.name ?? '—'}</span></dd>
          <dt className="text-xs text-muted">Members</dt>
          <dd className="flex flex-wrap gap-1.5">
            {members.length === 0 && <span className="text-xs text-muted">No members yet</span>}
            {members.map((c) => (
              <span key={c._id} className={`${c.slackUserId ? 'badge badge-neutral' : 'badge badge-warning gap-1'} break-words`}
                title={c.slackUserId ? `Tagged as ${c.slackUserId}` : 'No Slack ID: shown by name, not tagged'}>
                {c.name}{c._id === t.managerCallerId ? ' · manager' : ''}
                {!c.slackUserId && <><AlertTriangle size={12} className="shrink-0" aria-hidden /><span className="sr-only"> (no Slack ID)</span></>}
              </span>
            ))}
          </dd>
          <dt className="text-xs text-muted">Team channel</dt>
          <dd className="flex flex-wrap items-center gap-1.5"><TestPill r={test?.channel} /><span className="font-mono text-xs text-muted">{t.channelId}</span></dd>
          <dt className="text-xs text-muted">Reminders</dt>
          <dd className="flex flex-wrap items-center gap-1.5"><TestPill r={test?.reminderChannel} /><span className="font-mono text-xs text-muted">{t.reminderChannelId}</span></dd>
        </dl>
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <span className="mr-auto text-xs text-muted" role="status">
            {test ? `Tested ${test.at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}` : ''}
          </span>
          <SendTest team={t} onDone={(r) => setTests((prev) => ({ ...prev, [t._id]: r }))} />
          <Button variant="outline" size="sm" onClick={() => setEditing(t)}>Edit team</Button>
        </div>
      </article>
    );
  };

  return (
    <section className="space-y-3" aria-labelledby="caller-teams-h">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="caller-teams-h" className="section-title">Caller teams</h2>
        <div className="flex flex-wrap items-center gap-2.5">
          {conn && (
            <span className={conn.connected ? 'badge badge-success' : 'badge badge-warning'}>
              {conn.connected ? `Connected to ${conn.workspace}` : "Slack isn't connected for callers yet. Ask an admin to connect it."}
            </span>
          )}
          <Button size="sm" icon={<Plus size={14} aria-hidden />} onClick={() => setEditing('new')}>New team</Button>
        </div>
      </div>
      {isLoading && !teams ? (
        // Held at about one card's height, so the callers table below doesn't jump when the cards arrive.
        <div className="grid gap-3.5 md:grid-cols-[repeat(auto-fill,minmax(min(100%,26rem),1fr))]" data-testid="caller-teams-loading" aria-hidden="true">
          <div className="skeleton h-[17rem] animate-pulse" />
        </div>
      ) : error && !teams ? (
        <ErrorState title="Couldn't load the caller teams" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      ) : active.length === 0 ? (
        <p className="panel p-4 text-sm text-muted">
          No caller teams yet. A team groups external callers who coordinate in the callers&apos; Slack; New team sets one up.
        </p>
      ) : (
        <div className="grid gap-3.5 md:grid-cols-[repeat(auto-fill,minmax(min(100%,26rem),1fr))]">
          {active.map(card)}
        </div>
      )}
      {editing && (
        <CallerTeamPanel
          key={editing === 'new' ? 'new' : editing._id}
          team={editing === 'new' ? null : editing}
          teams={teams ?? []}
          callers={external}
          byId={byId}
          onClose={() => setEditing(null)}
          onSaved={changed}
        />
      )}
    </section>
  );
}
