import { useId, useMemo, useState } from 'react';
import useSWR from 'swr';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import PageHeader from '../components/PageHeader';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import Select from '../components/Select';
import LoadingSpinner from '../components/LoadingSpinner';
import NameWithAvatar from '../components/NameWithAvatar';
import OfferPanel, { type OfferCreate } from '../components/offers/OfferPanel';
import { filterProfiles, archivedLabel } from '../lib/profileArchive';
import {
  OFFER_STATUSES, OFFER_STATUS_BADGE, OFFER_URL_DEFAULTS, formatSalary, offerListParams, parseOfferFilters,
} from '../lib/offerFilters';
import { useUrlFilters } from '../lib/useUrlFilters';
import { notify } from '../lib/notify';

const fmtDay = (iso: string | null | undefined) => (iso
  ? new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  : '—');

export default function OffersPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const showOwner = isAdmin || user?.role === 'interview_manager';
  const ids = { status: useId(), profile: useId(), user: useId() };
  const [urlValues, patchUrl, resetUrl] = useUrlFilters(OFFER_URL_DEFAULTS);
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseOfferFilters(new URLSearchParams(urlValues));
  const params = offerListParams(filters, isAdmin);

  const { data, mutate, isLoading, error } = useSWR(['offers', JSON.stringify(params)] as const, () => api.listOffers(params));
  const { data: accounts } = useSWR(['accounts-lookup'] as const, () => api.lookupAccounts());
  const { data: users } = useSWR(isAdmin ? (['users-lookup'] as const) : null, () => api.lookupUsers());

  const items = useMemo(() => data?.items ?? [], [data]);
  const [selected, setSelected] = useState<api.Offer | null>(null);

  // `/offers?new=1&interviewId=…&roundId=…` opens the panel for a new offer from that interview.
  const interviewId = searchParams.get('interviewId');
  const create: OfferCreate | null = !selected && searchParams.get('new') === '1' && interviewId
    ? { interviewId, roundId: searchParams.get('roundId') }
    : null;
  const shown = selected ? (items.find((o) => o._id === selected._id) ?? selected) : null;

  const clearCreateParams = () => {
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    next.delete('interviewId');
    next.delete('roundId');
    setSearchParams(next, { replace: true });
  };
  const close = () => {
    setSelected(null);
    if (create) clearCreateParams();
  };

  const profileOptions = [
    { value: '', label: 'All profiles' },
    ...filterProfiles(accounts?.accounts ?? []).map((a) => ({ value: a._id, label: archivedLabel(a.name, a.archived) })),
  ];
  const userOptions = [
    { value: '', label: 'All users' },
    ...(users?.users ?? []).map((u) => ({ value: u._id, label: u.name || u.email || u._id })),
  ];
  const canClear = !!(filters.status || filters.profile || filters.user);

  return (
    <div>
      <PageHeader title="Offers" />
      <FilterBar canClear={canClear} onClear={resetUrl}>
        {isAdmin && (
          <FilterField label="User" htmlFor={ids.user} width="w-52">
            <Select id={ids.user} value={filters.user} onChange={(v) => patchUrl({ user: v })} options={userOptions} className="w-full text-sm" />
          </FilterField>
        )}
        <FilterField label="Profile" htmlFor={ids.profile} width="w-52">
          <Select id={ids.profile} value={filters.profile} onChange={(v) => patchUrl({ profile: v })} options={profileOptions} className="w-full text-sm" />
        </FilterField>
        <FilterField label="Status" htmlFor={ids.status}>
          <Select
            id={ids.status}
            value={filters.status}
            onChange={(v) => patchUrl({ status: v })}
            options={[{ value: '', label: 'All statuses' }, ...OFFER_STATUSES]}
            className="w-full text-sm"
          />
        </FilterField>
      </FilterBar>

      <div className="mt-4">
        {isLoading ? (
          <LoadingSpinner />
        ) : error ? (
          <div className="panel p-6 text-sm text-red-600 dark:text-red-400" role="alert">
            Failed to load offers.{' '}
            <button type="button" className="underline" onClick={() => void mutate()}>Retry</button>
          </div>
        ) : items.length === 0 ? (
          <div className="empty-state">
            <p className="font-medium text-strong">{canClear ? 'No offers match these filters' : 'No offers yet'}</p>
            <p className="mt-1 text-sm text-muted">Offers are added from an interview round: open the round and choose Add offer.</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="min-w-full text-sm">
              <thead className="table-head">
                <tr>
                  <th className="px-4 py-2.5">Company</th>
                  <th className="px-4 py-2.5">Role</th>
                  <th className="px-4 py-2.5">Profile</th>
                  <th className="px-4 py-2.5">Salary</th>
                  <th className="px-4 py-2.5">Status</th>
                  <th className="px-4 py-2.5">Start date</th>
                  {showOwner && <th className="px-4 py-2.5">Owner</th>}
                  <th className="px-4 py-2.5">Updated</th>
                </tr>
              </thead>
              <tbody>
                {items.map((o) => (
                  <tr key={o._id} className="table-row cursor-pointer" onClick={() => setSelected(o)}>
                    <td className="px-4 py-2.5">
                      <button
                        type="button"
                        className="text-left font-medium text-strong hover:underline"
                        onClick={(e) => { e.stopPropagation(); setSelected(o); }}
                      >
                        {o.companyName}
                      </button>
                    </td>
                    <td className="px-4 py-2.5">{o.roleTitle}</td>
                    <td className="px-4 py-2.5">{o.accountName ?? '—'}</td>
                    <td className="px-4 py-2.5 tabular-nums">{formatSalary(o.salaryAmount, o.salaryCurrency, o.salaryPeriod)}</td>
                    <td className="px-4 py-2.5">
                      <span className={`badge ${OFFER_STATUS_BADGE[o.status]}`}>
                        {OFFER_STATUSES.find((s) => s.value === o.status)?.label ?? o.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums">{fmtDay(o.startDate)}</td>
                    {showOwner && (
                      <td className="px-4 py-2.5">
                        <NameWithAvatar name={o.ownerName || o.ownerEmail || '—'} />
                      </td>
                    )}
                    <td className="px-4 py-2.5 tabular-nums text-muted">{fmtDay(o.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <OfferPanel
        offer={shown}
        create={create}
        onClose={close}
        onSaved={(saved) => {
          // A new offer becomes the open one (so documents can be added) and the create params leave the URL.
          if (create) {
            setSelected(saved);
            clearCreateParams();
          }
          void mutate();
        }}
        onArchived={() => {
          close();
          void mutate();
          notify.info('Archived offers are hidden from the list');
        }}
      />
    </div>
  );
}
