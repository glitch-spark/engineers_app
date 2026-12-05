import { useEffect, useRef, useState } from 'react';
import { ExternalLink, FileText, Trash2, Upload } from 'lucide-react';
import { useAuth } from '../../auth/useAuth';
import * as api from '../../api/endpoints';
import { messageOf, notify } from '../../lib/notify';
import { OFFER_DOC_EXTENSIONS, OFFER_STATUSES, checkOfferFile } from '../../lib/offerFilters';
import SidePanel from '../SidePanel';
import ConfirmDialog from '../ConfirmDialog';
import Select from '../Select';

export type OfferCreate = { interviewId: string; roundId?: string | null };

type Form = {
  companyName: string;
  companyUrl: string;
  roleTitle: string;
  salaryAmount: string;
  salaryCurrency: string;
  salaryPeriod: 'hourly' | 'yearly';
  bonusEquityNotes: string;
  startDate: string;
  status: api.OfferStatus;
  notes: string;
};

const EMPTY: Form = {
  companyName: '', companyUrl: '', roleTitle: '', salaryAmount: '', salaryCurrency: 'USD', salaryPeriod: 'yearly',
  bonusEquityNotes: '', startDate: '', status: 'received', notes: '',
};

const fromOffer = (o: api.Offer): Form => ({
  companyName: o.companyName, companyUrl: o.companyUrl ?? '', roleTitle: o.roleTitle,
  salaryAmount: o.salaryAmount == null ? '' : String(o.salaryAmount), salaryCurrency: o.salaryCurrency || 'USD',
  salaryPeriod: o.salaryPeriod, bonusEquityNotes: o.bonusEquityNotes, startDate: o.startDate ?? '',
  status: o.status, notes: o.notes,
});

const ownerIdOf = (o: api.Offer) => (typeof o.createdBy === 'object' ? o.createdBy?._id : o.createdBy);

const fmtSize = (n: number) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

