import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import useSWR from 'swr';
import { Check } from 'lucide-react';
import * as api from '../../api/endpoints';
import type { Caller, CallerColor } from '../../api/endpoints';
import SidePanel from '../SidePanel';
import Button from '../Button';
import { notify } from '../../lib/notify';
import { CALLER_COLORS, CALLER_COLOR_NAME, CALLER_DOT } from '../../lib/callerColors';

const MIN_PASSWORD = 6;

/** Colour swatches as a native radio group: one Tab stop, arrow keys move the pick. */
function ColorPicker({ value, onChange }: { value: CallerColor; onChange: (c: CallerColor) => void }) {
  const name = useId();
  return (
    <fieldset>
      <legend className="form-label mb-1 block">Colour</legend>
      <div className="flex flex-wrap gap-1.5">
        {CALLER_COLORS.map((c) => (
          <label
            key={c}
            title={CALLER_COLOR_NAME[c]}
            className={`flex h-7 w-7 cursor-pointer items-center justify-center rounded-full ${CALLER_DOT[c]} has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-sky-600 dark:has-[:focus-visible]:outline-sky-400 ${
              value === c ? 'ring-2 ring-zinc-700 ring-offset-1 dark:ring-zinc-200 dark:ring-offset-zinc-900' : 'opacity-70 hover:opacity-100'
            }`}
          >
            <input type="radio" name={name} value={c} checked={value === c} onChange={() => onChange(c)} className="sr-only" aria-label={CALLER_COLOR_NAME[c]} />
            {value === c && <Check size={12} className="text-white" aria-hidden />}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Side panel to add an external caller (`caller` null) or edit one: an external caller's name and colour,
 * a platform user's colour only (their name comes from the account).
 */
export default function CallerEditPanel({
  caller, focus, onClose, onSaved,
}: {
  caller: Caller | null;
  /** Field to focus on open (a Team / Slack chip in the table). */
  focus?: 'team' | 'slack';
  onClose: () => void;
  onSaved: () => void;
}) {
  const isUser = caller?.kind === 'user';
  const [name, setName] = useState(caller?.name ?? '');
  const [color, setColor] = useState<CallerColor>(caller?.color ?? CALLER_COLORS[0]);
  const [slackUserId, setSlackUserId] = useState(caller?.slackUserId ?? '');
  const [teamId, setTeamId] = useState(caller?.teamId ?? '');
  const [busy, setBusy] = useState(false);
  const [withLogin, setWithLogin] = useState(false);
  const [password, setPassword] = useState(api.DEFAULT_CALLER_PASSWORD);
  // The "too short" error shows once the user has left the password field, not while they type it.
  const [passwordLeft, setPasswordLeft] = useState(false);
  const passwordId = useId();
  const hintId = `${passwordId}-hint`;
  const errorId = `${passwordId}-error`;
  const pw = password.trim();
  const tooShort = pw.length < MIN_PASSWORD;
  const slackRef = useRef<HTMLInputElement>(null);
  const teamRef = useRef<HTMLSelectElement>(null);
  // After the dialog's own focus-on-open (its effect runs first, as a child).
  useEffect(() => { (focus === 'slack' ? slackRef : focus === 'team' ? teamRef : null)?.current?.focus(); }, [focus]);
  const isExternalEdit = !!caller && !isUser;
  const { data: teams } = useSWR(isExternalEdit ? ['caller-teams'] : null, api.listCallerTeams);
  const trimmed = name.trim();
  const slack = slackUserId.trim();
  const dirty = caller
    ? (!isUser && trimmed !== caller.name) || color !== caller.color
      || (isExternalEdit && (slack !== (caller.slackUserId ?? '') || teamId !== (caller.teamId ?? '')))
    : !!trimmed;
  const valid = isUser || (!!trimmed && (!!caller || !withLogin || !tooShort));

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    try {
      if (!caller) {
        const created = await api.createCaller(withLogin ? { name: trimmed, color, login: true, password: pw } : { name: trimmed, color });
        if (!withLogin) notify.success('Caller added');
        else if (created && 'login' in created) notify.success('Caller added with a desktop app login');
        else notify.info('Caller added. This server cannot create app logins yet.');
      } else {
        await api.updateCaller(caller._id, isUser ? { color } : {
          name: trimmed, color,
          // Only changed fields: an unchanged teamId that is now archived would fail "No such team."
          ...(slack !== (caller.slackUserId ?? '') && { slackUserId: slack }),
          ...(teamId !== (caller.teamId ?? '') && { teamId }),
        });
        notify.success('Caller saved');
      }
      onSaved();
      onClose();
    } catch (err) {
      notify.error(err, caller ? 'Failed to save the caller' : 'Failed to add the caller');
      setBusy(false);
    }
  };

  return (
    <SidePanel
      open
      title={caller ? `Edit ${caller.name}` : 'New external caller'}
      onClose={onClose}
      busy={busy}
      dirty={dirty && !busy}
      footer={(
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
          <Button type="submit" size="sm" form="caller-edit-form" disabled={!valid || !dirty} busy={busy}
            busyLabel={caller ? 'Saving…' : 'Adding…'}>
            {caller ? 'Save' : 'Add caller'}
          </Button>
        </>
      )}
    >
      <form id="caller-edit-form" onSubmit={save} className="space-y-4">
        <div>
          <label htmlFor="caller-edit-name" className="form-label mb-1 block">Name</label>
          <input
            id="caller-edit-name"
            className="input w-full text-sm"
            value={name}
            maxLength={60}
            disabled={isUser}
            autoComplete="off"
            autoFocus={!isUser && !focus}
            aria-describedby={isUser ? 'caller-edit-name-hint' : undefined}
            onChange={(e) => setName(e.target.value)}
          />
          {isUser && <p id="caller-edit-name-hint" className="hint mt-1">The name comes from their account.</p>}
        </div>
        <ColorPicker value={color} onChange={setColor} />
        {!caller && (
          <div className="space-y-2">
            <label className="flex items-center gap-2 text-sm text-strong">
              <input type="checkbox" checked={withLogin} onChange={(e) => setWithLogin(e.target.checked)} />
              Create a desktop app login
            </label>
            {withLogin && (
              <div>
                <label htmlFor={passwordId} className="form-label mb-1 block">Password</label>
                <input
                  id={passwordId}
                  type="text"
                  className="input w-full text-sm"
                  value={password}
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={(passwordLeft && tooShort) || undefined}
                  aria-describedby={passwordLeft && tooShort ? `${hintId} ${errorId}` : hintId}
                  onBlur={() => setPasswordLeft(true)}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <p id={hintId} className="hint mt-1">
                  They sign in with their name and this password, and can change it in Settings.<span> 6 characters or more.</span>
                </p>
                {passwordLeft && tooShort && <p id={errorId} className="mt-1 text-xs text-red-700 dark:text-red-400">Too short: 6 characters or more.</p>}
              </div>
            )}
          </div>
        )}
        {isExternalEdit && (
          <>
            <div>
              <label htmlFor="caller-edit-slack" className="form-label mb-1 block">Slack member ID</label>
              <input
                id="caller-edit-slack"
                ref={slackRef}
                className="input w-full font-mono text-sm"
                value={slackUserId}
                placeholder="U0123ABCD"
                autoComplete="off"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                aria-describedby="caller-edit-slack-hint"
                onChange={(e) => setSlackUserId(e.target.value)}
              />
              <p id="caller-edit-slack-hint" className="hint mt-1">Tags them in their team's post. Profile, then More, then Copy member ID.</p>
            </div>
            <div>
              <label htmlFor="caller-edit-team" className="form-label mb-1 block">Team</label>
              <div className="select-wrapper">
                <select id="caller-edit-team" ref={teamRef} className="select focus-ring w-full pr-8 text-sm" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
                  <option value="">No team</option>
                  {(teams ?? []).filter((t) => !t.archived || t._id === teamId).map((t) => (
                    <option key={t._id} value={t._id}>{t.name}</option>
                  ))}
                </select>
              </div>
            </div>
          </>
        )}
        {!isUser && <p className="hint">Renaming updates the rounds already assigned.</p>}
      </form>
    </SidePanel>
  );
}
