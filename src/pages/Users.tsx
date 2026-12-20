import useSWR from 'swr';
import { useId, useMemo, useRef, useState, type FormEvent } from 'react';
import Modal from '../components/Modal';
import Select from '../components/Select';
import { Pencil, Trash2, Plus, Users as UsersIcon, UserCheck, UserX, Shield, Check, CalendarCheck } from 'lucide-react';
import * as api from '../api/endpoints';
import { friendlyMessage, notify } from '../lib/notify';
import { formatDate } from '../lib/dates';
import { useAsyncAction } from '../lib/useAsyncAction';
import { useAuth } from '../auth/useAuth';
import PageHeader from '../components/PageHeader';
import Button from '../components/Button';
import Spinner from '../components/Spinner';
import NameWithAvatar from '../components/NameWithAvatar';
import { EmptyState, TableStateRow } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import { useModalDiscardGuard } from '../components/useModalDiscardGuard';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import SearchFilter from '../components/filters/SearchFilter';
import Pagination from '../components/Pagination';
import { useUrlFilters } from '../lib/useUrlFilters';
import {
  USER_CLEAR_KEYS, USER_ROLE_FILTER_OPTIONS, USER_ROLE_OPTIONS, USER_STATUS_OPTIONS, USER_URL_DEFAULTS,
  parseUserValues, userCanClear, userListParams, type UserKey,
} from '../lib/userFilters';

interface User {
  _id: string;
  name?: string;
  email: string;
  role: string;
  phone?: string;
  birthday?: string;
  image?: string;
  createdAt?: string;
  updatedAt?: string;
  isActive?: boolean;
  /** May use the job scraper's Run now / Cancel run without being an admin. */
  canRunScraper?: boolean;
  canLeadReview?: boolean;
  /** Slack member ID (U…), typed in by the user on Profile → Slack. */
  slackUserId?: string | null;
}

type UserForm = {
  name: string;
  email: string;
  role: string;
  phone: string;
  birthday: string;
  slackUserId: string;
  canRunScraper: boolean;
  canLeadReview: boolean;
  /** New users only: the temporary password the person signs in with. */
  password: string;
};

const EMPTY_FORM: UserForm = { name: '', email: '', role: 'staff', phone: '', birthday: '', slackUserId: '', canRunScraper: false, canLeadReview: false, password: '' };
const COLUMNS = 6;

const ROLE_OPTIONS = USER_ROLE_OPTIONS;
const roleLabel = (role: string) => ROLE_OPTIONS.find((o) => o.value === role)?.label ?? role;

/** Elevated roles (admin, interview manager) in the accent colour, staff neutral; the icon and the word tell them
 *  apart (never colour alone). */
function RoleBadge({ role }: { role: string }) {
  const icon = role === 'admin' ? <Shield className="h-3.5 w-3.5" aria-hidden />
    : role === 'interview_manager' ? <CalendarCheck className="h-3.5 w-3.5" aria-hidden />
      : <UsersIcon className="h-3.5 w-3.5" aria-hidden />;
  return (
    <span className={`${role === 'admin' || role === 'interview_manager' ? 'badge-info' : 'badge-neutral'} gap-1`}>
      {icon}
      {roleLabel(role)}
    </span>
  );
}

const displayName = (u: User) => u.name || u.email;

type FormField = 'name' | 'email' | 'password';
const FORM_FIELDS: FormField[] = ['name', 'email', 'password'];
const FIELD_IDS: Record<FormField, string> = { name: 'user-name', email: 'user-email', password: 'user-password' };

/** Same rules as the sign-up page; email only matters for a new user (an existing email is read-only), the password
 *  for a new user or a reset. */
function validate(form: UserForm, isNew: boolean): Partial<Record<FormField, string>> {
  const errs: Partial<Record<FormField, string>> = {};
  if (!form.name.trim()) errs.name = 'Enter a full name.';
  if (isNew) {
    if (!form.email.trim()) errs.email = 'Enter an email address.';
    else if (!/^[^\s@]+@[^\s@]+$/.test(form.email.trim())) errs.email = 'Enter a valid email address, like name@company.com.';
    if (!form.password) errs.password = 'Enter a temporary password.';
  }
  // New users need one; an edit only checks a reset the admin typed.
  if (form.password) {
    if (form.password.length < 8) errs.password = 'Use at least 8 characters.';
    else if (new TextEncoder().encode(form.password).length > 72) errs.password = 'Use at most 72 bytes (fewer characters with accents or emoji).';
  }
  return errs;
}

