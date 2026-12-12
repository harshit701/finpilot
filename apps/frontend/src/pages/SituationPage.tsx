import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  addObligation,
  confirmFacts,
  removeObligation,
  updateDeclaration,
  updateObligation,
  type CoverAnswer,
  type Declaration,
  type DeclaredFact,
  type Obligation,
} from '../api/declaration';
import { ApiError } from '../api/client';
import { COPY, copyFns } from '../declaration/copy';
import { useDeclaration } from '../declaration/useDeclaration';
import { MAX_AMOUNT_MINOR, formatRupees, paiseToRupees, parseAmount, rupeesToPaise } from '../money';
import { Select } from '../components/Select';

function AgeLine({
  fact,
  at,
  aged,
  onConfirm,
}: {
  fact: DeclaredFact;
  at: string | null;
  aged: boolean;
  onConfirm: (fact: DeclaredFact) => void;
}) {
  if (!at) return null;
  return (
    <p className="hint">
      {aged ? copyFns.mayHaveChanged(at) : copyFns.updated(at)}
      {aged && (
        <>
          {' '}
          <button type="button" className="link-btn" onClick={() => onConfirm(fact)}>
            {COPY.situation.stillRight}
          </button>
        </>
      )}
    </p>
  );
}

function PaymentRow({
  item,
  busy,
  onSave,
  onRemove,
}: {
  item: Obligation;
  busy: boolean;
  onSave: (id: string, name: string, amountMinor: number) => Promise<boolean>;
  onRemove: (id: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(item.name);
  const [amount, setAmount] = useState(paiseToRupees(item.amountMinor));
  const [error, setError] = useState<string | null>(null);

  if (!editing) {
    return (
      <li>
        <span>
          {item.name} <span className="muted">· {formatRupees(item.amountMinor)}</span>
        </span>
        <span>
          <button
            type="button"
            className="link-btn"
            aria-label={copyFns.editLabel(item.name)}
            onClick={() => setEditing(true)}
          >
            {COPY.situation.edit}
          </button>
          <button
            type="button"
            className="link-btn"
            aria-label={copyFns.removeLabel(item.name)}
            disabled={busy}
            onClick={() => onRemove(item.id)}
          >
            {COPY.situation.remove}
          </button>
        </span>
      </li>
    );
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const parsed = parseAmount(amount);
    if (!name.trim() || !parsed.ok) {
      setError(COPY.guide.nameError);
      return;
    }
    if (await onSave(item.id, name.trim(), parsed.paise)) setEditing(false);
  }

  return (
    <li className="payment-edit">
      <form onSubmit={save}>
        <label htmlFor={`pn-${item.id}`}>{COPY.guide.paymentName}</label>
        <input id={`pn-${item.id}`} maxLength={40} value={name} onChange={(e) => setName(e.target.value)} />
        <label htmlFor={`pa-${item.id}`}>{COPY.guide.paymentAmount}</label>
        <input id={`pa-${item.id}`} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        {error && <p className="field-error">{error}</p>}
        <div className="basics-actions">
          <button type="submit" className="chip" disabled={busy}>
            {COPY.situation.save}
          </button>
          <button type="button" className="chip" onClick={() => setEditing(false)}>
            {COPY.situation.cancel}
          </button>
        </div>
      </form>
    </li>
  );
}

function Editor({ initial, onChange }: { initial: Declaration; onChange: (d: Declaration) => void }) {
  const d = initial;
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(d.savedMinor.value == null ? '' : paiseToRupees(d.savedMinor.value));
  const [payName, setPayName] = useState('');
  const [payAmount, setPayAmount] = useState('');

  async function run(work: () => Promise<Declaration>, ok = COPY.situation.saved): Promise<boolean> {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      onChange(await work());
      setMessage(ok);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.guide.saveError);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const setCover = (key: 'healthCover' | 'termCover', raw: string) =>
    run(() => updateDeclaration({ [key]: raw === '' ? null : (raw as CoverAnswer) }));

  const confirm = (fact: DeclaredFact) => run(() => confirmFacts([fact]));

  function saveMoney(e: FormEvent) {
    e.preventDefault();
    if (saved.trim() === '') {
      void run(() => updateDeclaration({ savedMinor: null }));
      return;
    }
    const paise = rupeesToPaise(saved.trim());
    if (paise === null || paise > MAX_AMOUNT_MINOR) {
      setError(COPY.guide.amountError);
      return;
    }
    void run(() => updateDeclaration({ savedMinor: paise }));
  }

  async function addPayment(e: FormEvent) {
    e.preventDefault();
    const parsed = parseAmount(payAmount);
    if (!payName.trim() || !parsed.ok) {
      setError(COPY.guide.nameError);
      return;
    }
    if (await run(() => addObligation(payName.trim(), parsed.paise))) {
      setPayName('');
      setPayAmount('');
    }
  }

  const coverSelect = (id: string, label: string, key: 'healthCover' | 'termCover') => (
    <>
      <label htmlFor={id}>{label}</label>
      <Select
        id={id}
        value={d[key].value ?? ''}
        disabled={busy}
        onChange={(v) => setCover(key, v)}
        options={[
          { value: '', label: COPY.situation.notSaid },
          { value: 'YES', label: COPY.yes },
          { value: 'NO', label: COPY.no },
          { value: 'UNSURE', label: COPY.unsure },
        ]}
      />
      <AgeLine fact={key} at={d[key].answeredAt} aged={d[key].aged} onConfirm={confirm} />
    </>
  );

  return (
    <>
      <div className="card field">
        <h2 className="dash-h2">{COPY.situation.insurance}</h2>
        {coverSelect('s-health', COPY.situation.healthLabel, 'healthCover')}
        {coverSelect('s-term', COPY.situation.termLabel, 'termCover')}
      </div>

      <form className="card field" onSubmit={saveMoney}>
        <h2 className="dash-h2">{COPY.situation.savedTitle}</h2>
        <label htmlFor="s-saved">{COPY.guide.amountLabel}</label>
        <input id="s-saved" inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} />
        <p className="hint">{COPY.situation.savedHint}</p>
        <AgeLine fact="savedMinor" at={d.savedMinor.answeredAt} aged={d.savedMinor.aged} onConfirm={confirm} />
        <div className="basics-actions">
          <button type="submit" className="chip" disabled={busy}>
            {busy ? COPY.situation.saving : COPY.situation.save}
          </button>
          {d.savedMinor.value !== null && (
            <button
              type="button"
              className="chip"
              disabled={busy}
              onClick={() => {
                setSaved('');
                void run(() => updateDeclaration({ savedMinor: null }));
              }}
            >
              {COPY.situation.clear}
            </button>
          )}
        </div>
      </form>

      <div className="card field">
        <h2 className="dash-h2">{COPY.situation.paymentsTitle}</h2>
        <p className="hint">{COPY.situation.paymentsHint}</p>
        {d.obligations.items.length > 0 && (
          <>
            <ul className="payments">
              {d.obligations.items.map((o) => (
                <PaymentRow
                  key={o.id}
                  item={o}
                  busy={busy}
                  onSave={(id, name, amountMinor) => run(() => updateObligation(id, { name, amountMinor }))}
                  onRemove={(id) => void run(() => removeObligation(id))}
                />
              ))}
            </ul>
            <p className="payments-total">
              <b>{copyFns.paymentsTotal(d.obligations.totalMinor ?? 0, d.obligations.items.length)}</b>
            </p>
          </>
        )}
        {d.obligations.answered && d.obligations.items.length === 0 && (
          <p className="muted">{COPY.situation.noneRecorded}</p>
        )}
        <AgeLine fact="obligations" at={d.obligations.answeredAt} aged={d.obligations.aged} onConfirm={confirm} />
        <form onSubmit={addPayment}>
          <label htmlFor="s-pay-name">{COPY.guide.paymentName}</label>
          <input id="s-pay-name" maxLength={40} value={payName} onChange={(e) => setPayName(e.target.value)} />
          <label htmlFor="s-pay-amount">{COPY.guide.paymentAmount}</label>
          <input
            id="s-pay-amount"
            inputMode="decimal"
            value={payAmount}
            onChange={(e) => setPayAmount(e.target.value)}
          />
          <div className="basics-actions">
            <button type="submit" className="chip" disabled={busy}>
              {COPY.guide.addPayment}
            </button>
            {!d.obligations.answered && (
              <button
                type="button"
                className="chip"
                disabled={busy}
                onClick={() => void run(() => updateDeclaration({ obligationsNone: true }))}
              >
                {COPY.situation.startNone}
              </button>
            )}
          </div>
        </form>
        {d.obligations.answered && (
          <button
            type="button"
            className="link-btn"
            disabled={busy}
            onClick={() => void run(() => updateDeclaration({ obligationsNone: null }))}
          >
            {COPY.situation.clearList}
          </button>
        )}
      </div>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <p className="muted" role="status">
        {message}
      </p>
    </>
  );
}

export function SituationPage() {
  const { declaration, status, setDeclaration } = useDeclaration();

  return (
    <div className="page-pad situation">
      <p>
        <Link to="/settings" className="dash-link">
          {COPY.situation.back}
        </Link>
      </p>
      <h1>{COPY.situation.title}</h1>
      <p className="muted">{COPY.situation.intro}</p>

      {status === 'loading' && <p className="muted">Loading…</p>}
      {status === 'error' && <p>{COPY.guide.saveError}</p>}
      {status === 'ready' && declaration && (
        <>
          <p>
            <Link to="/declaration" className="chip chip-link">
              {declaration.offer.anyAnswered ? COPY.situation.startAgain : COPY.situation.start}
            </Link>
          </p>
          <Editor initial={declaration} onChange={setDeclaration} />
          <div className="card">
            <p className="muted">{COPY.situation.profileNote}</p>
            <Link to="/settings" className="dash-link">
              {COPY.situation.profileLink}
            </Link>
          </div>
        </>
      )}
    </div>
  );
}
