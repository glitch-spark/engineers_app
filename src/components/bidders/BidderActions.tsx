import { useState } from 'react';
import * as api from '../../api/endpoints';
import { ARCHIVE_CONFIRM } from '../../lib/bidsWords';
import { notify } from '../../lib/notify';
import { useAsyncAction } from '../../lib/useAsyncAction';
import ActionMenu from '../ActionMenu';
import Button from '../Button';
import { useConfirmDialog } from '../useConfirmDialog';
import BidderFormModal from './BidderFormModal';
import InviteDialog from './InviteDialog';

/**
 * One bidder's actions with their dialogs. `row` (a list row): the ⋯ menu with Edit, New invite code, Reset login,
 * Archive; an archived bidder offers Restore. (Past weeks is a tab of the bidder page, so there is no History item.)
 * `page` (the bidder page's header): Edit and Invite code (invited) or Reset login (active) are visible buttons, and
 * the ⋯ menu holds only Archive (or Restore).
 *
 * Every request runs once per click: a new invite code is busy ("Creating code…") until it answers (each call mints a
 * code, and the dialog says it is shown only once), and the confirms keep their dialog open and busy until done.
 */
export default function BidderActions({
  bidder,
  onChanged,
  layout = 'row',
}: {
  bidder: api.Bidder;
  onChanged: () => void;
  layout?: 'row' | 'page';
}) {
  const [editing, setEditing] = useState(false);
  const [invite, setInvite] = useState<api.BidderInvite | null>(null);
  const [confirm, confirmDialog] = useConfirmDialog();

  const { run: newInvite, pending: issuing } = useAsyncAction(() => api.newBidderInvite(bidder._id), {
    error: 'Failed to create invite code',
    onSuccess: (fresh) => {
      setInvite(fresh);
      onChanged();
    },
  });

  const resetLogin = async () => {
    let fresh: api.BidderInvite | null = null;
    const done = await confirm({
      title: 'Reset login',
      body: `Reset ${bidder.name}'s login? Their extension stops uploading until they register again with the new code. Their folder and bid history stay.`,
      confirmLabel: 'Reset login',
      tone: 'danger',
      action: async () => {
        fresh = await api.resetBidderLogin(bidder._id);
      },
    });
    if (!done) return;
    setInvite(fresh);
    onChanged();
  };

  const archive = async () => {
    const done = await confirm({
      title: ARCHIVE_CONFIRM.title,
      body: ARCHIVE_CONFIRM.body(bidder.name),
      confirmLabel: ARCHIVE_CONFIRM.confirmLabel,
      tone: ARCHIVE_CONFIRM.tone,
      action: () => api.archiveBidder(bidder._id),
    });
    if (!done) return;
    notify.success(`${bidder.name} archived`);
    onChanged();
  };

  const restore = async () => {
    const done = await confirm({
      title: 'Restore bidder',
      body: bidder.registeredAt
        ? `Restore ${bidder.name}? They're back in lists and reports, and sign in to the extension again with their username and password.`
        : `Restore ${bidder.name}? They're back in lists and reports. Use New invite code so they can register the extension.`,
      confirmLabel: 'Restore',
      tone: 'default',
      action: () => api.restoreBidder(bidder._id),
    });
    if (!done) return;
    notify.success(`${bidder.name} restored`);
    onChanged();
  };

  const items = bidder.archivedAt
    ? [{ label: 'Restore', onSelect: () => void restore() }]
    : [
        { label: 'Edit', onSelect: () => setEditing(true) },
        ...(bidder.status === 'invited' ? [{ label: 'New invite code', busy: issuing, onSelect: () => void newInvite() }] : []),
        ...(bidder.status === 'active' ? [{ label: 'Reset login', onSelect: () => void resetLogin() }] : []),
        { label: 'Archive', danger: true, onSelect: () => void archive() },
      ];

  const archived = !!bidder.archivedAt;
  const menu = layout === 'page'
    ? (
      <div className="flex flex-wrap items-center gap-2">
        {!archived && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>Edit</Button>
        )}
        {!archived && bidder.status === 'invited' && (
          <Button variant="outline" size="sm" busy={issuing} busyLabel="Creating code…" onClick={() => void newInvite()}>
            Invite code
          </Button>
        )}
        {!archived && bidder.status === 'active' && (
          <Button variant="outline" size="sm" onClick={() => void resetLogin()}>Reset login</Button>
        )}
        <ActionMenu
          label={`More actions for ${bidder.name}`}
          items={archived
            ? [{ label: 'Restore', onSelect: () => void restore() }]
            : [{ label: 'Archive', danger: true, onSelect: () => void archive() }]}
        />
      </div>
    )
    : <ActionMenu label={`Actions for ${bidder.name}`} items={items} busy={issuing} />;

  return (
    <>
      {menu}

      <BidderFormModal
        open={editing}
        bidder={bidder}
        onClose={() => setEditing(false)}
        onSaved={(fresh) => {
          setEditing(false);
          if (fresh) setInvite(fresh);
          onChanged();
        }}
      />

      <InviteDialog open={!!invite} bidderName={bidder.name} invite={invite} onClose={() => setInvite(null)} />

      {confirmDialog}
    </>
  );
}
