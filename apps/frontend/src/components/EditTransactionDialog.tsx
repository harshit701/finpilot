import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError } from '../api/client';
import type { Category, CategoryType } from '../api/categories';
import { deleteTransaction, updateTransaction, type Transaction, type TransactionPatch } from '../api/transactions';
import { rememberMerchant } from '../api/merchants';
import { MERCHANT_COPY } from '../merchants/copy';
import { DecoderPanel } from '../decoder/DecoderPanel';
import { formatDay, todayInIST } from '../dates';
import { formatRupees, paiseToRupees, parseAmount } from '../money';
import { entryKindLabel, entryKindShort } from '../pages/categoryCopy';
import { DatePicker } from './DatePicker';
import { Select } from './Select';
import { editCategoryOptions, initialEditCategory } from './categoryOptions';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href]';

/** Escape closes; Tab wraps inside the dialog so focus never lands behind it. */
function dialogKeys(e: KeyboardEvent<HTMLElement>, onEscape: () => void) {
  if (e.key === 'Escape') {
    e.stopPropagation();
    onEscape();
    return;
  }
  if (e.key !== 'Tab') return;
  const nodes = Array.from(e.currentTarget.querySelectorAll<HTMLElement>(FOCUSABLE));
  if (nodes.length === 0) return;
  const first = nodes[0];
  const last = nodes[nodes.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && active === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

const GENERIC = 'That did not go through. Check your connection and try again.';

function errorText(err: unknown) {
  return err instanceof ApiError && err.status >= 400 && err.status < 500 ? err.message : GENERIC;
}

interface Props {
  txn: Transaction;
  /** Every category the person has; the dialog offers those that can hold this entry. */
  categories: Category[];
  onClose: () => void;
  onSaved: (updated: Transaction) => void;
  onDeleted: (txn: Transaction) => void;
  /** The entry no longer exists (deleted elsewhere). */
  onGone: () => void;
  /** A category the person picked turned out to be gone; refresh the list. */
  onCategoriesStale: () => void;
}

/** The kind of the entry's category, if it still exists. */
function kindOf(categories: Category[], id: string | null): CategoryType | undefined {
  return id ? categories.find((c) => c.id === id)?.type : undefined;
}

export function EditTransactionDialog({
  txn,
  categories,
  onClose,
  onSaved,
  onDeleted,
  onGone,
  onCategoriesStale,
}: Props) {
  const options = editCategoryOptions(txn.direction, categories);
  const initialCategory = initialEditCategory(txn, categories);

  const [amount, setAmount] = useState(paiseToRupees(txn.amountMinor));
  const [date, setDate] = useState(txn.date);
  const [categoryId, setCategoryId] = useState(initialCategory);
  const [note, setNote] = useState(txn.note ?? '');
  const [amountError, setAmountError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirming, setConfirming] = useState(false);
  // Story 12.1: the saved entry, held while the person is asked whether the
  // new category should apply to this merchant from now on.
  const [asking, setAsking] = useState<Transaction | null>(null);

  const amountRef = useRef<HTMLInputElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  const inFlight = useRef(false);

  useEffect(() => {
    amountRef.current?.focus();
  }, []);

  /** Closes, then puts focus back on the row (or somewhere sensible if the row is gone). */
  const finish = (after: () => void) => {
    const el = opener.current;
    after();
    setTimeout(() => {
      if (el instanceof HTMLElement && el.isConnected) el.focus();
      else document.getElementById('history-search')?.focus();
    }, 0);
  };
  const close = () => finish(onClose);

  const kind = kindOf(categories, txn.categoryId);
  const today = todayInIST();

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;
    setFormError(null);

    const parsed = parseAmount(amount);
    if (!parsed.ok) {
      setAmountError(parsed.message);
      amountRef.current?.focus();
      return;
    }
    setAmountError(null);

    if (!date) {
      setFormError('Choose a date for this entry.');
      return;
    }

    const patch: TransactionPatch = {};
    if (parsed.paise !== txn.amountMinor) patch.amountMinor = parsed.paise;
    if (date !== txn.date) patch.date = date;
    if (categoryId !== initialCategory) patch.categoryId = categoryId || null;
    const nextNote = note.trim() || null;
    if (nextNote !== txn.note) patch.note = nextNote;

    if (Object.keys(patch).length === 0) {
      close();
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    try {
      const updated = await updateTransaction(txn.id, patch);
      if (updated.memoryPrompt) setAsking(updated);
      else finish(() => onSaved(updated));
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        if (/categor/i.test(err.message)) {
          setCategoryId('');
          setFormError(
            'That category no longer exists. It may have been deleted somewhere else. The list has been refreshed, so you can pick another or leave this uncategorised.',
          );
          onCategoriesStale();
        } else {
          finish(onGone);
        }
      } else {
        setFormError(errorText(err));
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? 'Uncategorised';

  const answer = async (yes: boolean) => {
    const saved = asking;
    const prompt = saved?.memoryPrompt;
    if (!saved || !prompt) return;
    if (yes) {
      try {
        await rememberMerchant(prompt.merchantKey, saved.direction, prompt.newCategoryId);
      } catch {
        // The entry itself is saved either way; memory simply stays as it was.
      }
    }
    finish(() => onSaved(saved));
  };

  if (asking?.memoryPrompt) {
    const prompt = asking.memoryPrompt;
    return (
      <div className="modal-backdrop">
        <div className="modal card" role="dialog" aria-modal="true" aria-labelledby="memory-ask-title">
          <b id="memory-ask-title">{MERCHANT_COPY.askTitle}</b>
          <p className="muted">{MERCHANT_COPY.askBody(prompt.merchantKey, categoryName(prompt.newCategoryId))}</p>
          <div className="edit-actions">
            <span />
            <span className="edit-actions-end">
              <button type="button" className="link-btn" onClick={() => void answer(false)}>
                {MERCHANT_COPY.askNo}
              </button>
              <button type="button" className="edit-save" autoFocus onClick={() => void answer(true)}>
                {MERCHANT_COPY.askYes}
              </button>
            </span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        className="modal-backdrop"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) close();
        }}
      >
        <form
          className="modal card edit-dialog"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-title"
          onSubmit={save}
          noValidate
          onKeyDown={(e) => dialogKeys(e, close)}
          aria-hidden={confirming ? true : undefined}
          inert={confirming}
        >
          <b className="num" id="edit-title" style={{ fontSize: 18 }}>
            Edit entry
          </b>
          <p className="muted edit-kind">{entryKindLabel(kind, txn.direction)}</p>

          <div className="field">
            <label htmlFor="edit-amount">Amount</label>
            <div className="amount-box">
              <span aria-hidden="true">₹</span>
              <input
                id="edit-amount"
                ref={amountRef}
                className="num"
                inputMode="decimal"
                autoComplete="off"
                value={amount}
                aria-invalid={amountError ? true : undefined}
                aria-describedby={amountError ? 'edit-amount-error' : undefined}
                onChange={(e) => {
                  setAmount(e.target.value);
                  setAmountError(null);
                }}
              />
            </div>
            {amountError && (
              <p id="edit-amount-error" className="field-error" role="alert">
                {amountError}
              </p>
            )}

            <label htmlFor="edit-date">Date</label>
            <DatePicker id="edit-date" min="2000-01-01" max={today} value={date} onChange={setDate} />

            <label htmlFor="edit-category">Category</label>
            <Select
              id="edit-category"
              value={categoryId}
              onChange={setCategoryId}
              options={options}
            />

            <label htmlFor="edit-note">
              Note <span className="muted">(optional)</span>
            </label>
            <input
              id="edit-note"
              maxLength={200}
              autoComplete="off"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            {txn.hasStatementCode && <DecoderPanel transactionId={txn.id} />}
          </div>

          {formError && (
            <p className="form-error" role="alert">
              {formError}
            </p>
          )}

          <div className="edit-actions">
            <button type="button" className="link-btn" ref={deleteRef} onClick={() => setConfirming(true)}>
              Delete
            </button>
            <span className="edit-actions-end">
              <button type="button" className="link-btn" onClick={close}>
                Cancel
              </button>
              <button type="submit" className="edit-save" disabled={submitting}>
                {submitting ? 'Saving…' : 'Save'}
              </button>
            </span>
          </div>
        </form>
      </div>

      {confirming && (
        <DeleteConfirm
          txn={txn}
          categoryLabel={categoryName(txn.categoryId)}
          kindText={entryKindShort(kind, txn.direction)}
          onCancel={() => {
            setConfirming(false);
            setTimeout(() => deleteRef.current?.focus(), 0);
          }}
          onDeleted={() => finish(() => onDeleted(txn))}
          onGone={() => finish(onGone)}
        />
      )}
    </>
  );
}

function DeleteConfirm({
  txn,
  categoryLabel,
  kindText,
  onCancel,
  onDeleted,
  onGone,
}: {
  txn: Transaction;
  categoryLabel: string;
  kindText: string;
  onCancel: () => void;
  onDeleted: () => void;
  onGone: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const keepRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    keepRef.current?.focus();
  }, []);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await deleteTransaction(txn.id);
      onDeleted();
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        onGone();
        return;
      }
      setError(errorText(err));
      setBusy(false);
    }
  };

  return (
    <div
      className="modal-backdrop confirm-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        className="modal card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-entry-title"
        aria-describedby="delete-entry-body"
        onKeyDown={(e) => dialogKeys(e, onCancel)}
      >
        <b className="num" id="delete-entry-title" style={{ fontSize: 18 }}>
          Delete this entry?
        </b>
        <div id="delete-entry-body">
          <p className="muted" style={{ lineHeight: 1.5, margin: '8px 0' }}>
            This will remove:
          </p>
          <dl className="delete-facts">
            <dt>Amount</dt>
            <dd className="num">
              {formatRupees(txn.amountMinor)} ({kindText})
            </dd>
            <dt>Date</dt>
            <dd>{formatDay(txn.date)}</dd>
            <dt>Category</dt>
            <dd>{categoryLabel}</dd>
            {txn.note && (
              <>
                <dt>Note</dt>
                <dd>{txn.note}</dd>
              </>
            )}
          </dl>
          <p className="muted" style={{ lineHeight: 1.5 }}>
            Right after, you can undo this.
          </p>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="link-btn" ref={keepRef} onClick={onCancel}>
            Keep it
          </button>
          <button type="button" className="link-btn" onClick={() => void confirm()} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete entry'}
          </button>
        </div>
      </div>
    </div>
  );
}
