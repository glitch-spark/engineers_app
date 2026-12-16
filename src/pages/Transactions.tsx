import useSWR from 'swr';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import Modal from '../components/Modal';
import { Pencil, Trash2, CheckCircle, XCircle, Copy, Plus } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import * as api from '../api/endpoints';
import { friendlyMessage, notify } from '../lib/notify';
import { formatDate } from '../lib/dates';
import { useAsyncAction } from '../lib/useAsyncAction';
import {
  ALL_USERS,
  TX_CLEAR_KEYS,
  TX_PRESETS,
  parseTxValues,
  txCanClear,
  txListParams,
  txDefaultUser,
  txUrlDefaults,
  type TxKey,
  netChartUser,
} from '../lib/transactionFilters';
import { useUrlFilters } from '../lib/useUrlFilters';
import DateRangeFilter, { type DateRangeValue } from '../components/filters/DateRangeFilter';
import FilterBar, { FilterField } from '../components/filters/FilterBar';
import Pagination from '../components/Pagination';
import Select from '../components/Select';
import Button from '../components/Button';
import Spinner from '../components/Spinner';
import { EmptyState, TableStateRow } from '../components/states';
import { useConfirmDialog } from '../components/useConfirmDialog';
import { useModalDiscardGuard } from '../components/useModalDiscardGuard';
import NameWithAvatar from '../components/NameWithAvatar';
import PageHeader from '../components/PageHeader';
import NetIncomeCard from '../components/dashboard/NetIncomeCard';

type PayMethod = 'coin' | 'card';
type BillingCycle = 'one_time' | 'monthly';

type Tx = {
  _id: string;
  userId?: { _id: string; email?: string; name?: string; image?: string };
  payerId?: { _id: string; email?: string; name?: string; image?: string } | string | null;
  date: string;
  amount: number;
  description?: string;
  notes?: string;
  status: 'pending' | 'approved' | 'rejected';
  ownerEmail?: string;
  ownerName?: string;
  ownerImage?: string | null;
  payerEmail?: string;
  payerName?: string;
  payerImage?: string | null;
  payMethod?: PayMethod | null;
  cardLast4?: string | null;
  cardLabel?: string | null;
  /** Wallet address for coin payments. */
  coinAddress?: string | null;
  billingCycle?: BillingCycle | null;
};

type TxForm = {
  date: string;
  /** As typed: "-" and "" are allowed while typing; it becomes a number on save. */
  amount: string;
  description: string;
  notes: string;
  payMethod: '' | PayMethod;
  cardLast4: string;
  cardLabel: string;
  coinAddress: string;
  billingCycle: BillingCycle;
  payerId: string;
};
type FormField = 'date' | 'amount' | 'payMethod' | 'payerId' | 'cardLast4';

const COLUMNS = 8;

const STATUS_BADGE: Record<Tx['status'], { cls: string; label: string }> = {
  approved: { cls: 'badge-success', label: 'Approved' },
  pending: { cls: 'badge-warning', label: 'Pending' },
  rejected: { cls: 'badge-danger', label: 'Rejected' },
};

/** A transaction's date is a calendar day (stored at midnight UTC): show that day, in every time zone. */
const txDay = (date: string | null | undefined) =>
  formatDate(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}/.test(date) ? date.slice(0, 10) : date);

const formatMoney = (n: number) => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(n);

/** A shortened wallet address (full on hover) with a copy button. */
function CoinAddress({ address }: { address: string }) {
  const short = address.length > 14 ? `${address.slice(0, 6)}…${address.slice(-4)}` : address;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(address);
      notify.success('Wallet address copied');
    } catch (err) {
      notify.error(err, "Couldn't copy the address");
    }
  };
  return (
    <span className="ml-1 inline-flex items-center gap-1 whitespace-nowrap">
      <span className="font-mono text-xs text-muted" title={address}>
        · {short}
      </span>
      <button type="button" className="btn-icon" onClick={() => void copy()} title="Copy wallet address" aria-label={`Copy wallet address ${address}`}>
        <Copy className="h-3.5 w-3.5" aria-hidden />
      </button>
    </span>
  );
}

