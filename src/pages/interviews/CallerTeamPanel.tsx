import { useMemo, useState, type FormEvent } from 'react';
import { Check } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { Caller, CallerTeam } from '../../api/endpoints';
import SidePanel from '../../components/SidePanel';
import Button from '../../components/Button';
import { useConfirmDialog } from '../../components/useConfirmDialog';
import { notify } from '../../lib/notify';

/** Timezones a caller team's Slack posts can use: IANA key → short label. */
export const TEAM_TIMEZONES: Record<string, string> = {
  'America/Los_Angeles': 'PT',
  'America/Denver': 'MT',
  'America/Chicago': 'CT',
  'America/New_York': 'ET',
  UTC: 'UTC',
};

/** Slack ids are codes, not words: no autocorrect, capitals, no spell check. */
const ID_FIELD = { autoComplete: 'off', autoCapitalize: 'characters', autoCorrect: 'off', spellCheck: false } as const;

/**
 * Slide-over to create (`team` null) or edit a caller team: name, manager, members, Slack channels, daily time.
 * Saving writes the team first, then moves each caller whose membership changed (a caller's team lives on the caller).
 */
export default function CallerTeamPanel({
  team, teams, callers, byId, onClose, onSaved,
}: {
  team: CallerTeam | null;
  /** All teams: a caller on an archived team counts as individual. */
  teams: CallerTeam[];
  /** Non-archived external callers. */
  callers: Caller[];
  byId: Map<string, Caller>;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [name, setName] = useState(team?.name ?? '');
  const [managerCallerId, setManager] = useState(team?.managerCallerId ?? '');
  const [channelId, setChannel] = useState(team?.channelId ?? '');
  const [reminderChannelId, setReminder] = useState(team?.reminderChannelId ?? '');
  const [dailyTime, setTime] = useState(team?.dailyTime ?? '06:00');
  const [timezone, setTimezone] = useState(team?.timezone ?? 'America/Chicago');
  const initialMembers = useMemo(
    () => new Set(team ? callers.filter((c) => c.teamId === team._id).map((c) => c._id) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );
  const [members, setMembers] = useState<Set<string>>(initialMembers);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirmDialog();
  const teamName = (c: Caller) => c.teamName || 'another team';
  const savedManager = team && !callers.some((c) => c._id === team.managerCallerId) ? byId.get(team.managerCallerId) : undefined;
  const valid = !!name.trim();
  const activeTeamIds = new Set(teams.filter((t) => !t.archived).map((t) => t._id));
  const dirty = name !== (team?.name ?? '') || managerCallerId !== (team?.managerCallerId ?? '')
    || channelId !== (team?.channelId ?? '') || reminderChannelId !== (team?.reminderChannelId ?? '')
    || dailyTime !== (team?.dailyTime ?? '06:00') || timezone !== (team?.timezone ?? 'America/Chicago')
    || members.size !== initialMembers.size || [...members].some((id) => !initialMembers.has(id));

  const toggle = (id: string) => setMembers((prev) => {
    const next = new Set(prev);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    let saved: CallerTeam;
    try {
      const body = { name: name.trim(), managerCallerId, channelId: channelId.trim(), reminderChannelId: reminderChannelId.trim(), dailyTime, timezone };
      saved = team ? await api.updateCallerTeam(team._id, body) : await api.createCallerTeam(body);
    } catch (err) {
      notify.error(err, team ? 'Failed to save the team' : 'Failed to create the team');
      setBusy(false);
      return;
    }
    // Sequential: the server moves a caller out of their old team as part of each update.
    let failed = 0;
    for (const c of callers) {
      const inTeam = c.teamId === saved._id;
      if (members.has(c._id) === inTeam) continue;
      try {
        await api.updateCaller(c._id, { teamId: members.has(c._id) ? saved._id : '' });
      } catch (err) {
        failed += 1;
        notify.error(err, `Failed to update ${c.name}`);
      }
    }
    if (failed === 0) notify.success(team ? 'Team saved' : 'Team created');
    onSaved();
    onClose();
  };

  /** Archiving takes every member out of the team: ask, and keep the question busy until it is done. */
  const archive = async () => {
    if (!team) return;
    const archived = await confirm({
      title: `Archive ${team.name}?`,
      body: 'Its callers become individual callers. Its Slack posts and daily lists stop.',
      confirmLabel: 'Archive team',
      action: () => api.updateCallerTeam(team._id, { archived: true }),
    });
    if (!archived) return;
    notify.success('Team archived');
    onSaved();
    onClose();
  };

  const label = 'form-label mb-1 block';
  return (
    <SidePanel
      open
      title={team ? `Edit ${team.name}` : 'New caller team'}
      onClose={onClose}
      // Closing mid-save would drop the result; the panel closes itself when done.
      busy={busy}
      dirty={dirty && !busy}
      footer={(
        <>
          {team && (
            <Button variant="outline" size="sm" className="mr-auto text-red-700 dark:text-red-400" onClick={() => void archive()} disabled={busy}>
              Archive team
            </Button>
          )}
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" size="sm" form="caller-team-form" disabled={!valid} busy={busy} busyLabel={team ? 'Saving…' : 'Creating…'}>
            {team ? 'Save' : 'Create team'}
          </Button>
        </>
      )}
    >
      <form id="caller-team-form" onSubmit={save} className="space-y-4">
        <div>
          <label htmlFor="team-name" className={label}>Team name</label>
          <input id="team-name" className="input w-full text-sm" value={name} maxLength={60} autoFocus autoComplete="off"
            aria-required onChange={(e) => setName(e.target.value)} />
        </div>
        <div>
          <label htmlFor="team-manager" className={label}>Manager</label>
          <div className="select-wrapper">
            <select id="team-manager" className="select focus-ring w-full pr-8 text-sm" value={managerCallerId} onChange={(e) => setManager(e.target.value)}
              aria-describedby="team-manager-hint">
              <option value="">Pick an external caller</option>
              {savedManager && <option value={savedManager._id}>{savedManager.name}</option>}
              {callers.map((c) => <option key={c._id} value={c._id}>{c.name}</option>)}
            </select>
          </div>
          <p id="team-manager-hint" className="hint mt-1">Tagged on every team post and reminder.</p>
        </div>
        <fieldset>
          <legend className={label}>Members</legend>
          <div className="divide-y divide-zinc-200 overflow-hidden rounded-lg border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {callers.length === 0 && <p className="px-3 py-2 text-sm text-muted">No external callers yet.</p>}
            {callers.map((c) => {
              const other = c.teamId && c.teamId !== team?._id && activeTeamIds.has(c.teamId);
              return (
                <label key={c._id} className="flex cursor-pointer items-center gap-2.5 px-3 py-2 text-sm">
                  <input type="checkbox" checked={members.has(c._id)} onChange={() => toggle(c._id)} />
                  <span className="min-w-0 break-words">{c.name}</span>
                  <span className="ml-auto shrink-0">
                    {other ? <span className="badge badge-neutral">in {teamName(c)}</span>
                      : c.slackUserId ? <span className="badge badge-success gap-1"><Check size={12} aria-hidden />Slack</span>
                      : <span className="badge badge-warning">no Slack ID</span>}
                  </span>
                </label>
              );
            })}
          </div>
          <p className="hint mt-1">A caller can be in one team. Moving one here takes them out of their other team.</p>
        </fieldset>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="team-channel" className={label}>Team channel ID</label>
            <input id="team-channel" className="input w-full font-mono text-sm" value={channelId} placeholder="C0123ABCD" {...ID_FIELD}
              onChange={(e) => setChannel(e.target.value)} />
          </div>
          <div>
            <label htmlFor="team-reminder" className={label}>Reminder channel ID</label>
            <input id="team-reminder" className="input w-full font-mono text-sm" value={reminderChannelId} placeholder="C0123ABCD" {...ID_FIELD}
              onChange={(e) => setReminder(e.target.value)} />
          </div>
        </div>
        <p className="hint -mt-2">In Slack: open the channel, then its name, About, Channel ID. Invite the bot to both.</p>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="team-tz" className={label}>Slack post timezone</label>
            <div className="select-wrapper">
              <select id="team-tz" className="select focus-ring w-full pr-8 text-sm" value={timezone} onChange={(e) => setTimezone(e.target.value)}>
                {Object.entries(TEAM_TIMEZONES).map(([tz, short]) => <option key={tz} value={tz}>{short} · {tz}</option>)}
                {!(timezone in TEAM_TIMEZONES) && <option value={timezone}>{timezone}</option>}
              </select>
            </div>
          </div>
          <div>
            <label htmlFor="team-time" className={label}>Daily list at ({TEAM_TIMEZONES[timezone] ?? timezone})</label>
            <input id="team-time" type="time" step={300} className="input w-full text-sm" value={dailyTime} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <p className="hint -mt-2">Times in the team's posts, daily list and reminders use this timezone.</p>
      </form>
      {confirmDialog}
    </SidePanel>
  );
}