/** View/edit one offer, or (with `create`) start a new one from an interview round. */
export default function OfferPanel({
  offer,
  create,
  onClose,
  onSaved,
  onArchived,
}: {
  offer: api.Offer | null;
  create: OfferCreate | null;
  onClose: () => void;
  /** After a save, upload or delete of a document: the fresh offer. */
  onSaved: (offer: api.Offer) => void;
  onArchived: () => void;
}) {
  const { user } = useAuth();
  const open = !!offer || !!create;
  const [cur, setCur] = useState<api.Offer | null>(offer);
  const [form, setForm] = useState<Form>(offer ? fromOffer(offer) : EMPTY);
  const [base, setBase] = useState<Form>(offer ? fromOffer(offer) : EMPTY);
  const [loadingIv, setLoadingIv] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [confirm, setConfirm] = useState<'archive' | { docId: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const key = offer?._id ?? (create ? `new:${create.interviewId}:${create.roundId ?? ''}` : '');
  useEffect(() => {
    setLoadError('');
    setCur(offer);
    const f = offer ? fromOffer(offer) : EMPTY;
    setForm(f);
    setBase(f);
    setConfirm(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  // Create mode: prefill company, role and link from the interview.
  useEffect(() => {
    if (offer || !create) return;
    let live = true;
    setLoadingIv(true);
    setLoadError('');
    api.getInterview(create.interviewId)
      .then((iv) => {
        if (!live) return;
        if (iv.summaryOnly) {
          setLoadError('You can only add offers to your own interviews.');
          return;
        }
        const str = (v: unknown) => (typeof v === 'string' ? v : '');
        const next: Form = {
          ...EMPTY,
          companyName: str(iv.companyName),
          roleTitle: str(iv.appliedPosition),
          companyUrl: str(iv.companyUrl) || str(iv.jobUrl),
        };
        setForm(next);
        setBase(next);
      })
      .catch((err) => {
        if (live) setLoadError(messageOf(err, 'Failed to load the interview.'));
      })
      .finally(() => { if (live) setLoadingIv(false); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const canEdit = !cur
    ? true
    : user?.role === 'admin' || (!!user && ownerIdOf(cur) === user.id);
  const dirty = canEdit && JSON.stringify(form) !== JSON.stringify(base);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));

  const currencyOk = /^[A-Za-z]{3}$/.test(form.salaryCurrency.trim());
  const amountNum = form.salaryAmount.trim() === '' ? null : Number(form.salaryAmount);
  const amountOk = amountNum === null || (Number.isFinite(amountNum) && amountNum >= 0);
  const problem = !form.companyName.trim()
    ? 'Company name is required.'
    : !form.roleTitle.trim()
      ? 'Role is required.'
      : !currencyOk
        ? 'Currency is 3 letters, like USD.'
        : !amountOk
          ? 'Salary must be a positive number.'
          : '';

  const save = async () => {
    if (problem) return;
    const body: api.OfferInput = {
      companyName: form.companyName.trim(),
      companyUrl: form.companyUrl.trim() || null,
      roleTitle: form.roleTitle.trim(),
      salaryAmount: amountNum,
      salaryCurrency: form.salaryCurrency.trim().toUpperCase(),
      salaryPeriod: form.salaryPeriod,
      bonusEquityNotes: form.bonusEquityNotes,
      startDate: form.startDate || null,
      status: form.status,
      notes: form.notes,
    };
    setSaving(true);
    try {
      const saved = cur
        ? await api.updateOffer(cur._id, body)
        : await api.createOffer({ ...body, interviewId: create!.interviewId, roundId: create!.roundId ?? null });
      notify.success(cur ? 'Offer saved' : 'Offer added');
      setCur(saved);
      const f = fromOffer(saved);
      setForm(f);
      setBase(f);
      onSaved(saved);
    } catch (err) {
      notify.error(err, 'Failed to save the offer');
    } finally {
      setSaving(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file || !cur) return;
    const bad = checkOfferFile(file);
    if (bad) {
      notify.error(bad);
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setUploading(true);
    try {
      const saved = await api.uploadOfferDocument(cur._id, file);
      setCur((c) => (c ? { ...c, documents: saved.documents } : saved));
      notify.success('Document added');
      onSaved(saved);
    } catch (err) {
      notify.error(err, 'Failed to upload the document');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const openDoc = async (docId: string) => {
    if (!cur) return;
    try {
      const { url } = await api.getOfferDocumentUrl(cur._id, docId);
      window.open(url, '_blank', 'noopener');
    } catch (err) {
      notify.error(err, 'Failed to open the document');
    }
  };

  const confirmAction = async () => {
    if (!cur || !confirm) return;
    setBusy(true);
    try {
      if (confirm === 'archive') {
        await api.deleteOffer(cur._id);
        notify.success('Offer archived');
        setConfirm(null);
        onArchived();
      } else {
        const saved = await api.deleteOfferDocument(cur._id, confirm.docId);
        setCur((c) => (c ? { ...c, documents: saved.documents } : saved));
        notify.success('Document deleted');
        setConfirm(null);
        onSaved(saved);
      }
    } catch (err) {
      notify.error(err, confirm === 'archive' ? 'Failed to archive the offer' : 'Failed to delete the document');
    } finally {
      setBusy(false);
    }
  };

  const ro = !canEdit || !!loadError;
  const title = cur ? `${cur.companyName || 'Offer'}${cur.roleTitle ? ` · ${cur.roleTitle}` : ''}` : 'New offer';

  return (
    <>
      <SidePanel
        open={open}
        title={title}
        subtitle={cur?.accountName ?? undefined}
        onClose={onClose}
        dirty={dirty}
        footer={
          loadError ? (
            <button type="button" className="btn-outline text-sm" onClick={onClose}>Close</button>
          ) : ro ? (
            <span className="mr-auto text-xs text-muted">View only</span>
          ) : (
            <>
              {cur && (
                <button type="button" className="btn-outline mr-auto text-sm text-red-600 dark:text-red-400" onClick={() => setConfirm('archive')}>
                  Archive offer
                </button>
              )}
              {problem && dirty && <span className="text-xs text-muted">{problem}</span>}
              <button type="button" className="btn-outline text-sm" onClick={onClose}>Close</button>
              <button type="button" className="btn text-sm" onClick={save} disabled={saving || loadingIv || !!loadError || !!problem || (!!cur && !dirty)}>
                {saving ? 'Saving…' : cur ? 'Save' : 'Add offer'}
              </button>
            </>
          )
        }
      >
        <div className="space-y-4">
          {loadError && (
            <p role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
              {loadError}
            </p>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="offer-company" className="form-label mb-1 block">Company</label>
              <input id="offer-company" maxLength={255} className="input w-full" value={form.companyName} disabled={ro} onChange={(e) => set('companyName', e.target.value)} />
            </div>
            <div>
              <label htmlFor="offer-role" className="form-label mb-1 block">Role</label>
              <input id="offer-role" maxLength={255} className="input w-full" value={form.roleTitle} disabled={ro} onChange={(e) => set('roleTitle', e.target.value)} />
            </div>
          </div>
          <div>
            <label htmlFor="offer-url" className="form-label mb-1 block">Company URL</label>
            <input id="offer-url" type="url" maxLength={2000} className="input w-full" placeholder="https://" value={form.companyUrl} disabled={ro} onChange={(e) => set('companyUrl', e.target.value)} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="offer-amount" className="form-label mb-1 block">Salary</label>
              <input id="offer-amount" type="number" min={0} step="any" inputMode="decimal" className="input w-full" value={form.salaryAmount} disabled={ro} onChange={(e) => set('salaryAmount', e.target.value)} />
            </div>
            <div>
              <label htmlFor="offer-currency" className="form-label mb-1 block">Currency</label>
              <input id="offer-currency" maxLength={3} className="input w-full uppercase" value={form.salaryCurrency} disabled={ro} onChange={(e) => set('salaryCurrency', e.target.value)} />
            </div>
            <div>
              <label htmlFor="offer-period" className="form-label mb-1 block">Period</label>
              <Select
                id="offer-period"
                value={form.salaryPeriod}
                onChange={(v) => set('salaryPeriod', v as Form['salaryPeriod'])}
                options={[{ value: 'yearly', label: 'Yearly' }, { value: 'hourly', label: 'Hourly' }]}
                disabled={ro}
                className="w-full"
              />
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="offer-status" className="form-label mb-1 block">Status</label>
              <Select
                id="offer-status"
                value={form.status}
                onChange={(v) => set('status', v as api.OfferStatus)}
                options={OFFER_STATUSES}
                disabled={ro}
                className="w-full"
              />
            </div>
            <div>
              <label htmlFor="offer-start" className="form-label mb-1 block">Start date</label>
              <input id="offer-start" type="date" className="input w-full" value={form.startDate} disabled={ro} onChange={(e) => set('startDate', e.target.value)} />
            </div>
          </div>
          <div>
            <label htmlFor="offer-bonus" className="form-label mb-1 block">Bonus / equity</label>
            <textarea id="offer-bonus" rows={2} maxLength={4000} className="input w-full" value={form.bonusEquityNotes} disabled={ro} onChange={(e) => set('bonusEquityNotes', e.target.value)} />
          </div>
          <div>
            <label htmlFor="offer-notes" className="form-label mb-1 block">Notes</label>
            <textarea id="offer-notes" rows={4} maxLength={8000} className="input w-full" value={form.notes} disabled={ro} onChange={(e) => set('notes', e.target.value)} />
          </div>

          <section aria-labelledby="offer-docs" className="border-t border-zinc-200 pt-4 dark:border-zinc-800">
            <div className="flex items-center justify-between gap-2">
              <h3 id="offer-docs" className="text-sm font-semibold text-strong">Documents</h3>
              {cur && canEdit && (
                <>
                  <input
                    ref={fileRef}
                    type="file"
                    className="sr-only"
                    aria-label="Upload a document"
                    accept={OFFER_DOC_EXTENSIONS.map((e) => `.${e}`).join(',')}
                    onChange={(e) => void upload(e.target.files?.[0])}
                  />
                  <button type="button" className="btn-outline btn-sm" disabled={uploading} onClick={() => fileRef.current?.click()}>
                    <Upload size={14} aria-hidden /> {uploading ? 'Uploading…' : 'Upload'}
                  </button>
                </>
              )}
            </div>
            {!cur ? (
              <p className="hint mt-2">Save the offer first, then add documents.</p>
            ) : cur.documents.length === 0 ? (
              <p className="hint mt-2">No documents. PDF, Word, image or text, up to 20 MB each.</p>
            ) : (
              <ul className="row-divider mt-2">
                {cur.documents.map((d) => (
                  <li key={d.id} className="flex items-center gap-2 py-2 text-sm">
                    <FileText size={14} aria-hidden className="shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate" title={d.filename}>{d.filename}</span>
                    <span className="text-xs text-muted">{fmtSize(d.size)}</span>
                    <button type="button" className="btn-icon" title="Open" aria-label={`Open ${d.filename}`} onClick={() => void openDoc(d.id)}>
                      <ExternalLink size={14} aria-hidden />
                    </button>
                    {canEdit && (
                      <button type="button" className="btn-icon" title="Delete" aria-label={`Delete ${d.filename}`} onClick={() => setConfirm({ docId: d.id, name: d.filename })}>
                        <Trash2 size={14} aria-hidden />
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </SidePanel>

      <ConfirmDialog
        open={!!confirm}
        title={confirm === 'archive' ? 'Archive offer?' : 'Delete document?'}
        body={confirm === 'archive'
          ? 'The offer leaves the list. Its documents are kept.'
          : confirm ? `Deletes ${confirm.name}. This cannot be undone.` : ''}
        confirmLabel={confirm === 'archive' ? 'Archive' : 'Delete'}
        busy={busy}
        onConfirm={() => void confirmAction()}
        onCancel={() => setConfirm(null)}
      />
    </>
  );
}
