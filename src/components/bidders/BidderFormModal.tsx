import { useEffect, useId, useState } from 'react';
import useSWR from 'swr';
import { useAuth } from '../../auth/useAuth';
import * as api from '../../api/endpoints';
import { ApiError } from '../../api/client';
import { notify } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';
import Button from '../Button';
import Modal from '../Modal';
import CountrySelect from '../CountrySelect';
import Select from '../Select';
import { InlineError } from '../insights/loadParts';

type FieldErrors = Partial<Record<keyof api.BidderInput, string>>;

const FIELDS: ReadonlyArray<string> = ['name', 'country', 'profileId', 'rate'];
/** The control of each field, in form order: a refused save moves focus to the first one with an error. */
const FIELD_INPUT: [keyof api.BidderInput, string][] = [
  ['name', 'bidder-name'], ['country', 'bidder-country'], ['profileId', 'bidder-profile'], ['rate', 'bidder-rate'],
];

/** Map FastAPI's 422 `detail` list onto form fields (the last `loc` entry names the field). */
function fieldErrorsFrom(err: unknown): FieldErrors | null {
  if (!(err instanceof ApiError) || err.status !== 422) return null;
  const detail = (err.body as { detail?: unknown } | null)?.detail;
  if (!Array.isArray(detail)) return null;
  const out: FieldErrors = {};
  for (const item of detail as Array<{ loc?: unknown[]; msg?: string }>) {
    const field = item.loc?.[item.loc.length - 1];
    if (typeof field === 'string' && FIELDS.includes(field)) {
      // Pydantic prefixes validator messages with "Value error, ".
      out[field as keyof api.BidderInput] = (item.msg || '').replace(/^Value error, /, '') || 'Invalid value';
    }
  }
  return Object.keys(out).length ? out : null;
}

/** New bidder / Edit bidder. Cancel (outline) and the busy Save sit in the dialog's footer; Escape, the backdrop and the
 *  X wait while it saves. A field the server refuses shows its message under the field, linked to it. */
