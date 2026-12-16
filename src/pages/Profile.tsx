import { useState, useEffect, useMemo, useRef, type FormEvent } from 'react';
import useSWR from 'swr';
import { useSearchParams } from 'react-router-dom';
import { CheckCircle2, KeyRound, Pencil, Save, Zap } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import { friendlyMessage, notify } from '../lib/notify';
import { formatDate, formatDateTime } from '../lib/dates';
import { useAsyncAction } from '../lib/useAsyncAction';
import { profileUpdateBody } from '../lib/profileUpdate';
import { listTimeZones, normalizeSlackTimezone } from '../lib/slackDigestPrefs';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Select from '../components/Select';
import Tabs from '../components/Tabs';
import { Avatar } from '../components/NameWithAvatar';
import { ErrorState } from '../components/states';
import { SkeletonCard, SkeletonText } from '../components/LoadingSpinner';

interface ProfileData {
  username: string;
  email: string;
  image: string;
  birthday: string;
  phone: string;
}

type PasswordField = 'currentPassword' | 'newPassword' | 'confirmPassword';
type PasswordData = Record<PasswordField, string>;
const PASSWORD_FIELDS: PasswordField[] = ['currentPassword', 'newPassword', 'confirmPassword'];
const EMPTY_PASSWORDS: PasswordData = { currentPassword: '', newPassword: '', confirmPassword: '' };

const ROLE_LABELS: Record<string, string> = {
  staff: 'Staff',
  interview_manager: 'Interview manager',
  admin: 'Admin',
};

/** Shared with Profiles › Shared prompts: one copy of GET /profile. */
const PROFILE_KEY = 'preferences-profile';

const ACCOUNT_TABS = [
  { key: 'profile', label: 'Profile' },
  { key: 'slack', label: 'Slack' },
];
const TAB_KEYS = ACCOUNT_TABS.map((t) => t.key);

/** View mode shows the saved values as text (still focusable and selectable); edit mode shows the fields. */
const VIEW_AS_TEXT = 'read-only:cursor-default read-only:border-transparent read-only:bg-transparent read-only:px-0 read-only:shadow-none dark:read-only:bg-transparent';

/**
 * Read an image file, resize so the longer side <= `maxDim` px, and return
 * a JPEG data URL (quality 0.85). Keeps the profile image small enough to
 * sit in the Mongo doc without per-request bloat (~30-60 KB typical).
 */
async function readResizedDataURL(file: File, maxDim = 256): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Could not decode image'));
      im.src = objectUrl;
    });
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas not supported');
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/jpeg', 0.85);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function toForm(stored: api.ProfileShape): ProfileData {
  return {
    username: stored.username || '',
    email: stored.email || '',
    image: stored.image || '',
    birthday: stored.birthday ? new Date(stored.birthday).toISOString().slice(0, 10) : '',
    phone: stored.phone || '',
  };
}

