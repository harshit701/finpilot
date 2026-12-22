import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { KIND_COPY, KIND_ORDER } from '../pages/categoryCopy';
import { directionForKind } from './flow';
import { createCategory, type CategoryType, type Direction } from '../api/categories';
import { createTransaction, suggestedCategories, type SuggestedCategory } from '../api/transactions';
import { formatDay, todayInIST } from '../dates';
import { formatRupees, parseAmount } from '../money';
import { DatePicker } from '../components/DatePicker';
import { useFeatures } from '../features/FeaturesContext';
import { merchantSuggestion } from '../api/merchants';
import { MERCHANT_COPY } from '../merchants/copy';

interface Draft {
  /** What the entry is: spending, income, investing or a transfer. */
  kind: CategoryType;
  /** Which way the money moved. Spending is always out and income always in. */
  direction: Direction;
  amount: string;
  categoryId: string | null;
  note: string;
  date: string | null;
}

const EMPTY_DRAFT: Draft = { kind: 'EXPENSE', direction: 'EXPENSE', amount: '', categoryId: null, note: '', date: null };

/** Survives closing and reopening the sheet within one session. */
let draft: Draft = { ...EMPTY_DRAFT };

const VISIBLE_CHIPS = 8;

const newRequestId = () => crypto.randomUUID();

interface Props {
  onClose: () => void;
  onSaved: () => void;
}