function txPayerId(t: Tx): string {
  if (t.payerId && typeof t.payerId === 'object') return t.payerId._id;
  if (typeof t.payerId === 'string') return t.payerId;
  return t.userId?._id || '';
}

/** Today as a local calendar day, `YYYY-MM-DD` (the day the person is in, not the UTC day). */
function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export default function TransactionsPage() {
  const formId = useId();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin';
  const [searchParams, setSearchParams] = useSearchParams();
  const [confirm, confirmDialog] = useConfirmDialog();

  // Filters live in the URL (defaults left out); an unrelated key such as the `renew` prefill is never touched.
  // Admins open on every user's transactions, staff on their own; an explicit pick (Me, another user) stays in the URL.
  const userId = txDefaultUser(user?.id ?? '', isAdmin);
  const [urlValues, patchUrl] = useUrlFilters(txUrlDefaults(userId));
  const filters = parseTxValues(urlValues, userId);
  // Local calendar day, as the page has always worked out its periods.
  const today = localToday();
  const params = txListParams(filters, today);
  const rangeValue: DateRangeValue = { preset: filters.range, from: filters.from, to: filters.to };
  const canClear = txCanClear(filters, userId);

  const listKey = params ? JSON.stringify(params) : '';
  // A page or filter change keeps the rows on screen (dimmed, busy) until the next ones arrive; each answer carries
  // the request it answers, so the page can tell the current rows from the previous ones.
  const { data: listData, error: listError, isLoading, isValidating, mutate } = useSWR(
    params ? (['transactions', listKey] as const) : null,
    async () => ({ ...(await api.listTransactions(params ?? undefined)), forKey: listKey }),
    { keepPreviousData: true },
  );
  // A partial or invalid Custom range asks for nothing: show no rows rather than the last range's.
  const data = params ? listData : undefined;
  const listCurrent = !!data && data.forKey === listKey;
  const firstLoad = !!params && !data && !listError;
  const refreshing = !!data && isLoading;
  const showListError = !!params && !!listError && !listCurrent;

  const clearFilters = () =>
    patchUrl(Object.fromEntries(TX_CLEAR_KEYS.map((k) => [k, undefined])) as Partial<Record<TxKey, string>>);

  const { data: lookupData } = useSWR(['users-lookup'], () => api.lookupUsers());
  const allUsers = lookupData?.users ?? [];

  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Tx | null>(null);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FormField, string>>>({});
  const firstFieldRef = useRef<HTMLInputElement>(null);

  const emptyForm = (): TxForm => ({
    date: localToday(),
    amount: '',
    description: '',
    notes: '',
    payMethod: '',
    cardLast4: '',
    cardLabel: '',
    coinAddress: '',
    billingCycle: 'monthly',
    payerId: user?.id || '',
  });
  const [form, setForm] = useState<TxForm>(emptyForm);
  const opened = useRef(JSON.stringify(form)); // what the dialog opened with: anything else is typed work

  const { data: hintsData } = useSWR(['tx-card-hints'], api.transactionCardHints);
  const cardHints = hintsData?.cards ?? [];

  /** Open the dialog already filled in, so it never shows the previous transaction for a frame. */
  const openDialog = (tx: Tx | null, values: TxForm) => {
    setEditing(tx);
    setForm(values);
    opened.current = JSON.stringify(values);
    setError('');
    setFieldErrors({});
    setOpen(true);
  };

  const openAdd = () => openDialog(null, emptyForm());
  const openEdit = (tx: Tx) => openDialog(tx, {
    date: tx.date?.slice(0, 10) || '',
    amount: String(tx.amount ?? ''),
    description: tx.description || '',
    notes: tx.notes || '',
    payMethod: (tx.payMethod as '' | PayMethod) || '',
    cardLast4: tx.cardLast4 || '',
    cardLabel: tx.cardLabel || '',
    coinAddress: tx.coinAddress || '',
    billingCycle: tx.billingCycle || 'monthly',
    payerId: txPayerId(tx),
  });

  // A renewal reminder links here with the charge filled in (?renew=1&amount=…): open the form with it, once.
  useEffect(() => {
    if (searchParams.get('renew') !== '1') return;
    const coin = searchParams.get('method') === 'coin'; // a coin renewal has no card: it carries the wallet instead
    openDialog(null, {
      ...emptyForm(),
      amount: searchParams.get('amount') || '',
      description: searchParams.get('description') || '',
      payMethod: coin ? 'coin' : 'card',
      cardLast4: coin ? '' : (searchParams.get('last4') || '').replace(/\D/g, '').slice(0, 4),
      cardLabel: coin ? '' : searchParams.get('label') || '',
      coinAddress: coin ? (searchParams.get('address') || '').slice(0, 200) : '',
      billingCycle: searchParams.get('cycle') === 'one_time' ? 'one_time' : 'monthly',
    });
    const next = new URLSearchParams(searchParams);
    ['renew', 'method', 'last4', 'address', 'description', 'amount', 'cycle', 'label'].forEach((k) => next.delete(k));
    setSearchParams(next, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams, setSearchParams, user?.id]);

  const amountNumber = (raw: string): number | null => {
    const text = raw.trim();
    if (!text) return null;
    const n = Number(text);
    return Number.isFinite(n) ? n : null;
  };

  const validate = (): Partial<Record<FormField, string>> => {
    const errs: Partial<Record<FormField, string>> = {};
    if (!form.date) errs.date = 'Pick the date.';
    const amount = amountNumber(form.amount);
    if (amount === null) errs.amount = 'Enter an amount, like 25 or -12.50.';
    else if (amount === 0) errs.amount = 'Enter an amount other than 0.';
    if (!form.payMethod) errs.payMethod = 'Pick how it was paid.';
    if (!form.payerId) errs.payerId = 'Pick who paid.';
    if (form.payMethod === 'card' && !/^\d{4}$/.test(form.cardLast4)) {
      errs.cardLast4 = "Enter the card's last 4 digits.";
    }
    return errs;
  };

  /** aria props tying a field to its inline error message (listed only while there is one). */
  const errProps = (field: FormField) => ({
    'aria-invalid': fieldErrors[field] ? true : undefined,
    'aria-describedby': fieldErrors[field] ? `${formId}-${field}-error` : undefined,
    'aria-required': true,
  });
  const errText = (field: FormField) => (fieldErrors[field] ? (
    <p id={`${formId}-${field}-error`} className="mt-1 text-xs text-red-700 dark:text-red-400">{fieldErrors[field]}</p>
  ) : null);

  const save = useAsyncAction(
    async () => {
      const body: Record<string, unknown> = {
        date: form.date,
        amount: amountNumber(form.amount),
        description: form.description,
        notes: form.notes,
        payMethod: form.payMethod,
        cardLast4: form.payMethod === 'card' ? form.cardLast4 : null,
        cardLabel: form.payMethod === 'card' ? form.cardLabel || null : null,
        // '' clears a stored address; card payments drop it on the server.
        coinAddress: form.payMethod === 'coin' ? form.coinAddress.trim() : '',
        billingCycle: form.billingCycle,
        payerId: form.payerId,
        ...(editing ? { userId: editing.userId?._id } : {}),
      };
      if (editing) await api.updateTransaction(editing._id, body);
      else await api.createTransaction(body);
      return !!editing;
    },
    {
      success: (wasEdit) => (wasEdit ? 'Transaction updated' : 'Transaction created'),
      // Shown in the dialog (it stays open), not as a toast as well.
      error: false,
      onSuccess: () => {
        setOpen(false);
        void mutate();
      },
      onError: (err) => setError(friendlyMessage(err, "Couldn't save the transaction. Try again.")),
    },
  );

  const [requestClose, discardDialog] = useModalDiscardGuard(
    JSON.stringify(form) !== opened.current,
    () => setOpen(false),
    { open, busy: save.pending },
  );

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const errs = validate();
    setFieldErrors(errs);
    const firstInvalid = (Object.keys(errs) as FormField[])[0];
    if (firstInvalid) {
      // Errors show under their fields; focus goes to the first one so it is read out.
      const idFor: Record<FormField, string> = {
        date: 'date', amount: 'amount', payMethod: 'pay-method', payerId: 'payer', cardLast4: 'card-last4',
      };
      document.getElementById(`${formId}-${idFor[firstInvalid]}`)?.focus();
      return;
    }
    setError('');
    void save.run();
  };

  const remove = async (tx: Tx, name: string) => {
    const done = await confirm({
      title: 'Delete transaction?',
      body: <p>{name} will be deleted. This can't be undone.</p>,
      confirmLabel: 'Delete transaction',
      tone: 'danger',
      action: () => api.deleteTransaction(tx._id),
    });
    if (!done) return;
    notify.success('Transaction deleted');
    void mutate();
  };

  // Approve runs at once; each row's status change can run only once at a time, and its buttons show it.
  const [statusBusy, setStatusBusy] = useState<Record<string, 'approved' | 'rejected'>>({});
  const statusInFlight = useRef(new Set<string>());
  const approve = async (tx: Tx) => {
    if (statusInFlight.current.has(tx._id)) return;
    statusInFlight.current.add(tx._id);
    setStatusBusy((b) => ({ ...b, [tx._id]: 'approved' }));
    try {
      await api.updateTransaction(tx._id, { status: 'approved' });
      notify.success('Transaction approved');
      await mutate();
    } catch (err) {
      notify.error(err, "Couldn't approve the transaction");
    } finally {
      statusInFlight.current.delete(tx._id);
      setStatusBusy(({ [tx._id]: _done, ...rest }) => rest);
    }
  };

  // Rejecting can't be undone from this page, so it asks first.
  const reject = async (tx: Tx, name: string) => {
    if (statusInFlight.current.has(tx._id)) return;
    const done = await confirm({
      title: 'Reject transaction?',
      body: <p>{name} will be marked rejected and can't be approved afterwards.</p>,
      confirmLabel: 'Reject transaction',
      tone: 'danger',
      action: () => api.updateTransaction(tx._id, { status: 'rejected' }),
    });
    if (!done) return;
    notify.success('Transaction rejected');
    void mutate();
  };

  const transactions = (data?.transactions as Tx[]) || [];
  const pagination = data?.pagination;
  const totals = data?.totals;

  const formatPayMethod = (t: Tx): string => {
    if (t.payMethod === 'card') {
      const cycle = t.billingCycle === 'one_time' ? 'one-time' : 'monthly';
      const label = t.cardLabel ? ` · ${t.cardLabel}` : '';
      return `**** ${t.cardLast4 || '----'}${label} · ${cycle}`;
    }
    if (t.payMethod === 'coin') {
      return t.billingCycle === 'one_time' ? 'Coin · one-time' : 'Coin · monthly';
    }
    return '—';
  };

  const listFiltered = filters.user !== userId || !!filters.method || !!filters.payer;
  const emptyState = !params ? (
    <EmptyState compact title="Pick a valid date range" description="The date range above has a problem: fix it to see transactions." />
  ) : listFiltered ? (
    <EmptyState compact title="No transactions match these filters" action={<Button variant="outline" size="sm" onClick={clearFilters}>Clear filters</Button>} />
  ) : (
    <EmptyState
      compact
      title="No transactions in this period"
      description="Log a subscription or a one-time payment to track what the team spends."
      action={<Button size="sm" icon={<Plus className="h-3.5 w-3.5" aria-hidden />} onClick={openAdd}>New transaction</Button>}
    />
  );

  /** An action slot that keeps its place when the action doesn't apply to the row (docs/ui-ux-guidelines.md §9). */
  const emptySlot = <span className="inline-block h-8 w-8" aria-hidden="true" />;
  const iconBtn = 'h-8 w-8 p-0';

  return (
    <div className="space-y-6">
      <PageHeader
        title="Transactions"
        action={<Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={openAdd}>New transaction</Button>}
      />

      {(() => {
        const chart = netChartUser(filters.user, user?.id ?? '', isAdmin);
        const who = chart.userId === 'all' ? 'everyone'
          : chart.userId ? (allUsers.find((u) => u._id === chart.userId)?.name || undefined) : undefined;
        return <NetIncomeCard userId={chart.userId} who={who} />;
      })()}

      <FilterBar canClear={canClear} onClear={clearFilters}>
        <FilterField label="User" htmlFor={`${formId}-filter-user`} width="w-52">
          <Select
            id={`${formId}-filter-user`}
            className="w-full text-sm"
            value={filters.user}
            onChange={(v) => patchUrl({ user: v })}
            options={[
              { value: ALL_USERS, label: 'All users' },
              ...allUsers.map((u) => ({ value: u._id, label: `${u.name || u.email}${u._id === user?.id ? ' (you)' : ''}` })),
            ]}
          />
        </FilterField>
        <FilterField label="Pay method" htmlFor={`${formId}-filter-method`}>
          <Select
            id={`${formId}-filter-method`}
            className="w-full text-sm"
            value={filters.method}
            onChange={(v) => patchUrl({ method: v })}
            options={[
              { value: '', label: 'All methods' },
              { value: 'coin', label: 'Coin' },
              { value: 'card', label: 'Card' },
            ]}
          />
        </FilterField>
        <FilterField label="Payer" htmlFor={`${formId}-filter-payer`} width="w-52">
          <Select
            id={`${formId}-filter-payer`}
            className="w-full text-sm"
            value={filters.payer}
            onChange={(v) => patchUrl({ payer: v })}
            options={[
              { value: '', label: 'All payers' },
              ...allUsers.map((u) => ({ value: u._id, label: `${u.name || u.email}${u._id === user?.id ? ' (you)' : ''}` })),
            ]}
          />
        </FilterField>
        <DateRangeFilter
          value={rangeValue}
          onChange={(v) => patchUrl({ range: v.preset, from: v.from, to: v.to })}
          presets={TX_PRESETS}
          allowFuture
          today={today}
        />
        {/* The next page or filter is on its way (the rows below are dimmed meanwhile). */}
        <span className="flex h-[38px] w-4 items-center" aria-hidden="true">
          {refreshing && <Spinner size="sm" className="text-sky-600 dark:text-sky-400" />}
        </span>
      </FilterBar>

      {/* Space kept from the first paint, so the table doesn't move when the count arrives. */}
      <div className="min-h-[1.25rem] text-sm text-muted">
        {listCurrent && !showListError && (
          <>Showing {pagination?.total ?? 0} transaction{pagination?.total !== 1 ? 's' : ''} total</>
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
        aria-label="Transactions"
        // Keyboard users can scroll the wide table (Modern Web Guidance `responsive-table`).
        tabIndex={0}
        aria-busy={refreshing || undefined}
      >
        <table className="min-w-full text-sm">
          <caption className="sr-only">Transactions</caption>
          <thead className="table-head">
            <tr>
              <th scope="col" className="px-4 py-2.5">Date</th>
              <th scope="col" className="px-4 py-2.5 text-right">Amount</th>
              <th scope="col" className="px-4 py-2.5">Description</th>
              <th scope="col" className="px-4 py-2.5">Pay method</th>
              <th scope="col" className="px-4 py-2.5">Status</th>
              <th scope="col" className="px-4 py-2.5">Owner</th>
              <th scope="col" className="px-4 py-2.5">Payer</th>
              <th scope="col" className="px-4 py-2.5 text-right">Actions</th>
            </tr>
          </thead>
          <tbody>
            {showListError ? (
              <TableStateRow colSpan={COLUMNS} error={listError} errorTitle="Couldn't load transactions" onRetry={() => void mutate()} retrying={isValidating} />
            ) : firstLoad ? (
              <TableStateRow colSpan={COLUMNS} loading skeletonRows={5} />
            ) : transactions.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS}>{emptyState}</td>
              </tr>
            ) : (
              transactions.map((t) => {
                const isPending = t.status === 'pending';
                const amt = Number(t.amount || 0);
                const isPayer = txPayerId(t) === user?.id;
                const isOwner = t.userId?._id === user?.id;
                // The server rejects a non-admin approving their own self-paid transaction.
                const canApprove = isPending && (isAdmin || (isPayer && !isOwner));
                // Everyone sees every row; only show actions the server allows.
                const showEdit = isAdmin || isOwner || isPayer;
                const showDelete = isAdmin || isOwner;
                const locked = !isPending && !isAdmin;
                const day = txDay(t.date);
                const txName = `${day === '—' ? '' : day} ${t.description || formatMoney(amt)}`.trim();
                const busy = statusBusy[t._id];
                const badge = STATUS_BADGE[t.status] ?? { cls: 'badge-neutral', label: t.status };
                return (
                  <tr key={t._id} className="table-row">
                    <td className="px-4 py-2.5 whitespace-nowrap">{day}</td>
                    <td className={`px-4 py-2.5 text-right tabular-nums whitespace-nowrap ${
                      amt > 0
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : amt < 0
                          ? 'text-red-700 dark:text-red-400'
                          : ''
                    }`}>
                      {formatMoney(amt)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="min-w-[10rem] max-w-xs [overflow-wrap:anywhere]">{t.description || '—'}</div>
                      {/* Notes were only in the edit dialog, which locked rows can't open: shown here for everyone. */}
                      {t.notes?.trim() && (
                        <p className="mt-0.5 max-w-xs whitespace-pre-line text-xs text-muted [overflow-wrap:anywhere]">{t.notes.trim()}</p>
                      )}
                    </td>
                    <td className="px-4 py-2.5">
                      {formatPayMethod(t)}
                      {t.payMethod === 'coin' && t.coinAddress && <CoinAddress address={t.coinAddress} />}
                    </td>
                    <td className="px-4 py-2.5"><span className={badge.cls}>{badge.label}</span></td>
                    <td className="px-4 py-2.5"><NameWithAvatar name={t.ownerName || t.userId?.name} imageUrl={t.ownerImage || t.userId?.image} /></td>
                    <td className="px-4 py-2.5"><NameWithAvatar name={t.payerName || (typeof t.payerId === 'object' ? t.payerId?.name : undefined) || t.ownerName} imageUrl={t.payerImage || (typeof t.payerId === 'object' ? t.payerId?.image : undefined) || t.ownerImage} /></td>
                    <td className="px-4 py-2.5">
                      <div className="flex justify-end gap-1">
                        {showEdit ? (
                          <Button
                            variant="icon"
                            className={iconBtn}
                            icon={<Pencil className="h-4 w-4" aria-hidden />}
                            onClick={() => openEdit(t)}
                            disabled={locked || !!busy}
                            aria-label={`Edit transaction ${txName}`}
                            title={locked ? 'Only pending transactions can be edited' : 'Edit'}
                          />
                        ) : emptySlot}
                        {showDelete ? (
                          <Button
                            variant="icon"
                            className={`${iconBtn} hover:text-red-700 dark:hover:text-red-400`}
                            icon={<Trash2 className="h-4 w-4" aria-hidden />}
                            onClick={() => void remove(t, txName)}
                            disabled={locked || !!busy}
                            aria-label={`Delete transaction ${txName}`}
                            title={locked ? 'Only pending transactions can be deleted' : 'Delete'}
                          />
                        ) : emptySlot}
                        {canApprove ? (
                          <>
                            <Button
                              variant="icon"
                              className={`${iconBtn} hover:text-emerald-700 dark:hover:text-emerald-400`}
                              icon={<CheckCircle className="h-4 w-4" aria-hidden />}
                              onClick={() => void approve(t)}
                              busy={busy === 'approved'}
                              disabled={!!busy}
                              aria-label={`Approve transaction ${txName}`}
                              title="Approve"
                            />
                            <Button
                              variant="icon"
                              className={`${iconBtn} hover:text-red-700 dark:hover:text-red-400`}
                              icon={<XCircle className="h-4 w-4" aria-hidden />}
                              onClick={() => void reject(t, txName)}
                              disabled={!!busy}
                              aria-label={`Reject transaction ${txName}`}
                              title="Reject"
                            />
                          </>
                        ) : (
                          <>
                            {emptySlot}
                            {emptySlot}
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {!showListError && !firstLoad && totals && totals.count > 0 && (
            <tfoot>
              <tr className="border-t border-zinc-200 dark:border-zinc-700 bg-zinc-50/80 dark:bg-zinc-900/50 font-medium">
                <th scope="row" className="px-4 py-2.5 text-left font-medium text-sm text-zinc-700 dark:text-zinc-300">
                  Approved total · {totals.count} transaction{totals.count !== 1 ? 's' : ''}
                </th>
                <td className={`px-4 py-2.5 text-right tabular-nums whitespace-nowrap ${
                  totals.net >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'
                }`}>
                  {formatMoney(totals.net)}
                </td>
                <td colSpan={6} className="px-4 py-2.5 tabular-nums text-muted">
                  Income <span className="text-emerald-700 dark:text-emerald-400">{formatMoney(totals.income)}</span>
                  {' · '}
                  Outcome <span className="text-red-700 dark:text-red-400">{formatMoney(totals.outcome)}</span>
                </td>
              </tr>
            </tfoot>
          )}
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
          label="Transactions pagination"
          loading={isLoading}
        />
      )}

      <Modal
        open={open}
        onClose={requestClose}
        title={editing ? 'Edit transaction' : 'New transaction'}
        busy={save.pending}
        initialFocus={firstFieldRef}
        footer={
          <>
            <Button variant="outline" onClick={requestClose} disabled={save.pending}>
              Cancel
            </Button>
            <Button type="submit" form={`${formId}-form`} busy={save.pending} busyLabel={editing ? 'Saving…' : 'Creating…'}>
              {editing ? 'Save changes' : 'Create transaction'}
            </Button>
          </>
        }
      >
        <form id={`${formId}-form`} className="space-y-4" onSubmit={onSubmit} noValidate>
          {error && <p role="alert" className="alert-error break-words">{error}</p>}
          <div>
            <label htmlFor={`${formId}-date`} className="form-label mb-1 block">Date <span className="text-red-700 dark:text-red-400" aria-hidden>*</span></label>
            <input
              ref={firstFieldRef}
              id={`${formId}-date`}
              className="input"
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              {...errProps('date')}
            />
            {errText('date')}
          </div>
          <div>
            <label htmlFor={`${formId}-amount`} className="form-label mb-1 block">Amount (USD) <span className="text-red-700 dark:text-red-400" aria-hidden>*</span></label>
            {/* type=number keeps a keyboard with a minus key on phones (inputmode=decimal hides it on iOS); the
                text stays as typed ("-", "") and becomes a number on save. */}
            <input
              id={`${formId}-amount`}
              className="input"
              type="number"
              step="0.01"
              placeholder="0.00"
              value={form.amount}
              onChange={(e) => setForm({ ...form, amount: e.target.value })}
              {...errProps('amount')}
              aria-describedby={[fieldErrors.amount ? `${formId}-amount-error` : '', `${formId}-amount-hint`].filter(Boolean).join(' ')}
            />
            <p id={`${formId}-amount-hint`} className="hint mt-1">Positive for money in, negative (with a minus) for money out.</p>
            {errText('amount')}
          </div>
          <div>
            <label htmlFor={`${formId}-description`} className="form-label mb-1 block">Description</label>
            <input
              id={`${formId}-description`}
              className="input"
              placeholder="Description"
              value={form.description}
              onChange={(e) => setForm({ ...form, description: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-notes`} className="form-label mb-1 block">Notes</label>
            <textarea
              id={`${formId}-notes`}
              className="input max-h-60 min-h-[4.5rem] [field-sizing:content]"
              rows={3}
              placeholder="Notes"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>
          <div>
            <label htmlFor={`${formId}-pay-method`} className="form-label mb-1 block">Pay method <span className="text-red-700 dark:text-red-400" aria-hidden>*</span></label>
            <div className="select-wrapper">
              <select
                id={`${formId}-pay-method`}
                className="select focus-ring w-full"
                {...errProps('payMethod')}
                value={form.payMethod}
                onChange={(e) => {
                  const v = e.target.value as '' | PayMethod;
                  setForm({
                    ...form,
                    payMethod: v,
                    cardLast4: v === 'card' ? form.cardLast4 : '',
                    cardLabel: v === 'card' ? form.cardLabel : '',
                    coinAddress: v === 'coin' ? form.coinAddress : '',
                  });
                }}
              >
                <option value="">Select method</option>
                <option value="coin">Coin</option>
                <option value="card">Card</option>
              </select>
            </div>
            {errText('payMethod')}
          </div>
          <div>
            <label htmlFor={`${formId}-payer`} className="form-label mb-1 block">Payer <span className="text-red-700 dark:text-red-400" aria-hidden>*</span></label>
            <div className="select-wrapper">
              <select
                id={`${formId}-payer`}
                className="select focus-ring w-full"
                {...errProps('payerId')}
                aria-describedby={[fieldErrors.payerId ? `${formId}-payerId-error` : '', `${formId}-payer-hint`].filter(Boolean).join(' ')}
                value={form.payerId}
                onChange={(e) => setForm({ ...form, payerId: e.target.value })}
              >
                <option value="">Select payer</option>
                {allUsers.map((u) => (
                  <option key={u._id} value={u._id}>
                    {u.name || u.email}
                    {u._id === user?.id ? ' (you)' : ''}
                    {u.role === 'admin' && u._id !== user?.id ? ' (admin)' : ''}
                  </option>
                ))}
              </select>
            </div>
            {errText('payerId')}
            <p id={`${formId}-payer-hint`} className="hint mt-1">You can request payment from anyone, including yourself.</p>
          </div>
          <div>
            <label htmlFor={`${formId}-billing-cycle`} className="form-label mb-1 block">Billing</label>
            <div className="select-wrapper">
              <select
                id={`${formId}-billing-cycle`}
                className="select focus-ring w-full"
                value={form.billingCycle}
                onChange={(e) => setForm({ ...form, billingCycle: e.target.value as BillingCycle })}
              >
                <option value="monthly">Monthly (remind before next charge)</option>
                <option value="one_time">One-time (no reminder)</option>
              </select>
            </div>
          </div>
          {form.payMethod === 'card' && (
            <>
              <div>
                <label htmlFor={`${formId}-card-last4`} className="form-label mb-1 block">Last 4 digits of card <span className="text-red-700 dark:text-red-400" aria-hidden>*</span></label>
                <input
                  id={`${formId}-card-last4`}
                  className="input"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  placeholder="1234"
                  list={`${formId}-card-hints`}
                  {...errProps('cardLast4')}
                  value={form.cardLast4}
                  onChange={(e) => {
                    const last4 = e.target.value.replace(/\D/g, '').slice(0, 4);
                    const hint = cardHints.find((c) => c.cardLast4 === last4);
                    setForm({
                      ...form,
                      cardLast4: last4,
                      cardLabel: hint?.cardLabel && !form.cardLabel ? hint.cardLabel : form.cardLabel,
                    });
                  }}
                />
                <datalist id={`${formId}-card-hints`}>
                  {cardHints.map((c) => (
                    <option key={c.cardLast4} value={c.cardLast4}>
                      {c.cardLabel ? `${c.cardLabel} · **** ${c.cardLast4}` : `**** ${c.cardLast4}`}
                    </option>
                  ))}
                </datalist>
                {errText('cardLast4')}
              </div>
              <div>
                <label htmlFor={`${formId}-card-label`} className="form-label mb-1 block">Card nickname</label>
                <input
                  id={`${formId}-card-label`}
                  className="input"
                  autoComplete="off"
                  placeholder="Visa personal"
                  value={form.cardLabel}
                  onChange={(e) => setForm({ ...form, cardLabel: e.target.value })}
                />
              </div>
            </>
          )}
          {form.payMethod === 'coin' && (
            <div>
              <label htmlFor={`${formId}-coin-address`} className="form-label mb-1 block">Wallet address</label>
              <input
                id={`${formId}-coin-address`}
                className="input font-mono"
                placeholder="0x… or bc1…"
                maxLength={200}
                autoComplete="off"
                spellCheck={false}
                value={form.coinAddress}
                onChange={(e) => setForm({ ...form, coinAddress: e.target.value })}
                aria-describedby={`${formId}-coin-address-hint`}
              />
              <p id={`${formId}-coin-address-hint`} className="hint mt-1">Optional. The wallet this was paid from or to.</p>
            </div>
          )}
        </form>
      </Modal>

      {confirmDialog}
      {discardDialog}
    </div>
  );
}
