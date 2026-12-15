import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import useSWR from 'swr';
import { Bell, CalendarDays, Coins, CreditCard, Zap } from 'lucide-react';
import * as api from '../api/endpoints';
import type { AppAlert } from '../api/endpoints';
import { notify } from '../lib/notify';
import { useAsyncAction } from '../lib/useAsyncAction';
import { inertWhile, usePresence } from '../lib/motion';
import { useConfirmDialog } from './useConfirmDialog';
import { EmptyState, ErrorState, LoadingState } from './states';
import Spinner from './Spinner';

const UNREAD_KEY = 'alerts-unread';
const LIST_KEY = 'alerts-list';
/** Same as `--dropdown-close-dur` in index.css. */
const INBOX_CLOSE_MS = 150;

const ACTION_HINT: Record<string, string> = {
  paid: 'Paid this month — skip reminder',
  go: 'Log this month’s charge',
  stop: 'Stop reminders for this subscription',
};

function KindIcon({ alert }: { alert: AppAlert }) {
  const cls = 'h-3.5 w-3.5 shrink-0 text-zinc-500 dark:text-zinc-400';
  const { kind } = alert;
  if (kind === 'card_renewal') {
    // A monthly coin payment raises the same renewal alert as a card; its icon says which.
    return alert.meta?.payMethod === 'coin' ? <Coins className={cls} aria-hidden /> : <CreditCard className={cls} aria-hidden />;
  }
  if (kind === 'weekly_plan') return <CalendarDays className={cls} aria-hidden />;
  return <Zap className={cls} aria-hidden />;
}

function displayTitle(alert: AppAlert | undefined | null): string {
  const title = alert?.title;
  if (!title) return '';
  return title.replace(/\s*·\s*\*{0,4}\s*\d{4}\s*$/, '').trim() || title;
}

function resolutionLabel(resolution?: AppAlert['resolution']): string | null {
  if (resolution === 'paid') return 'Paid this month';
  if (resolution === 'stopped') return 'Stopped';
  if (resolution === 'opened') return 'Opened';
  return null;
}