function FieldError({ field, message }: { field: FormField; message?: string }) {
  if (!message) return null;
  return <p id={`${FIELD_IDS[field]}-error`} className="mt-1 text-xs font-medium text-red-700 dark:text-red-400">{message}</p>;
}

/** aria-invalid + aria-describedby for a field, keeping its hint (if any) linked. */
const fieldAria = (field: FormField, message: string | undefined, hintId?: string) => ({
  'aria-invalid': message ? true : undefined,
  'aria-describedby': [hintId, message ? `${FIELD_IDS[field]}-error` : undefined].filter(Boolean).join(' ') || undefined,
});

export default function UsersPage() {
  const filterId = useId();
  const formId = useId();
  const [urlValues, patchUrl] = useUrlFilters(USER_URL_DEFAULTS);
  const filters = useMemo(() => parseUserValues(urlValues), [urlValues]);
  const canClear = userCanClear(filters);
  const [confirm, confirmDialog] = useConfirmDialog();
  const { user: me } = useAuth();

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FormField, string>>>({});
  const [form, setForm] = useState<UserForm>(EMPTY_FORM);
  const opened = useRef(JSON.stringify(EMPTY_FORM)); // what the dialog opened with: anything else is typed work
  const nameRef = useRef<HTMLInputElement>(null);

  const listParams = userListParams(filters);
  const listKey = JSON.stringify(listParams);
  // A page or filter change keeps the rows on screen (dimmed, busy) until the next ones arrive; each answer carries
  // the request it answers, so the page can tell the current rows from the previous ones.
  const { data, error: listError, isLoading, isValidating, mutate } = useSWR(
    ['users', listKey] as const,
    async () => ({ ...(await api.listUsers(listParams)), forKey: listKey }),
    { keepPreviousData: true },
  );
  const listCurrent = data?.forKey === listKey;
  const firstLoad = !data && !listError;
  const refreshing = !!data && isLoading;
  const showListError = !!listError && !listCurrent;

  // The form is filled when the dialog opens (never from the previous user), and empty for a new user.
  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_FORM);
    opened.current = JSON.stringify(EMPTY_FORM);
    setError('');
    setFieldErrors({});
    setOpen(true);
  };
  const openEdit = (user: User) => {
    const values: UserForm = {
      name: user.name || '',
      email: user.email || '',
      role: user.role || 'staff',
      phone: user.phone || '',
      birthday: user.birthday ? new Date(user.birthday).toISOString().slice(0, 10) : '',
      slackUserId: user.slackUserId || '',
      canRunScraper: !!user.canRunScraper,
      canLeadReview: !!user.canLeadReview,
      password: '',
    };
    setEditing(user);
    setForm(values);
    opened.current = JSON.stringify(values);
    setError('');
    setFieldErrors({});
    setOpen(true);
  };

  const save = useAsyncAction(
    async () => {
      if (editing) {
        // A blank password field leaves it unchanged; a typed one resets it.
        const { password, ...fields } = form;
        await api.updateUser(editing._id, {
          ...fields,
          slackUserId: fields.slackUserId.trim() || null,
          ...(password ? { password } : {}),
        });
      } else {
        const { slackUserId: _slackUserId, canRunScraper: _canRunScraper, canLeadReview: _canLeadReview, ...fields } = form; // set on edit, once the user exists
        await api.createUser(fields);
      }
      return { name: form.name || form.email, created: !editing };
    },
    {
      success: (r) => (r.created ? `User "${r.name}" created` : `User "${r.name}" updated`),
      // Shown in the dialog (it stays open), not as a toast as well.
      error: false,
      onSuccess: () => {
        setOpen(false);
        setForm(EMPTY_FORM);
        void mutate();
      },
      onError: (err) => setError(friendlyMessage(err, "Couldn't save the user. Try again.")),
    },
  );

  const [requestClose, discardDialog] = useModalDiscardGuard(
    JSON.stringify(form) !== opened.current,
    () => setOpen(false),
    { open, busy: save.pending },
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const errs = validate(form, !editing);
    setFieldErrors(errs);
    const first = FORM_FIELDS.find((f) => errs[f]);
    if (first) {
      document.getElementById(FIELD_IDS[first])?.focus();
      return;
    }
    void save.run();
  };

  /** Update a field and drop its error once the user changes it. */
  const setField = <K extends keyof UserForm>(key: K, value: UserForm[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key in FIELD_IDS) setFieldErrors((prev) => (prev[key as FormField] ? { ...prev, [key]: undefined } : prev));
  };

  const remove = async (user: User) => {
    const done = await confirm({
      title: `Delete ${displayName(user)}?`,
      body: <p>Their account is deleted and they can't sign in any more. This can't be undone.</p>,
      confirmLabel: 'Delete user',
      tone: 'danger',
      action: () => api.deleteUser(user._id),
    });
    if (!done) return;
    notify.success('User deleted');
    void mutate();
  };

  const approve = async (user: User) => {
    const done = await confirm({
      title: `Approve ${displayName(user)}?`,
      body: <p>They will be able to sign in.</p>,
      confirmLabel: 'Approve user',
      tone: 'default',
      action: () => api.approveUser(user._id),
    });
    if (!done) return;
    notify.success(`${displayName(user)} approved`);
    void mutate();
  };

  const clearFilters = () => {
    patchUrl(Object.fromEntries(USER_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<UserKey, string>>);
  };

  const users = (data?.users as unknown as User[]) || [];
  const editingSelf = !!editing && !!me && editing._id === me.id;
  const pagination = data?.pagination;

  /** An action slot that keeps its place when the action doesn't apply to the row (docs/ui-ux-guidelines.md §9). */
  const iconBtn = 'h-8 w-8 p-0';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Users"
        action={<Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={openAdd}>New user</Button>}
      />

      <FilterBar canClear={canClear} onClear={clearFilters}>
        <FilterField label="Role" htmlFor={`${filterId}-role`} width="w-44">
          <Select
            id={`${filterId}-role`}
            className="w-full text-sm"
            value={filters.role}
            onChange={(v) => patchUrl({ role: v })}
            options={USER_ROLE_FILTER_OPTIONS}
          />
        </FilterField>
        <FilterField label="Status" htmlFor={`${filterId}-status`} width="w-44">
          <Select
            id={`${filterId}-status`}
            className="w-full text-sm"
            value={filters.status}
            onChange={(v) => patchUrl({ status: v })}
            options={USER_STATUS_OPTIONS}
          />
        </FilterField>
        <SearchFilter value={filters.q} onChange={(q) => patchUrl({ q })} placeholder="Search users…" />
        {/* The next page or filter is on its way (the rows below are dimmed meanwhile). */}
        <span className="flex h-[38px] w-4 items-center" aria-hidden="true">
          {refreshing && <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />}
        </span>
      </FilterBar>

      {/* Space kept from the first paint, so the table doesn't move when the count arrives. */}
      <div className="min-h-[1.25rem] text-sm text-muted" role="status">
        {pagination && listCurrent && !showListError && (
          canClear
            ? <>Found {pagination.total} user{pagination.total !== 1 ? 's' : ''} matching your filters</>
            : <>Showing {pagination.total} user{pagination.total !== 1 ? 's' : ''} total</>
        )}
      </div>

      {listError && listCurrent && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700 dark:text-red-400">
          Couldn't refresh the list; these rows may be out of date.
          <Button variant="outline" size="sm" onClick={() => void mutate()} busy={isValidating} busyLabel="Retrying…">
            Retry
          </Button>
        </div>
      )}

      <div
        className="table-wrap refresh-region"
        role="region"
        aria-label="Users"
        // Keyboard users can scroll the wide table (Modern Web Guidance `responsive-table`).
        tabIndex={0}
        aria-busy={refreshing || undefined}
      >
        <table className="min-w-full text-sm">
          <thead className="table-head">
            <tr>
              <th className="px-4 py-2.5">User</th>
              <th className="px-4 py-2.5">Role</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Slack ID</th>
              <th className="px-4 py-2.5">Created</th>
              <th className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="row-divider">
            {showListError ? (
              <TableStateRow colSpan={COLUMNS} error={listError} errorTitle="Couldn't load users" onRetry={() => void mutate()} retrying={isValidating} />
            ) : firstLoad ? (
              <TableStateRow colSpan={COLUMNS} loading skeletonRows={5} />
            ) : users.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS}>
                  {canClear ? (
                    <EmptyState
                      compact
                      title="No users match these filters"
                      action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>}
                    />
                  ) : (
                    <EmptyState compact title="No users yet" description="People who create an account show up here for approval." />
                  )}
                </td>
              </tr>
            ) : (
              users.map((user) => {
                const name = displayName(user);
                // An admin can't delete their own account (or demote themselves): they would lock themselves out.
                const isMe = !!me && user._id === me.id;
                return (
                  <tr key={user._id} className="table-row">
                    <td className="px-4 py-2.5">
                      <div className="min-w-0">
                        <NameWithAvatar name={user.name || 'Unnamed user'} imageUrl={user.image} className="max-w-[16rem] font-medium text-strong" />
                        {/* Lines up with the name, past the 24 px avatar and its gap. */}
                        <div className="truncate pl-8 text-xs text-muted">
                          {user.email}
                          {isMe && <span className="ml-1">(you)</span>}
                        </div>
                      </div>
                    </td>

                    <td className="px-4 py-2.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <RoleBadge role={user.role} />
                        {user.canRunScraper && user.role === 'staff' && (
                          <span className="text-xs text-muted" title="Can use Run now on the job scraper">Runs scraper</span>
                        )}
                        {user.canLeadReview && user.role === 'staff' && (
                          <span className="text-xs text-muted" title="Sets To review's filters, hands out links and moves approved jobs to To tailor">Leads review</span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-2.5">
                      {user.isActive === false ? (
                        <span className="badge-warning gap-1">
                          <UserX className="h-3.5 w-3.5" aria-hidden />
                          Pending approval
                        </span>
                      ) : (
                        <span className="badge-success gap-1">
                          <UserCheck className="h-3.5 w-3.5" aria-hidden />
                          Active
                        </span>
                      )}
                    </td>

                    <td className="px-4 py-2.5">
                      {user.slackUserId ? (
                        <span className="font-mono select-all">{user.slackUserId}</span>
                      ) : (
                        <span className="text-muted">Not set</span>
                      )}
                    </td>

                    <td className="px-4 py-2.5 whitespace-nowrap text-muted">{formatDate(user.createdAt)}</td>

                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1">
                        {user.isActive === false ? (
                          <Button
                            variant="success"
                            size="sm"
                            className={iconBtn}
                            icon={<Check className="h-4 w-4" aria-hidden />}
                            onClick={() => void approve(user)}
                            title="Approve: allow sign-in"
                            aria-label={`Approve ${name}`}
                          />
                        ) : (
                          <span className="inline-block h-8 w-8" aria-hidden="true" />
                        )}
                        <Button
                          variant="icon"
                          className={iconBtn}
                          icon={<Pencil className="h-4 w-4" aria-hidden />}
                          onClick={() => openEdit(user)}
                          title="Edit user"
                          aria-label={`Edit ${name}`}
                        />
                        <Button
                          variant="icon"
                          className={`${iconBtn} hover:text-red-700 dark:hover:text-red-400`}
                          icon={<Trash2 className="h-4 w-4" aria-hidden />}
                          onClick={() => void remove(user)}
                          disabled={isMe}
                          title={isMe ? "You can't delete your own account" : 'Delete user'}
                          aria-label={`Delete ${name}`}
                          aria-describedby={isMe ? `${formId}-self-delete` : undefined}
                        />
                        {isMe && <span id={`${formId}-self-delete`} className="sr-only">You can't delete your own account.</span>}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {(
        <Pagination
          info={listCurrent ? pagination : undefined}
          // After a failed page the pager still shows the last good page: its URL page is the dead one, so a
          // click on that page retries it instead of doing nothing.
          onPage={(page) => (showListError && page === filters.page ? void mutate() : patchUrl({ page: String(page) }))}
          pageSize={filters.size}
          onPageSize={(size) => patchUrl({ size: String(size) })}
          label="Users pagination"
          loading={isLoading}
        />
      )}

      <Modal
        open={open}
        onClose={requestClose}
        title={editing ? 'Edit user' : 'New user'}
        busy={save.pending}
        initialFocus={nameRef}
        footer={
          <>
            <Button variant="outline" onClick={requestClose} disabled={save.pending}>
              Cancel
            </Button>
            <Button type="submit" form={`${formId}-form`} busy={save.pending} busyLabel={editing ? 'Saving…' : 'Creating…'}>
              {editing ? 'Save changes' : 'Create user'}
            </Button>
          </>
        }
      >
        {/* An admin types someone else's details here: autocomplete="off" keeps the admin's own data out. */}
        <form id={`${formId}-form`} className="space-y-4" onSubmit={onSubmit} autoComplete="off" noValidate>
          {!editing && (
            <p className="banner-info text-sm text-body">
              People added here sign in with the temporary password below, and their email can no longer be used to
              sign up.
            </p>
          )}
          {error && (
            <p role="alert" className="alert-error break-words">
              {error}
            </p>
          )}

          <div>
            <label className="form-label mb-1 block" htmlFor="user-name">Full name</label>
            <input
              ref={nameRef}
              id="user-name"
              className="input w-full"
              type="text"
              autoComplete="off"
              placeholder="Enter full name"
              value={form.name}
              onChange={(e) => setField('name', e.target.value)}
              aria-required
              {...fieldAria('name', fieldErrors.name)}
            />
            <FieldError field="name" message={fieldErrors.name} />
          </div>

          <div>
            <label className="form-label mb-1 block" htmlFor="user-email">Email</label>
            <input
              id="user-email"
              {...fieldAria('email', fieldErrors.email, editing ? 'user-email-note' : undefined)}
              aria-required={!editing || undefined}
              className="input w-full"
              type="email"
              autoComplete="off"
              spellCheck={false}
              placeholder="name@company.com"
              value={form.email}
              onChange={(e) => setField('email', e.target.value)}
              readOnly={!!editing}
            />
            <FieldError field="email" message={fieldErrors.email} />
            {editing && (
              <p id="user-email-note" className="hint mt-1">The email of an existing user can't be changed.</p>
            )}
          </div>

          {(!editing || !editingSelf) && (
            <div>
              <label className="form-label mb-1 block" htmlFor="user-password">
                {editing ? 'Reset password (optional)' : 'Temporary password'}
              </label>
              <input
                id="user-password"
                className="input w-full"
                type="password"
                autoComplete="new-password"
                required={!editing}
                minLength={8}
                maxLength={72}
                value={form.password}
                onChange={(e) => setField('password', e.target.value)}
                {...fieldAria('password', fieldErrors.password, 'user-password-note')}
              />
              <p id="user-password-note" className="hint mt-1">
                {editing
                  ? 'Leave blank to keep their password. A new one replaces it; share it with them.'
                  : 'Share it with them. They can change it in Account settings.'}
              </p>
              <FieldError field="password" message={fieldErrors.password} />
            </div>
          )}

          <div>
            <Select
              label="Role"
              value={form.role}
              onChange={(value) => setForm({ ...form, role: value })}
              options={ROLE_OPTIONS}
              disabled={editingSelf}
              ariaDescribedBy={editingSelf ? 'user-role-self' : form.role === 'interview_manager' ? 'user-role-note' : undefined}
            />
            {editingSelf ? (
              <p id="user-role-self" className="hint mt-1">You can't change your own role.</p>
            ) : form.role === 'interview_manager' && (
              <p id="user-role-note" className="hint mt-1">
                Tagged on every caller interview in Slack and can view all interviews.
              </p>
            )}
          </div>

          {editing && form.role === 'staff' && (
            <label className="flex items-start gap-2 text-sm text-body">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.canRunScraper}
                onChange={(e) => setForm({ ...form, canRunScraper: e.target.checked })} />
              <span>
                Can run the job scraper
                <span className="block text-xs text-muted">Run now with site picks, and Cancel run, in Job pipeline → Scraper ⚙. Admins and interview managers always can.</span>
              </span>
            </label>
          )}
          {editing && form.role === 'staff' && (
            <label className="flex items-start gap-2 text-sm text-body">
              <input type="checkbox" className="mt-0.5 h-4 w-4" checked={form.canLeadReview}
                onChange={(e) => setForm({ ...form, canLeadReview: e.target.checked })} />
              <span>
                Can lead To review
                <span className="block text-xs text-muted">Sets the team&apos;s filters, hands out links to reviewers, and moves approved jobs to To tailor. Admins and interview managers always can.</span>
              </span>
            </label>
          )}

          {editing && (
            <div>
              <label className="form-label mb-1 block" htmlFor="user-slack-id">Slack member ID</label>
              <input
                id="user-slack-id"
                className="input w-full font-mono uppercase"
                placeholder="U04ABC12345"
                autoComplete="off"
                spellCheck={false}
                value={form.slackUserId}
                onChange={(e) => setForm({ ...form, slackUserId: e.target.value })}
                aria-describedby="user-slack-id-note"
              />
              <p id="user-slack-id-note" className="hint mt-1">
                In Slack: their profile → <strong>⋮</strong> → <strong>Copy member ID</strong>. Leave blank to clear.
              </p>
            </div>
          )}

          <div>
            <label className="form-label mb-1 block" htmlFor="user-phone">Phone</label>
            <input
              id="user-phone"
              className="input w-full"
              type="tel"
              autoComplete="off"
              placeholder="Enter phone number"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </div>

          <div>
            <label className="form-label mb-1 block" htmlFor="user-birthday">Birthday</label>
            <input
              id="user-birthday"
              className="input w-full"
              type="date"
              autoComplete="off"
              value={form.birthday}
              onChange={(e) => setForm({ ...form, birthday: e.target.value })}
            />
          </div>
        </form>
      </Modal>

      {confirmDialog}
      {discardDialog}
    </div>
  );
}
