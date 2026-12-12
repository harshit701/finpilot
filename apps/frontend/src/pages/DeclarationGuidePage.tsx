import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  addObligation,
  dismissOffer,
  removeObligation,
  updateDeclaration,
  type CoverAnswer,
  type Declaration,
} from '../api/declaration';
import { ApiError } from '../api/client';
import { updateProfile } from '../api/users';
import { useAuth } from '../auth/AuthContext';
import { setSession } from '../auth/session';
import { COPY, GUIDE_QUESTIONS, copyFns } from '../declaration/copy';
import { useDeclaration } from '../declaration/useDeclaration';
import { MAX_AMOUNT_MINOR, formatRupees, paiseToRupees, parseAmount, rupeesToPaise } from '../money';
import type { IncomeRegularity } from '../types/auth';
import { Select } from '../components/Select';

const COVER_OPTIONS: { value: CoverAnswer; label: string }[] = [
  { value: 'YES', label: COPY.yes },
  { value: 'NO', label: COPY.no },
  { value: 'UNSURE', label: COPY.unsure },
];

/** Reads a rupee box where 0 is a real answer and blank means "no answer". */
function readAmount(text: string): { ok: true; paise: number | null } | { ok: false } {
  if (text.trim() === '') return { ok: true, paise: null };
  const paise = rupeesToPaise(text.trim());
  if (paise === null || paise > MAX_AMOUNT_MINOR) return { ok: false };
  return { ok: true, paise };
}