export default function ProfilePage() {
  const { user, refreshUser } = useAuth();
  const { data, error, isValidating, mutate } = useSWR(PROFILE_KEY, () => api.getProfile());

  // The open tab lives in the URL (?tab=slack), so a link or a reload lands on it.
  const [params, setParams] = useSearchParams();
  const rawTab = params.get('tab') ?? '';
  const tab = TAB_KEYS.includes(rawTab) ? rawTab : 'profile';
  const setTab = (key: string) =>
    setParams((prev) => {
      const next = new URLSearchParams(prev);
      if (key !== 'profile') next.set('tab', key);
      else next.delete('tab');
      return next;
    }, { replace: true });

  const [isEditing, setIsEditing] = useState(false);
  const [formData, setFormData] = useState<ProfileData>(() => (data ? toForm(data.user) : toForm({} as api.ProfileShape)));
  const [originalData, setOriginalData] = useState<ProfileData>(formData);
  const [profileErrors, setProfileErrors] = useState<Partial<Record<'username' | 'email', string>>>({});
  const usernameRef = useRef<HTMLInputElement>(null);
  const editButtonRef = useRef<HTMLButtonElement>(null);
  const passwordButtonRef = useRef<HTMLButtonElement>(null);

  const [isChangingPassword, setIsChangingPassword] = useState(false);
  const [passwordData, setPasswordData] = useState<PasswordData>(EMPTY_PASSWORDS);
  const [passwordErrors, setPasswordErrors] = useState<Partial<Record<PasswordField, string>>>({});
  const [passwordFormError, setPasswordFormError] = useState('');

  // The form follows the stored profile while it isn't being edited (first load, Retry, a refresh).
  useEffect(() => {
    if (!data || isEditing) return;
    const next = toForm(data.user);
    setFormData(next);
    setOriginalData(next);
  }, [data, isEditing]);

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({ ...prev, [name]: value }));
    if (name === 'username' || name === 'email') setProfileErrors((prev) => ({ ...prev, [name]: undefined }));
  };

  const handlePasswordChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setPasswordData((prev) => ({ ...prev, [name]: value }));
    setPasswordErrors((prev) => ({ ...prev, [name]: undefined }));
    setPasswordFormError('');
  };

  // Saving the profile and changing the password are separate requests with separate busy states.
  const saveProfile = useAsyncAction(
    async () => {
      const res = await api.updateProfile(profileUpdateBody(formData, originalData));
      // The cache takes the saved values first, so leaving edit mode never shows the old ones for a moment.
      await mutate((d) => (d ? { user: { ...d.user, ...res.user } } : d), { revalidate: false });
      setIsEditing(false);
      // Push the new image/username into the auth context so subscribers (Topbar avatar, etc.) re-render.
      await refreshUser();
      void mutate();
    },
    {
      success: 'Profile updated',
      error: "Couldn't update your profile",
      onSuccess: () => requestAnimationFrame(() => editButtonRef.current?.focus()),
    },
  );

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs: Partial<Record<'username' | 'email', string>> = {};
    if (!formData.username.trim()) errs.username = 'Enter a username.';
    if (!formData.email.trim()) errs.email = 'Enter your email address.';
    else if (!/^[^\s@]+@[^\s@]+$/.test(formData.email.trim())) errs.email = 'Enter a valid email address, like you@company.com.';
    setProfileErrors(errs);
    const first = (['username', 'email'] as const).find((f) => errs[f]);
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    void saveProfile.run();
  };

  const changePassword = useAsyncAction(
    () => api.changePassword({ currentPassword: passwordData.currentPassword, newPassword: passwordData.newPassword }),
    {
      success: 'Password changed',
      // Shown under the form (it stays open), not as a toast as well.
      error: false,
      onSuccess: () => {
        setPasswordData(EMPTY_PASSWORDS);
        setIsChangingPassword(false);
        requestAnimationFrame(() => passwordButtonRef.current?.focus());
      },
      onError: (err) => setPasswordFormError(friendlyMessage(err, "Couldn't change your password. Try again.")),
    },
  );

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    const { currentPassword, newPassword, confirmPassword } = passwordData;
    const errs: Partial<Record<PasswordField, string>> = {};
    if (!currentPassword) errs.currentPassword = 'Enter your current password.';
    if (newPassword.length < 8) errs.newPassword = 'Use at least 8 characters.';
    else if (new TextEncoder().encode(newPassword).length > 72) errs.newPassword = 'Use at most 72 bytes (fewer characters with accents or emoji).';
    if (!confirmPassword) errs.confirmPassword = 'Enter the new password again.';
    else if (newPassword && confirmPassword !== newPassword) errs.confirmPassword = "The new passwords don't match.";
    setPasswordErrors(errs);
    setPasswordFormError('');
    // Errors show under their fields; focus goes to the first one so it is read out.
    const first = PASSWORD_FIELDS.find((f) => errs[f]);
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    void changePassword.run();
  };

  const startEditing = () => {
    setIsEditing(true);
    requestAnimationFrame(() => usernameRef.current?.focus());
  };

  const handleCancel = () => {
    setFormData(originalData);
    setProfileErrors({});
    setIsEditing(false);
    requestAnimationFrame(() => editButtonRef.current?.focus());
  };

  const handlePasswordCancel = () => {
    setPasswordData(EMPTY_PASSWORDS);
    setPasswordErrors({});
    setPasswordFormError('');
    setIsChangingPassword(false);
    requestAnimationFrame(() => passwordButtonRef.current?.focus());
  };

  const startChangingPassword = () => {
    setIsChangingPassword(true); // the form mounts with focus on Current password (autoFocus)
  };

  const hasChanges = JSON.stringify(formData) !== JSON.stringify(originalData);
  const isActive = data?.user.isActive !== false;

  /** Props tying a field to the error under it (listed only while there is one). */
  const fieldError = (id: string, message: string | undefined, describedBy?: string) => ({
    'aria-invalid': message ? true : undefined,
    'aria-describedby': [message ? `${id}-error` : '', describedBy ?? ''].filter(Boolean).join(' ') || undefined,
  });
  const errorText = (id: string, message: string | undefined) => (message
    ? <p id={`${id}-error`} className="text-xs text-red-700 dark:text-red-400">{message}</p>
    : null);

  const avatar = (
    <Avatar
      name={formData.username || user?.name}
      imageUrl={formData.image}
      size="xl"
      alt="Your profile photo"
      className="border-4 border-zinc-200 shadow-lg dark:border-zinc-700"
    />
  );

  return (
    <div className="space-y-6">
      <PageHeader title="Account settings" />

      <Tabs tabs={ACCOUNT_TABS} value={tab} onChange={setTab} ariaLabel="Account settings sections">
        {/* The panels stay mounted (hidden), so an unsaved edit survives switching tabs. */}
        <div className="space-y-6" hidden={tab !== 'profile'}>
          {!data && error ? (
            <ErrorState title="Couldn't load your account" error={error} onRetry={() => void mutate()} retrying={isValidating} />
          ) : !data ? (
            <div className="card">
              <p role="status" className="sr-only">Loading your account…</p>
              <div className="flex flex-col gap-8 lg:flex-row" aria-hidden="true">
                <div className="skeleton h-32 w-32 shrink-0 animate-pulse rounded-full" />
                <div className="flex-1 space-y-4">
                  <SkeletonText lines={2} />
                  <SkeletonCard className="h-24" />
                </div>
              </div>
            </div>
          ) : (
            <div className="card">
              <h2 className="sr-only">Profile details</h2>
              <div className="flex flex-col lg:flex-row gap-8">
                <div className="flex flex-col items-center lg:items-start">
                  {isEditing ? (
                    // In edit mode the photo is also a way to pick a new one (the file field below stays the keyboard way).
                    <label htmlFor="imageFile" className="group relative block cursor-pointer rounded-full" title="Choose a new photo">
                      {avatar}
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 flex items-center justify-center rounded-full bg-zinc-950/50 opacity-0 transition-opacity duration-150 group-hover:opacity-100"
                      >
                        <Pencil className="h-6 w-6 text-white" />
                      </span>
                    </label>
                  ) : avatar}
                </div>

                <div className="field-columns min-w-0 flex-1">
                  <form onSubmit={handleSubmit} className="space-y-6" noValidate aria-label="Profile details">
                    <div className="field-grid">
                      <div className="form-group">
                        <label htmlFor="username" className="form-label block">Username</label>
                        <input
                          ref={usernameRef}
                          id="username"
                          name="username"
                          type="text"
                          value={formData.username}
                          onChange={handleInputChange}
                          className={`input focus-ring ${VIEW_AS_TEXT}`}
                          placeholder="Enter your username"
                          autoComplete="username"
                          autoCapitalize="none"
                          autoCorrect="off"
                          spellCheck={false}
                          readOnly={!isEditing}
                          aria-required={isEditing || undefined}
                          {...fieldError('username', profileErrors.username)}
                        />
                        {errorText('username', profileErrors.username)}
                      </div>

                      <div className="form-group">
                        <label htmlFor="email" className="form-label block">Email</label>
                        <input
                          id="email"
                          name="email"
                          type="email"
                          value={formData.email}
                          onChange={handleInputChange}
                          className={`input focus-ring ${VIEW_AS_TEXT}`}
                          placeholder="Enter your email address"
                          autoComplete="email"
                          spellCheck={false}
                          readOnly={!isEditing}
                          aria-required={isEditing || undefined}
                          {...fieldError('email', profileErrors.email)}
                        />
                        {errorText('email', profileErrors.email)}
                      </div>

                      <div className="form-group">
                        <label htmlFor="phone" className="form-label block">Phone</label>
                        <input
                          id="phone"
                          name="phone"
                          type="tel"
                          value={formData.phone}
                          onChange={handleInputChange}
                          className={`input focus-ring ${VIEW_AS_TEXT}`}
                          placeholder={isEditing ? 'Enter your phone number' : 'Not set'}
                          autoComplete="tel"
                          readOnly={!isEditing}
                        />
                      </div>

                      <div className="form-group">
                        <label htmlFor="birthday" className="form-label block">Birthday</label>
                        <input
                          id="birthday"
                          name="birthday"
                          type={isEditing || formData.birthday ? 'date' : 'text'}
                          value={formData.birthday}
                          onChange={handleInputChange}
                          className={`input focus-ring ${VIEW_AS_TEXT}`}
                          placeholder="Not set"
                          autoComplete="bday"
                          readOnly={!isEditing}
                        />
                      </div>
                    </div>

                    {isEditing && (
                      <div className="field-grid">
                        <div className="form-group">
                          <label htmlFor="imageFile" className="form-label block">Profile photo</label>
                          <input
                            id="imageFile"
                            type="file"
                            accept="image/*"
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file) return;
                              if (!file.type.startsWith('image/')) {
                                notify.error('Pick an image file');
                                return;
                              }
                              try {
                                const dataUrl = await readResizedDataURL(file, 256);
                                setFormData((prev) => ({ ...prev, image: dataUrl }));
                              } catch (err) {
                                notify.error(err, "Couldn't read the image");
                              }
                            }}
                            className="block w-full text-xs text-muted file:mr-3 file:cursor-pointer file:rounded-xl file:border-0 file:bg-primary file:px-3 file:py-1.5 file:font-medium file:text-white hover:file:bg-primary-dark dark:file:bg-zinc-100 dark:file:text-zinc-900"
                          />
                        </div>

                        <div className="form-group">
                          <label htmlFor="image" className="form-label block">Or paste a link to a picture</label>
                          <input
                            id="image"
                            name="image"
                            type="url"
                            inputMode="url"
                            autoComplete="photo"
                            value={formData.image.startsWith('data:') ? '' : formData.image}
                            onChange={handleInputChange}
                            className="input focus-ring"
                            placeholder="https://example.com/image.jpg"
                          />
                        </div>
                      </div>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3">
                      {!isEditing ? (
                        <Button ref={editButtonRef} onClick={startEditing} icon={<Pencil className="h-4 w-4" aria-hidden />}>
                          Edit profile
                        </Button>
                      ) : (
                        <>
                          <Button variant="outline" onClick={handleCancel} disabled={saveProfile.pending}>
                            Cancel
                          </Button>
                          <Button type="submit" disabled={!hasChanges} busy={saveProfile.pending} busyLabel="Saving…" icon={<Save className="h-4 w-4" aria-hidden />}>
                            Save changes
                          </Button>
                        </>
                      )}
                    </div>
                  </form>
                </div>
              </div>
            </div>
          )}

          <div className="card">
            <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
              <div>
                <h2 className="card-title">Change password</h2>
                <p className="text-sm text-muted">Pick a new password for signing in.</p>
              </div>
              {!isChangingPassword && (
                <Button ref={passwordButtonRef} variant="outline" onClick={startChangingPassword} icon={<KeyRound className="h-4 w-4" aria-hidden />}>
                  Change password
                </Button>
              )}
            </div>

            {isChangingPassword && (
              <form onSubmit={handlePasswordSubmit} className="field-columns space-y-6" noValidate aria-label="Change password">
                {/* Lets the browser's password manager know whose password changes (Modern Web Guidance
                    `autofill-sign-up-form`). */}
                <input type="text" name="username" autoComplete="username" value={formData.username || user?.name || ''} readOnly hidden />
                <div className="field-grid-3">
                  <div className="form-group">
                    <label htmlFor="currentPassword" className="form-label block">Current password</label>
                    <input
                      id="currentPassword"
                      name="currentPassword"
                      // Only mounted when the person opens the form, so focus lands here at once (not a frame later,
                      // where it could pull focus off a field a fast submit had just moved it to).
                      autoFocus
                      type="password"
                      value={passwordData.currentPassword}
                      onChange={handlePasswordChange}
                      className="input focus-ring"
                      placeholder="Enter your current password"
                      autoComplete="current-password"
                      aria-required
                      {...fieldError('currentPassword', passwordErrors.currentPassword)}
                    />
                    {errorText('currentPassword', passwordErrors.currentPassword)}
                  </div>

                  <div className="form-group">
                    <label htmlFor="newPassword" className="form-label block">New password</label>
                    <input
                      id="newPassword"
                      name="newPassword"
                      type="password"
                      value={passwordData.newPassword}
                      onChange={handlePasswordChange}
                      className="input focus-ring"
                      placeholder="Enter your new password"
                      autoComplete="new-password"
                      aria-required
                      {...fieldError('newPassword', passwordErrors.newPassword, 'newPassword-hint')}
                    />
                    <p id="newPassword-hint" className="hint">At least 8 characters.</p>
                    {errorText('newPassword', passwordErrors.newPassword)}
                  </div>

                  <div className="form-group">
                    <label htmlFor="confirmPassword" className="form-label block">Confirm new password</label>
                    <input
                      id="confirmPassword"
                      name="confirmPassword"
                      type="password"
                      value={passwordData.confirmPassword}
                      onChange={handlePasswordChange}
                      className="input focus-ring"
                      placeholder="Enter the new password again"
                      autoComplete="new-password"
                      aria-required
                      {...fieldError('confirmPassword', passwordErrors.confirmPassword)}
                    />
                    {errorText('confirmPassword', passwordErrors.confirmPassword)}
                  </div>
                </div>

                {passwordFormError && (
                  <p role="alert" className="alert-error break-words">{passwordFormError}</p>
                )}
                <div className="flex flex-col sm:flex-row gap-3">
                  <Button variant="outline" onClick={handlePasswordCancel} disabled={changePassword.pending}>
                    Cancel
                  </Button>
                  <Button type="submit" busy={changePassword.pending} busyLabel="Changing password…" icon={<KeyRound className="h-4 w-4" aria-hidden />}>
                    Change password
                  </Button>
                </div>
              </form>
            )}
          </div>

          <div className="card field-columns">
            <h2 className="card-title mb-4">Account information</h2>
            <dl className="field-grid">
              <div className="space-y-1">
                <dt className="text-sm font-medium text-muted">Role</dt>
                <dd className="text-strong">{user?.role ? ROLE_LABELS[user.role] ?? user.role : '—'}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-sm font-medium text-muted">Member since</dt>
                <dd className="text-strong">{formatDate(user?.createdAt)}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-sm font-medium text-muted">Last sign-in</dt>
                <dd className="text-strong">{formatDateTime(user?.lastLoginAt)}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-sm font-medium text-muted">Status</dt>
                <dd>
                  {isActive ? (
                    <span className="badge-success">Active</span>
                  ) : (
                    <span className="badge-warning">Pending approval</span>
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </div>
        <div hidden={tab !== 'slack'}>
          <SlackAlertsCard />
        </div>
      </Tabs>
    </div>
  );
}