export default function BidderFormModal({
  open,
  bidder,
  onClose,
  onSaved,
}: {
  open: boolean;
  bidder: api.Bidder | null;
  onClose: () => void;
  onSaved: (invite: api.BidderInvite | null, bidder: api.Bidder) => void;
}) {
  const { user } = useAuth();
  const formId = useId();
  const [name, setName] = useState('');
  const [country, setCountry] = useState('');
  const [profileId, setProfileId] = useState('');
  const [rate, setRate] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});

  const lookup = useSWR(open ? 'accounts-lookup' : null, () => api.lookupAccounts());

  useEffect(() => {
    if (!open) return;
    setName(bidder?.name ?? '');
    setCountry(bidder?.country ?? '');
    setProfileId(bidder?.profileId ?? '');
    setRate(bidder ? String(bidder.rate) : '');
    setErrors({});
  }, [open, bidder]);

  const isAdmin = user?.role === 'admin';
  // Required (backend 422s without one): a bidder's bids are credited to its profile.
  const profileOptions = [
    ...(lookup.data?.accounts ?? [])
      .filter((a) => !a.archived && (a.createdBy === user?.id || isAdmin))
      .map((a) => ({ value: a._id, label: a.name })),
  ];
  // Keep the bidder's current profile selectable even when the filter (or a pending lookup) hides it.
  if (bidder?.profileId && !profileOptions.some((o) => o.value === bidder.profileId)) {
    profileOptions.unshift({ value: bidder.profileId, label: bidder.profileName ?? 'Current profile' });
  }
  // Without the profiles a new bidder can't be saved (Profile is required): say why instead of an empty select.
  const profilesFailed = !!lookup.error && !lookup.data;

  const { run: save, pending: saving } = useAsyncAction(
    async () => {
      const body: api.BidderInput = {
        name: name.trim(),
        country: country || null,
        profileId: profileId || null,
        rate: Number(rate),
      };
      if (bidder) return { invite: null, saved: await api.updateBidder(bidder._id, body) };
      const created = await api.createBidder(body);
      return { invite: created.invite, saved: created.bidder };
    },
    {
      // Field errors show under their fields; anything else is a toast.
      error: false,
      onSuccess: ({ invite, saved }) => {
        notify.success('Bidder saved');
        onSaved(invite, saved);
      },
      onError: (err) => {
        const fieldErrors = fieldErrorsFrom(err);
        if (!fieldErrors) {
          notify.error(err, 'Failed to save bidder');
          return;
        }
        setErrors(fieldErrors);
        // A screen reader reads the field's error (aria-describedby) when focus lands on it.
        const first = FIELD_INPUT.find(([field]) => fieldErrors[field]);
        if (first) requestAnimationFrame(() => document.getElementById(first[1])?.focus());
      },
    },
  );

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setErrors({});
    void save();
  };

  const errorId = (field: keyof api.BidderInput) => `${formId}-${field}-error`;
  const errorText = (field: keyof api.BidderInput) => (errors[field] ? (
    <p id={errorId(field)} className="mt-1 text-xs text-red-700 dark:text-red-400">{errors[field]}</p>
  ) : null);
  const invalid = (field: keyof api.BidderInput) => (errors[field]
    ? { 'aria-invalid': true as const, 'aria-describedby': errorId(field) }
    : {});

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={bidder ? 'Edit bidder' : 'New bidder'}
      busy={saving}
      footer={(
        <>
          <Button variant="outline" onClick={onClose} disabled={saving}>Cancel</Button>
          <Button type="submit" form={formId} busy={saving} busyLabel="Saving…" disabled={profilesFailed && !bidder}>
            {bidder ? 'Save changes' : 'Create bidder'}
          </Button>
        </>
      )}
    >
      <form id={formId} onSubmit={submit} className="space-y-4">
        <div>
          <label className="form-label mb-1 block" htmlFor="bidder-name">Name</label>
          <input
            id="bidder-name"
            className="input w-full text-sm"
            autoComplete="off"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            {...invalid('name')}
          />
          {errorText('name')}
        </div>
        <div>
          <label className="form-label mb-1 block" htmlFor="bidder-country">
            Country <span className="text-faint font-normal">(optional)</span>
          </label>
          <CountrySelect id="bidder-country" value={country} onChange={setCountry} />
          {errorText('country')}
        </div>
        <div>
          <Select
            id="bidder-profile"
            label="Profile"
            labelClassName="form-label mb-1 block"
            value={profileId}
            onChange={setProfileId}
            options={profileOptions}
            placeholder={lookup.isLoading ? 'Loading profiles…' : 'Choose a profile'}
            ariaDescribedBy={errors.profileId ? errorId('profileId') : undefined}
            required
          />
          {errorText('profileId')}
          {profilesFailed && (
            <InlineError
              className="mt-1"
              title="Couldn't load profiles"
              error={lookup.error}
              onRetry={() => void lookup.mutate()}
              retrying={lookup.isValidating}
            />
          )}
        </div>
        <div>
          <label className="form-label mb-1 block" htmlFor="bidder-rate">Rate per bid</label>
          <div className="relative">
            <span aria-hidden className="absolute left-3 top-1/2 -translate-y-1/2 text-muted text-sm">$</span>
            <input
              id="bidder-rate"
              type="number"
              inputMode="decimal"
              step="0.01"
              min={0}
              className="input w-full pl-7 text-sm"
              value={rate}
              onChange={(e) => setRate(e.target.value)}
              required
              {...invalid('rate')}
            />
          </div>
          {errorText('rate')}
        </div>
        {bidder && (
          <p className="break-words text-xs text-muted">
            Folder: {bidder.folder ?? '—'} ({bidder.screenshotFolderUrl})
          </p>
        )}
      </form>
    </Modal>
  );
}