export default function AlertsPopover() {
  const navigate = useNavigate();
  const panelId = useId();
  const [open, setOpen] = useState(false);
  const { mounted, closing, phase } = usePresence(open, INBOX_CLOSE_MS);
  /** `${alertId}:${key}` of the action whose request is running (one at a time per inbox). */
  const [runningAction, setRunningAction] = useState<string | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const panelRef = useRef<HTMLDivElement | null>(null);

  const { data: unreadData, mutate: mutateUnread } = useSWR(UNREAD_KEY, api.alertsUnreadCount, {
    refreshInterval: 30_000,
  });
  const unread = unreadData?.count ?? 0;

  const { data: list, error: listError, isValidating: listValidating, mutate: mutateList } = useSWR(
    open ? LIST_KEY : null,
    api.listAlerts,
  );
  const alerts = list?.alerts ?? [];

  /** `returnFocus` is false when focus has already moved elsewhere (outside click, Tab away, confirm dialog). */
  const closeInbox = (returnFocus = true) => {
    if (!open) return;
    setOpen(false);
    if (returnFocus) btnRef.current?.focus();
  };

  // Move focus into the popover when it opens so keyboard/SR users land in it (WCAG 2.4.3).
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => panelRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) closeInbox(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeInbox();
    };
    document.addEventListener('click', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('click', onDoc);
      document.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const refreshCounts = () => {
    void mutateUnread();
    void mutateList();
  };

  const { run: runAction } = useAsyncAction(
    async (alert: AppAlert, key: string) => {
      setRunningAction(`${alert._id}:${key}`);
      try {
        await api.runAlertAction(alert._id, key);
        refreshCounts();
      } finally {
        setRunningAction(null);
      }
    },
    { error: "Couldn't update the alert" },
  );

  // "Log" / "Open": go to the page at once; marking the alert opened happens on the way (nothing waits for it).
  const go = (alert: AppAlert) => {
    if (alert.href) {
      closeInbox();
      navigate(alert.href);
      api.runAlertAction(alert._id, 'go').then(refreshCounts, (err) => notify.error(err, "Couldn't update the alert"));
      return;
    }
    void runAction(alert, 'go');
  };

  // Skip month / Stop reminders change the subscription: ask first, in the app's dialog (it shows the request's
  // progress and keeps the inbox's place). Focus goes back to the bell when the dialog closes.
  const ask = async (alert: AppAlert, key: 'paid' | 'stop') => {
    closeInbox(false);
    const name = displayTitle(alert);
    const done = await confirm({
      title: key === 'stop' ? 'Stop this reminder?' : 'Skip this month?',
      body: key === 'paid'
        ? `No transaction will be created. ${name} won’t remind you again until next month.`
        : `Reminders for ${name} will stop. Log another monthly charge to turn them back on.`,
      confirmLabel: key === 'paid' ? 'Skip month' : 'Stop reminders',
      tone: key === 'stop' ? 'danger' : 'default',
      fallbackFocus: btnRef, // the inbox that opened the question has closed: focus returns to the bell
      action: () => api.runAlertAction(alert._id, key),
    });
    if (done) refreshCounts();
  };

  const onAction = (alert: AppAlert, key: string) => {
    if (key === 'paid' || key === 'stop') void ask(alert, key);
    else if (key === 'go') go(alert);
    else void runAction(alert, key);
  };

  const markAll = useAsyncAction(
    async () => {
      await api.markAllAlertsRead();
      refreshCounts();
    },
    { error: "Couldn't mark the alerts read" },
  );

  const panelClass = [
    't-dropdown fixed inset-x-2 top-16 z-50 overflow-hidden sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[22.5rem] rounded-lg border border-zinc-200/80 bg-white shadow-modal dark:border-zinc-800 dark:bg-zinc-950 dark:shadow-none',
    phase,
  ].filter(Boolean).join(' ');

  return (
    <div
      className="relative"
      ref={wrapRef}
      onBlur={(e) => {
        // Tabbing out of the popover closes it without pulling focus back.
        const next = e.relatedTarget as Node | null;
        if (open && next && !wrapRef.current?.contains(next)) closeInbox(false);
      }}
    >
      <button
        ref={btnRef}
        type="button"
        className="shell-icon-btn relative"
        aria-label={unread > 0 ? `Alerts, ${unread} unread` : 'Alerts'}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          if (open) closeInbox();
          else setOpen(true);
        }}
      >
        <Bell className="h-4 w-4" aria-hidden />
        <span className="t-badge" data-open={unread > 0 ? 'true' : 'false'}>
          <span className="t-badge-dot">{unread > 9 ? '9+' : unread || ''}</span>
        </span>
      </button>
      {/* Announces changes to the polled unread count (WCAG 4.1.3). */}
      <span role="status" className="sr-only">
        {unread > 0 ? `${unread} unread alert${unread === 1 ? '' : 's'}` : ''}
      </span>

      {mounted && (
        <div
          ref={panelRef}
          tabIndex={-1}
          id={panelId}
          role="dialog"
          aria-label="Alerts"
          data-origin="top-right"
          className={panelClass}
          {...inertWhile(closing)}
        >
          <div className="flex items-center justify-between px-3 py-2.5">
            <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">Alerts</p>
            {unread > 0 && (
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded text-micro font-medium text-zinc-600 hover:text-zinc-900 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress dark:text-zinc-400 dark:hover:text-zinc-100"
                onClick={() => void markAll.run()}
                disabled={markAll.pending}
                aria-busy={markAll.pending || undefined}
              >
                {markAll.pending && <Spinner size="xs" />}
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-[24rem] overflow-y-auto overscroll-contain border-t border-zinc-100 dark:border-zinc-800">
            {listError && !list ? (
              <ErrorState
                compact
                title="Couldn't load alerts"
                error={listError}
                onRetry={() => void mutateList()}
                retrying={listValidating}
              />
            ) : !list ? (
              <LoadingState size="sm" label="Loading alerts…" />
            ) : alerts.length === 0 ? (
              <EmptyState compact title="You're all caught up" description="New alerts show up here." />
            ) : (
              <ul>
                {alerts.map((alert) => {
                  const status = resolutionLabel(alert.resolution);
                  const last4 = typeof alert.meta?.cardLast4 === 'string' ? alert.meta.cardLast4 : null;
                  // A coin payment has no card: its wallet's last characters tell two of them apart.
                  const coinTail = alert.meta?.payMethod === 'coin' && typeof alert.meta?.coinTail === 'string' ? alert.meta.coinTail : null;
                  // A lone action (e.g. weekly plan) sizes to its label; the 3-col grid clips it.
                  const singleAction = alert.actions?.length === 1;
                  return (
                    <li
                      key={alert._id}
                      className={`border-t border-zinc-100 px-3 py-2.5 first:border-t-0 dark:border-zinc-800 ${
                        alert.unread ? 'bg-zinc-50/80 dark:bg-zinc-900/50' : ''
                      }`}
                    >
                      <div className="flex gap-2.5">
                        <div className="mt-0.5">
                          <KindIcon alert={alert} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-start justify-between gap-2">
                            <p className="min-w-0 break-words text-sm font-medium leading-snug text-zinc-900 dark:text-zinc-100">
                              {displayTitle(alert)}
                              {last4 ? <span className="ml-1.5 font-mono text-micro font-normal text-zinc-500 dark:text-zinc-400">****{last4}</span> : null}
                              {coinTail ? <span className="ml-1.5 font-mono text-micro font-normal text-zinc-500 dark:text-zinc-400">…{coinTail}</span> : null}
                            </p>
                            {alert.unread && (
                              <>
                                <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" aria-hidden />
                                <span className="sr-only">Unread</span>
                              </>
                            )}
                          </div>
                          {status && (
                            <p className="mt-0.5 text-micro font-medium text-zinc-600 dark:text-zinc-400">{status}</p>
                          )}
                          {alert.body && !status && (
                            // User text (a note, a card label) can hold a very long word: wrap it inside the box.
                            <p className="mt-0.5 break-words text-xs leading-snug text-zinc-600 dark:text-zinc-400">{alert.body}</p>
                          )}
                          {alert.actions && alert.actions.length > 0 && (
                            <div className={singleAction ? 'mt-2 flex' : 'mt-2 grid grid-cols-3 gap-1'}>
                              {alert.actions.map((action) => {
                                const busy = runningAction === `${alert._id}:${action.key}`;
                                return (
                                  <button
                                    key={action.key}
                                    type="button"
                                    title={(alert.kind === 'card_renewal' && ACTION_HINT[action.key]) || action.label}
                                    aria-label={(alert.kind === 'card_renewal' && ACTION_HINT[action.key]) || action.label}
                                    className={[
                                      action.key === 'go' ? 'alert-action alert-action-primary' : 'alert-action',
                                      'gap-1 disabled:cursor-not-allowed disabled:opacity-50 aria-busy:cursor-progress',
                                      singleAction ? 'px-3' : '',
                                    ].filter(Boolean).join(' ')}
                                    disabled={runningAction !== null}
                                    aria-busy={busy || undefined}
                                    onClick={() => onAction(alert, action.key)}
                                  >
                                    {busy && <Spinner size="xs" />}
                                    {action.label}
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {confirmDialog}
    </div>
  );
}