export function DeclarationGuidePage() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { declaration, status, setDeclaration } = useDeclaration();
  const total = GUIDE_QUESTIONS.length;
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Local answers, seeded from what is already stored so a second pass shows it.
  const [income, setIncome] = useState('');
  const [regularity, setRegularity] = useState<IncomeRegularity | ''>('');
  const [dependants, setDependants] = useState('');
  const [health, setHealth] = useState<CoverAnswer | null>(null);
  const [term, setTerm] = useState<CoverAnswer | null>(null);
  const [saved, setSaved] = useState('');
  const [payName, setPayName] = useState('');
  const [payAmount, setPayAmount] = useState('');

  const [seeded, setSeeded] = useState(false);
  useEffect(() => {
    if (seeded || !declaration || !user) return;
    setIncome(user.monthlyIncomeMinor == null ? '' : paiseToRupees(user.monthlyIncomeMinor));
    setRegularity(user.incomeRegularity ?? '');
    setDependants(user.dependants == null ? '' : String(user.dependants));
    setHealth(declaration.healthCover.value);
    setTerm(declaration.termCover.value);
    setSaved(declaration.savedMinor.value == null ? '' : paiseToRupees(declaration.savedMinor.value));
    setSeeded(true);
  }, [seeded, declaration, user]);

  if (status === 'loading' || !user) return <div className="page-pad muted">Loading…</div>;
  if (status === 'error' || !declaration) {
    return (
      <div className="page-pad">
        <p>{COPY.guide.saveError}</p>
      </div>
    );
  }
  const d: Declaration = declaration;

  async function leave() {
    try {
      await dismissOffer();
    } catch {
      // Leaving never depends on this succeeding.
    }
    navigate('/', { replace: true });
  }

  async function guard(work: () => Promise<void>): Promise<boolean> {
    setBusy(true);
    setError(null);
    try {
      await work();
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.guide.saveError);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const advance = () => {
    setError(null);
    setStep((s) => s + 1);
  };

  /** Saves what changed on this screen, then moves on. Unchanged and blank answers write nothing. */
  async function next() {
    const key = GUIDE_QUESTIONS[step].key;
    const ok = await guard(async () => {
      if (key === 'income') {
        const amount = readAmount(income);
        if (!amount.ok) throw new ApiError(400, COPY.guide.amountError);
        const body: { monthlyIncomeMinor?: number; incomeRegularity?: IncomeRegularity } = {};
        if (amount.paise !== null && amount.paise !== user!.monthlyIncomeMinor) body.monthlyIncomeMinor = amount.paise;
        if (regularity && regularity !== user!.incomeRegularity) body.incomeRegularity = regularity;
        if (Object.keys(body).length > 0) setSession({ user: (await updateProfile(body)).user });
      } else if (key === 'dependants') {
        if (dependants.trim() !== '') {
          if (!/^\d{1,2}$/.test(dependants.trim())) throw new ApiError(400, COPY.guide.amountError);
          const n = Number(dependants);
          if (n !== user!.dependants) setSession({ user: (await updateProfile({ dependants: n })).user });
        }
      } else if (key === 'health') {
        if (health && health !== d.healthCover.value) setDeclaration(await updateDeclaration({ healthCover: health }));
      } else if (key === 'term') {
        if (term && term !== d.termCover.value) setDeclaration(await updateDeclaration({ termCover: term }));
      } else if (key === 'saved') {
        const amount = readAmount(saved);
        if (!amount.ok) throw new ApiError(400, COPY.guide.amountError);
        if (amount.paise !== null && amount.paise !== d.savedMinor.value) {
          setDeclaration(await updateDeclaration({ savedMinor: amount.paise }));
        }
      }
    });
    if (ok) advance();
  }

  async function clearAnswer() {
    const key = GUIDE_QUESTIONS[step].key;
    await guard(async () => {
      if (key === 'health') {
        setDeclaration(await updateDeclaration({ healthCover: null }));
        setHealth(null);
      } else if (key === 'term') {
        setDeclaration(await updateDeclaration({ termCover: null }));
        setTerm(null);
      } else if (key === 'saved') {
        setDeclaration(await updateDeclaration({ savedMinor: null }));
        setSaved('');
      }
    });
  }

  async function addPayment(e: FormEvent) {
    e.preventDefault();
    const amount = parseAmount(payAmount);
    if (!payName.trim() || !amount.ok) {
      setError(COPY.guide.nameError);
      return;
    }
    const ok = await guard(async () => setDeclaration(await addObligation(payName.trim(), amount.paise)));
    if (ok) {
      setPayName('');
      setPayAmount('');
    }
  }

  const exitBar = (
    <div className="guide-top">
      <span className="muted">{COPY.guide.optional}</span>
      <button type="button" className="link-btn" onClick={leave}>
        {COPY.guide.exit}
      </button>
    </div>
  );

  if (step >= total) {
    return (
      <div className="page-pad guide">
        {exitBar}
        <h1>{COPY.guide.doneTitle}</h1>
        <p className="muted">{COPY.guide.doneBody}</p>
        <button type="button" className="cta" onClick={leave}>
          {COPY.guide.done}
        </button>
      </div>
    );
  }

  const q = GUIDE_QUESTIONS[step];
  const cover = q.key === 'health' ? health : term;
  const setCover = q.key === 'health' ? setHealth : setTerm;
  const stored =
    q.key === 'health'
      ? d.healthCover.value !== null
      : q.key === 'term'
        ? d.termCover.value !== null
        : q.key === 'saved'
          ? d.savedMinor.value !== null
          : false;

  return (
    <div className="page-pad guide">
      {exitBar}
      <p className="muted guide-progress">{copyFns.progress(step + 1, total)}</p>
      <h1>{q.title}</h1>
      <p className="muted guide-why">{q.why}</p>

      <div className="card field">
        {q.key === 'income' && (
          <>
            <label htmlFor="g-income">{COPY.guide.amountLabel}</label>
            <input id="g-income" inputMode="decimal" value={income} onChange={(e) => setIncome(e.target.value)} />
            <label htmlFor="g-regularity">{COPY.guide.incomeVaries}</label>
            <Select
              id="g-regularity"
              value={regularity}
              onChange={(v) => setRegularity(v as IncomeRegularity | '')}
              options={[
                { value: '', label: COPY.guide.incomeNotStated },
                { value: 'REGULAR', label: COPY.guide.incomeRegular },
                { value: 'IRREGULAR', label: COPY.guide.incomeIrregular },
              ]}
            />
          </>
        )}

        {q.key === 'dependants' && (
          <>
            <label htmlFor="g-dependants">{COPY.guide.dependantsLabel}</label>
            <input
              id="g-dependants"
              inputMode="numeric"
              value={dependants}
              onChange={(e) => setDependants(e.target.value)}
            />
          </>
        )}

        {(q.key === 'health' || q.key === 'term') && (
          <div className="chips" role="group" aria-label={q.title}>
            {COVER_OPTIONS.map((o) => (
              <button
                key={o.value}
                type="button"
                className="chip"
                aria-pressed={cover === o.value}
                onClick={() => setCover(cover === o.value ? null : o.value)}
              >
                {o.label}
              </button>
            ))}
          </div>
        )}

        {q.key === 'saved' && (
          <>
            <label htmlFor="g-saved">{COPY.guide.amountLabel}</label>
            <input id="g-saved" inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} />
            <p className="hint">{COPY.guide.savedHint}</p>
          </>
        )}

        {q.key === 'obligations' && (
          <>
            {d.obligations.items.length > 0 && (
              <ul className="payments">
                {d.obligations.items.map((o) => (
                  <li key={o.id}>
                    <span>
                      {o.name} <span className="muted">· {formatRupees(o.amountMinor)}</span>
                    </span>
                    <button
                      type="button"
                      className="link-btn"
                      aria-label={copyFns.removeLabel(o.name)}
                      disabled={busy}
                      onClick={() => guard(async () => setDeclaration(await removeObligation(o.id)))}
                    >
                      {COPY.situation.remove}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {d.obligations.answered && d.obligations.items.length === 0 && (
              <p className="muted">{COPY.guide.noneRecorded}</p>
            )}
            <form onSubmit={addPayment}>
              <label htmlFor="g-pay-name">{COPY.guide.paymentName}</label>
              <input id="g-pay-name" maxLength={40} value={payName} onChange={(e) => setPayName(e.target.value)} />
              <label htmlFor="g-pay-amount">{COPY.guide.paymentAmount}</label>
              <input
                id="g-pay-amount"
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
                    onClick={() => guard(async () => setDeclaration(await updateDeclaration({ obligationsNone: true })))}
                  >
                    {COPY.guide.noneListed}
                  </button>
                )}
              </div>
            </form>
          </>
        )}

        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
      </div>

      <button type="button" className="cta" disabled={busy} onClick={next}>
        {COPY.guide.next}
      </button>
      <div className="guide-links">
        <button type="button" className="link-btn" onClick={advance} disabled={busy}>
          {COPY.guide.skip}
        </button>
        {stored && (
          <button type="button" className="link-btn" onClick={clearAnswer} disabled={busy}>
            {COPY.guide.clear}
          </button>
        )}
        {step > 0 && (
          <button type="button" className="link-btn" onClick={() => setStep((s) => s - 1)} disabled={busy}>
            {COPY.guide.back}
          </button>
        )}
      </div>
    </div>
  );
}