function SlackAlertsCard() {
  const { data, error, isValidating, mutate } = useSWR('profile-slack', () => api.getSlackStatus());
  const [memberId, setMemberId] = useState('');
  const [timezone, setTimezone] = useState('America/New_York');
  const [loaded, setLoaded] = useState(false);
  const timeZones = useMemo(() => listTimeZones(), []);

  useEffect(() => {
    if (data && !loaded) {
      setMemberId(data.slackUserId ?? '');
      setTimezone(normalizeSlackTimezone(data.slackTimezone));
      setLoaded(true);
    }
  }, [data, loaded]);

  // Save and Clear are separate requests, each with its own busy button; one at a time.
  const saveMemberId = useAsyncAction(
    async (value: string | null) => {
      const next = await api.updateSlackPrefs({ slackUserId: value });
      setMemberId(next.slackUserId ?? '');
      await mutate(next, { revalidate: false });
      return next;
    },
    {
      success: (next) => (next.slackUserId ? 'Slack member ID saved' : 'Slack member ID removed'),
      error: "Couldn't save your Slack member ID",
    },
  );
  const [clearing, setClearing] = useState(false);

  const savePrefs = useAsyncAction(
    async () => {
      await api.updateSlackPrefs({ slackTimezone: timezone });
      await mutate();
    },
    { success: 'Time zone saved', error: "Couldn't save the time zone" },
  );

  const testDm = useAsyncAction(() => api.testSlackDm(), {
    success: 'Test message sent. Check Slack.',
    error: "Couldn't send the test message. Open a chat with the bot once, then try again.",
  });

  const saved = (data?.slackUserId ?? '').trim();
  const connected = !!saved;
  const botReady = !!data?.slackBotConfigured;
  const zoneOptions = data?.slackTimezones?.length ? data.slackTimezones : timeZones;
  const dirty = memberId.trim().toUpperCase() !== saved;
  const zoneChanged = !!data && timezone !== normalizeSlackTimezone(data.slackTimezone);

  return (
    <div className="card">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="card-title">Slack</h2>
          <p className="text-sm text-muted">
            Your Slack member ID lets the bot tag you in #caller interview threads and the daily caller
            interviews list.
          </p>
        </div>
        {data && (connected ? (
          <span className="badge-success gap-1">
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
            Linked
          </span>
        ) : (
          <span className="badge-neutral">Not linked</span>
        ))}
      </div>

      {!data && error ? (
        <ErrorState compact title="Couldn't load your Slack settings" error={error} onRetry={() => void mutate()} retrying={isValidating} />
      ) : !data ? (
        // Shaped like the settings below, so nothing moves when they arrive.
        <div>
          <p role="status" className="sr-only">Loading your Slack settings…</p>
          <div aria-hidden="true" className="space-y-3 sm:max-w-xl">
            <SkeletonText lines={1} className="max-w-[8rem]" />
            <div className="skeleton h-10 animate-pulse" />
            <SkeletonText lines={1} className="max-w-xs" />
            <div className="skeleton mt-6 h-24 animate-pulse" />
          </div>
        </div>
      ) : (
        <div className="field-columns">
          <div className="split">
            <form
              className="form-group mb-0 min-w-0"
              aria-label="Slack member ID"
              onSubmit={(e) => {
                e.preventDefault();
                void saveMemberId.run(memberId.trim() || null);
              }}
            >
              <label className="form-label block" htmlFor="slackMemberId">
                Slack member ID
              </label>
              <div className="flex flex-wrap gap-2">
                <input
                  id="slackMemberId"
                  value={memberId}
                  onChange={(e) => setMemberId(e.target.value)}
                  placeholder="U04ABC12345"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  aria-describedby="slackMemberId-hint"
                  className="input focus-ring min-w-0 flex-1 font-mono uppercase"
                />
                <Button
                  type="submit"
                  disabled={!dirty || clearing}
                  busy={saveMemberId.pending && !clearing}
                  busyLabel="Saving…"
                  icon={<Save className="h-4 w-4" aria-hidden />}
                >
                  Save
                </Button>
                {connected && (
                  <Button
                    variant="outline"
                    disabled={saveMemberId.pending && !clearing}
                    busy={clearing}
                    busyLabel="Clearing…"
                    onClick={async () => {
                      setClearing(true);
                      try {
                        await saveMemberId.run(null);
                      } finally {
                        setClearing(false);
                      }
                    }}
                  >
                    Clear
                  </Button>
                )}
              </div>
              <p id="slackMemberId-hint" className="text-xs text-muted">
                In Slack: click your profile picture → <strong>Profile</strong> → <strong>⋮</strong> →{' '}
                <strong>Copy member ID</strong>.
              </p>
            </form>

            <div className="space-y-5">
              <div className="sm:max-w-xs">
                <Select
                  id="slackTimezone"
                  label="Time zone"
                  value={timezone}
                  onChange={setTimezone}
                  options={zoneOptions}
                  ariaDescribedBy="slackTimezone-hint"
                />
                <p id="slackTimezone-hint" className="mt-1.5 text-xs text-muted">
                  Sets your local day for in-app alerts and daily limits. Offsets include daylight time for that city
                  (UTC−12 through UTC+14).
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <Button
                  variant="outline"
                  disabled={!zoneChanged}
                  busy={savePrefs.pending}
                  busyLabel="Saving…"
                  onClick={() => void savePrefs.run()}
                  icon={<Save className="h-4 w-4" aria-hidden />}
                >
                  Save time zone
                </Button>
                {connected && (
                  <Button
                    variant="outline"
                    disabled={!botReady}
                    busy={testDm.pending}
                    busyLabel="Sending…"
                    onClick={() => void testDm.run()}
                    aria-describedby={botReady ? undefined : 'slack-bot-note'}
                    icon={<Zap className="h-4 w-4" aria-hidden />}
                  >
                    Send test DM
                  </Button>
                )}
                {connected && !botReady && (
                  <p id="slack-bot-note" className="text-xs text-muted">The Slack bot isn't set up yet, so test messages can't be sent.</p>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
