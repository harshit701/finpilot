import { useEffect, useState, type FormEvent } from 'react';
import { listCategories, type Category } from '../api/categories';
import { getWhatIf, type WhatIfChange, type WhatIfResult } from '../api/goals';
import { formatRupees, parseAmount } from '../money';
import { signedRupees } from '../pages/goalCopy';
import { goalSideText, goalWhatIfLine, moneyLeftLine, WHATIF_COPY } from './copy';

/**
 * Story 12.5. The person chooses what to change; nothing is pre-filled or
 * proposed. Results are labelled as a what-if and nothing is saved.
 */
export function WhatIfPanel() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [change, setChange] = useState<WhatIfChange>('category');
  const [categoryId, setCategoryId] = useState('');
  const [amount, setAmount] = useState('');
  const [sign, setSign] = useState<1 | -1>(-1);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<WhatIfResult | null>(null);

  useEffect(() => {
    listCategories()
      .then((res) => setCategories(res.items.filter((c) => c.type === 'EXPENSE')))
      .catch(() => undefined);
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = parseAmount(amount);
    if (!parsed.ok) {
      setError(parsed.message);
      return;
    }
    if (change === 'category' && !categoryId) {
      setError('Choose a category.');
      return;
    }
    setError(null);
    setBusy(true);
    try {
      setResult(await getWhatIf(change, sign * parsed.paise, change === 'category' ? categoryId : undefined));
    } catch {
      setError(WHATIF_COPY.unavailable);
    } finally {
      setBusy(false);
    }
  };

  const signLabels =
    change === 'oneOff'
      ? ([
          [1, WHATIF_COPY.oneOffOut],
          [-1, WHATIF_COPY.oneOffIn],
        ] as const)
      : ([
          [1, WHATIF_COPY.monthlyMore],
          [-1, WHATIF_COPY.monthlyLess],
        ] as const);

  return (
    <section className="card" aria-labelledby="whatif-title">
      <h3 id="whatif-title">{WHATIF_COPY.title}</h3>
      <p className="muted">{WHATIF_COPY.intro}</p>
      <form onSubmit={submit} noValidate>
        <div className="seg-toggle" role="group" aria-label={WHATIF_COPY.kindLabel}>
          {(Object.keys(WHATIF_COPY.kinds) as WhatIfChange[]).map((k) => (
            <button
              key={k}
              type="button"
              aria-pressed={change === k}
              onClick={() => {
                setChange(k);
                setResult(null);
              }}
            >
              {WHATIF_COPY.kinds[k]}
            </button>
          ))}
        </div>
        {change === 'category' && (
          <div className="field">
            <label htmlFor="whatif-category">{WHATIF_COPY.categoryLabel}</label>
            <select id="whatif-category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">—</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="seg-toggle" role="group" aria-label="Direction of the change">
          {signLabels.map(([value, label]) => (
            <button key={label} type="button" aria-pressed={sign === value} onClick={() => setSign(value)}>
              {label}
            </button>
          ))}
        </div>
        <div className="field">
          <label htmlFor="whatif-amount">{WHATIF_COPY.amountLabel}</label>
          <div className="amount-box">
            <span aria-hidden="true">₹</span>
            <input
              id="whatif-amount"
              className="num"
              inputMode="decimal"
              autoComplete="off"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
          </div>
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="cta" disabled={busy}>
          {busy ? WHATIF_COPY.working : WHATIF_COPY.show}
        </button>
      </form>

      {result && (
        <div role="region" aria-live="polite" aria-label="What-if result">
          <p className="muted">
            <b>{WHATIF_COPY.label}</b>
          </p>
          {result.thinBase && <p className="muted">{WHATIF_COPY.thinBase}</p>}
          <p>
            {moneyLeftLine(
              result.moneyLeftPerMonth.baseMinor === null ? null : signedRupees(result.moneyLeftPerMonth.baseMinor),
              result.moneyLeftPerMonth.scenarioMinor === null ? null : signedRupees(result.moneyLeftPerMonth.scenarioMinor),
            )}
          </p>
          {result.category?.averageMonthlyMinor != null && (
            <p className="muted">
              {result.category.name}: about {formatRupees(result.category.averageMonthlyMinor)} a month recently.
            </p>
          )}
          {result.goals.length === 0 ? (
            <p className="muted">{WHATIF_COPY.noGoals}</p>
          ) : (
            result.goals.map((g) => (
              <p key={g.id}>
                {goalWhatIfLine(
                  g.name,
                  goalSideText(g.base.projection, g.base.dateRange),
                  goalSideText(g.scenario.projection, g.scenario.dateRange),
                )}
              </p>
            ))
          )}
        </div>
      )}
    </section>
  );
}