export function AddEntrySheet({ onClose, onSaved }: Props) {
  const [kind, setKind] = useState<CategoryType>(draft.kind);
  const [direction, setDirection] = useState<Direction>(draft.direction);
  const [amount, setAmount] = useState(draft.amount);
  const [categoryId, setCategoryId] = useState<string | null>(draft.categoryId);
  const [note, setNote] = useState(draft.note);
  const [date, setDate] = useState<string | null>(draft.date);
  const [showDate, setShowDate] = useState(draft.date !== null);
  const [showAll, setShowAll] = useState(false);

  const [categories, setCategories] = useState<SuggestedCategory[]>([]);
  const [categoriesFailed, setCategoriesFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newNameError, setNewNameError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  // Story 12.1: a remembered category for the merchant in the note, offered
  // and never applied until the person taps it (R4).
  const { merchantMemory } = useFeatures();
  const [remembered, setRemembered] = useState<string | null>(null);
  const [fromMemory, setFromMemory] = useState(false);

  const amountRef = useRef<HTMLInputElement>(null);
  const opener = useRef<Element | null>(document.activeElement);
  // One key per entry: a double click or a retry after a failure re-sends the
  // same key, so the server records it once. It changes only after a save.
  const requestId = useRef(newRequestId());
  const inFlight = useRef(false);
  // Editing makes it a different entry, so it gets a different key. Without
  // this, retrying an edited entry after a lost response could return the old one.
  const touch = () => {
    requestId.current = newRequestId();
  };

  useEffect(() => {
    draft = { kind, direction, amount, categoryId, note, date };
  }, [kind, direction, amount, categoryId, note, date]);

  useEffect(() => {
    let cancelled = false;
    suggestedCategories(direction)
      .then((res) => {
        if (cancelled) return;
        // Only categories of the chosen kind: spending leaves out investing and transfers.
        const ofKind = res.items.filter((c) => c.type === kind);
        setCategories(ofKind);
        setCategoriesFailed(false);
        // A saved draft may point at a category that no longer exists.
        // Investing and transfers start on their own category, because an
        // entry with none is counted as spending or income.
        const needsOne = kind === 'INVESTING' || kind === 'TRANSFER';
        setCategoryId((current) =>
          current && ofKind.some((c) => c.id === current) ? current : needsOne ? (ofKind[0]?.id ?? null) : null,
        );
      })
      .catch(() => {
        if (!cancelled) setCategoriesFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [direction, kind]);

  useEffect(() => {
    setRemembered(null);
    const text = note.trim();
    if (!merchantMemory || text === '') return;
    let cancelled = false;
    const timer = setTimeout(() => {
      merchantSuggestion(text, direction)
        .then((s) => {
          if (!cancelled) setRemembered(s.categoryId);
        })
        .catch(() => undefined);
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [merchantMemory, note, direction]);

  const close = useCallback(() => {
    onClose();
    const el = opener.current;
    if (el instanceof HTMLElement) el.focus();
  }, [onClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [close]);

  const today = todayInIST();
  const visible = showAll ? categories : categories.slice(0, VISIBLE_CHIPS);
  const selected = categories.find((c) => c.id === categoryId) ?? null;
  const rememberedCategory = remembered ? (categories.find((c) => c.id === remembered) ?? null) : null;
  const pickCategory = (id: string | null, viaMemory = false) => {
    touch();
    setCategoryId(id);
    setFromMemory(viaMemory && id !== null);
  };

  const changeKind = (next: CategoryType) => {
    if (next === kind) return;
    touch();
    setKind(next);
    setDirection(directionForKind(kind, next, direction));
    // A category belongs to one kind, so it cannot carry across.
    setCategoryId(null);
    setCategories([]);
    setShowAll(false);
    setAdding(false);
  };

  const changeFlow = (next: Direction) => {
    if (next === direction) return;
    touch();
    setDirection(next);
  };

  const addCategory = async () => {
    const name = newName.trim();
    if (!name) {
      setNewNameError('Give the category a name.');
      return;
    }
    try {
      const created = await createCategory({ name, type: kind });
      const chip: SuggestedCategory = {
        id: created.id,
        name: created.name,
        type: created.type,
        icon: created.icon,
        colour: created.colour,
      };
      setCategories((list) => [chip, ...list]);
      touch();
      setCategoryId(chip.id);
      setFromMemory(false);
      setAdding(false);
      setNewName('');
      setNewNameError(null);
      amountRef.current?.focus();
    } catch (err) {
      setNewNameError(err instanceof ApiError ? err.message : 'That did not save. Try again.');
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;

    setFormError(null);
    setConfirmation(null);

    const parsed = parseAmount(amount);
    if (!parsed.ok) {
      setAmountError(parsed.message);
      amountRef.current?.focus();
      return;
    }
    setAmountError(null);

    inFlight.current = true;
    setSubmitting(true);
    try {
      await createTransaction({
        amountMinor: parsed.paise,
        direction,
        ...(date ? { date } : {}),
        categoryId,
        note: note.trim() || null,
        clientRequestId: requestId.current,
        ...(merchantMemory && categoryId ? { categorySource: fromMemory ? ('MEMORY' as const) : ('USER' as const) } : {}),
      });

      setConfirmation(`Saved ${formatRupees(parsed.paise)}${selected ? ` · ${selected.name}` : ''}`);
      requestId.current = newRequestId();
      setAmount('');
      setNote('');
      setCategoryId(null);
      setFromMemory(false);
      setRemembered(null);
      setDate(null);
      setShowDate(false);
      onSaved();
      // Ready for the next entry without reopening anything.
      amountRef.current?.focus();
    } catch (err) {
      // Everything typed is kept so the same entry can simply be sent again.
      if (err instanceof ApiError && err.status >= 400 && err.status < 500) {
        setFormError(err.message);
      } else {
        setFormError('That did not go through, and nothing you typed was lost. Check your connection and try again.');
      }
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  const hasFlow = kind === 'INVESTING' || kind === 'TRANSFER';

  return (
    <div
      className="modal-backdrop sheet-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form className="card sheet" role="dialog" aria-modal="true" aria-label="Add an entry" onSubmit={submit} noValidate>
        <div className="sheet-head">
          <h2>Add an entry</h2>
          <button type="button" className="link-btn" onClick={close}>
            Done
          </button>
        </div>

        <div className="seg-toggle" role="group" aria-label="Kind of entry">
          {KIND_ORDER.map((k) => (
            <button key={k} type="button" aria-pressed={kind === k} onClick={() => changeKind(k)}>
              {KIND_COPY[k].title}
            </button>
          ))}
        </div>
        {hasFlow && (
          <div className="seg-toggle" role="group" aria-label="Which way the money moved">
            <button type="button" aria-pressed={direction === 'EXPENSE'} onClick={() => changeFlow('EXPENSE')}>
              Money out
            </button>
            <button type="button" aria-pressed={direction === 'INCOME'} onClick={() => changeFlow('INCOME')}>
              Money in
            </button>
          </div>
        )}
        {hasFlow && <p className="hint">{KIND_COPY[kind].blurb}</p>}

        <div className="field">
          <label htmlFor="entry-amount">Amount</label>
          <div className="amount-box">
            <span aria-hidden="true">₹</span>
            <input
              id="entry-amount"
              ref={amountRef}
              className="num"
              inputMode="decimal"
              autoComplete="off"
              autoFocus
              placeholder="0"
              value={amount}
              aria-invalid={amountError ? true : undefined}
              aria-describedby={amountError ? 'entry-amount-error' : undefined}
              onChange={(e) => {
                touch();
                setAmount(e.target.value);
                setAmountError(null);
                setConfirmation(null);
              }}
            />
          </div>
          {amountError && (
            <p id="entry-amount-error" className="field-error" role="alert">
              {amountError}
            </p>
          )}
        </div>

        <div className="field">
          <span className="field-label" id="entry-cat-label">
            Category <span className="muted">(optional)</span>
          </span>
          <div className="chips" role="group" aria-labelledby="entry-cat-label">
            {visible.map((c) => (
              <button
                key={c.id}
                type="button"
                className="chip"
                aria-pressed={c.id === categoryId}
                onClick={() => pickCategory(c.id === categoryId ? null : c.id)}
              >
                {c.name}
              </button>
            ))}
            {categories.length > VISIBLE_CHIPS && (
              <button type="button" className="chip chip-more" onClick={() => setShowAll((v) => !v)}>
                {showAll ? 'Fewer' : `More (${categories.length - VISIBLE_CHIPS})`}
              </button>
            )}
            {!adding && (
              <button type="button" className="chip chip-more" onClick={() => setAdding(true)}>
                + New
              </button>
            )}
          </div>
          {categoriesFailed && (
            <p className="hint">Categories could not load. You can still save, and file this later.</p>
          )}
          {adding && (
            <div className="new-cat">
              <input
                aria-label={`New ${KIND_COPY[kind].title.toLowerCase()} category name`}
                maxLength={40}
                value={newName}
                autoFocus
                placeholder="Category name"
                onChange={(e) => {
                  setNewName(e.target.value);
                  setNewNameError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void addCategory();
                  }
                }}
              />
              <button type="button" className="link-btn" onClick={() => void addCategory()}>
                Add
              </button>
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setAdding(false);
                  setNewNameError(null);
                }}
              >
                Cancel
              </button>
              {newNameError && (
                <p className="field-error" role="alert">
                  {newNameError}
                </p>
              )}
            </div>
          )}
        </div>

        <div className="entry-extra">
          {showDate ? (
            <div className="field">
              <label htmlFor="entry-date">Date</label>
              <DatePicker
                id="entry-date"
                max={today}
                min="2000-01-01"
                value={date ?? today}
                onChange={(v) => {
                  touch();
                  setDate(v && v !== today ? v : null);
                }}
              />
            </div>
          ) : (
            <p className="muted">
              {formatDay(today, today)} ·{' '}
              <button type="button" className="link-btn" onClick={() => setShowDate(true)}>
                Change date
              </button>
            </p>
          )}

          <div className="field">
            <label htmlFor="entry-note">
              Note <span className="muted">(optional)</span>
            </label>
            <input
              id="entry-note"
              maxLength={200}
              autoComplete="off"
              value={note}
              onChange={(e) => {
                touch();
                setNote(e.target.value);
              }}
            />
            {rememberedCategory &&
              (categoryId === rememberedCategory.id && fromMemory ? (
                <p className="hint" role="status">
                  {MERCHANT_COPY.usingRemembered(rememberedCategory.name)}
                </p>
              ) : categoryId === null ? (
                <p className="hint" role="status">
                  {MERCHANT_COPY.remembered(rememberedCategory.name)}{' '}
                  <button type="button" className="link-btn" onClick={() => pickCategory(rememberedCategory.id, true)}>
                    {MERCHANT_COPY.useRemembered}
                  </button>
                </p>
              ) : null)}
          </div>
        </div>

        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}

        <button className="cta" type="submit" disabled={submitting}>
          {submitting ? 'Saving…' : 'Save'}
        </button>

        <p className="sheet-confirm" role="status" aria-live="polite">
          {confirmation}
        </p>
      </form>
    </div>
  );
}
