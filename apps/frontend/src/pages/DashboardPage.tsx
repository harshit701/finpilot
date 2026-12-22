import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../auth/AuthContext';
import { getDashboard, type BreakdownEntry, type Dashboard, type DashboardPeriod, type DashboardRange } from '../api/dashboard';
import { LogoMark } from '../components/Logo';
import { formatDay, formatPeriodLabel, todayInIST } from '../dates';
import { CompletenessNote } from '../declaration/CompletenessNote';
import { YourBasicsCard } from '../declaration/YourBasicsCard';
import { useEntry } from '../entry/EntryContext';
import { formatRupees } from '../money';
import { ComparisonCard } from '../understanding/ComparisonCard';
import { HelpButton } from '../understanding/ExplainDialog';
import { ObservationsSection } from '../understanding/ObservationsSection';
import { useFeatures } from '../features/FeaturesContext';
import { LessonMomentCard } from '../lessons/LessonMomentCard';
import { MoneyLeaksCard } from '../leaks/MoneyLeaksCard';
import { DueChecksCard } from '../checks/QuestionList';
import { COPY, emptyPeriodBody, emptyPeriodTitle, transferLine } from '../understanding/copy';

const LENS_KEY = 'finpilot.dashboard.lens';
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const LENSES: { value: DashboardPeriod; label: string }[] = [
  { value: 'week', label: 'Week' },
  { value: 'month', label: 'Month' },
  { value: 'year', label: 'Year' },
];
/** Up to this many rows are listed as they are; beyond it the tail folds into "Other". */
const TOP_ROWS = 6;

function readLens(): DashboardPeriod {
  try {
    const v = localStorage.getItem(LENS_KEY);
    if (v === 'week' || v === 'month' || v === 'year') return v;
  } catch {
    // Storage can be blocked; the default is fine.
  }
  return 'month';
}

function saveLens(period: DashboardPeriod) {
  try {
    localStorage.setItem(LENS_KEY, period);
  } catch {
    // Nothing to do; the choice just won't be remembered.
  }
}

/**
 * Link into History for this period, optionally narrowed by kind and
 * category. Kind follows the category type, so the list behind In or Out
 * leaves out investing and transfers and adds up to the figure (QA D3).
 */
function historyHref(range: DashboardRange, kind?: 'income' | 'spending', category?: string) {
  const p = new URLSearchParams({ from: range.from, to: range.to });
  if (kind) p.set('kind', kind);
  if (category) p.set('category', category);
  return `/history?${p.toString()}`;
}

function Row({ entry, href, nested }: { entry: BreakdownEntry; href: string; nested?: boolean }) {
  return (
    <li className={nested ? 'bd-item bd-nested' : 'bd-item'}>
      <Link to={href} className="bd-row">
        <span className="bd-top">
          <span className="bd-dot" style={entry.colour ? { background: entry.colour } : undefined} aria-hidden="true" />
          <span className="bd-name">{entry.name}</span>
          <span className="bd-amount num">{formatRupees(entry.amountMinor)}</span>
          <span className="bd-pct">{entry.sharePercent}%</span>
        </span>
        <span className="bd-track" aria-hidden="true">
          <span className="bd-bar" style={{ width: `${entry.sharePercent}%` }} />
        </span>
      </Link>
    </li>
  );
}

function Breakdown({
  title,
  id,
  entries,
  range,
  direction,
}: {
  title: string;
  id: string;
  entries: BreakdownEntry[];
  range: DashboardRange;
  direction: 'income' | 'expense';
}) {
  const [open, setOpen] = useState(false);
  if (entries.length === 0) return null;

  // Uncategorised is never folded into "Other": it stays a visible row of
  // its own (Story 6.3), listed after the folded tail when there is one.
  const uncategorised = entries.find((e) => e.categoryId === null);
  const named = entries.filter((e) => e.categoryId !== null);
  const fold = named.length > TOP_ROWS + 1;
  const head = fold ? named.slice(0, TOP_ROWS) : entries;
  const rest = fold ? named.slice(TOP_ROWS) : [];
  const restAmount = rest.reduce((n, e) => n + e.amountMinor, 0);
  const restShare = rest.reduce((n, e) => n + e.sharePercent, 0);
  const hrefFor = (e: BreakdownEntry) =>
    historyHref(range, direction === 'income' ? 'income' : 'spending', e.categoryId ?? 'none');

  return (
    <section className="card" aria-labelledby={id}>
      <h2 id={id} className="dash-h2">
        {title}
        {direction === 'expense' && <HelpButton contentKey="concept.breakdown" label={COPY.helpBreakdown} />}
      </h2>
      <ul className="bd-list">
        {head.map((e) => (
          <Row key={e.categoryId ?? 'none'} entry={e} href={hrefFor(e)} />
        ))}
        {fold && (
          <li className="bd-item">
            <button
              type="button"
              className="bd-row bd-other"
              aria-expanded={open}
              aria-controls={`${id}-rest`}
              onClick={() => setOpen((v) => !v)}
            >
              <span className="bd-top">
                <span className="bd-dot bd-dot-other" aria-hidden="true" />
                <span className="bd-name">
                  Other ({rest.length} categories)
                  <span className="bd-toggle"> · {open ? 'Hide' : 'Show'}</span>
                </span>
                <span className="bd-amount num">{formatRupees(restAmount)}</span>
                <span className="bd-pct">{restShare}%</span>
              </span>
              <span className="bd-track" aria-hidden="true">
                <span className="bd-bar" style={{ width: `${restShare}%` }} />
              </span>
            </button>
          </li>
        )}
      </ul>
      {fold && (
        <ul id={`${id}-rest`} className="bd-list bd-rest" hidden={!open}>
          {rest.map((e) => (
            <Row key={e.categoryId ?? 'none'} entry={e} href={hrefFor(e)} nested />
          ))}
        </ul>
      )}
      {fold && uncategorised && (
        <ul className="bd-list">
          <Row entry={uncategorised} href={hrefFor(uncategorised)} />
        </ul>
      )}
    </section>
  );
}

export function DashboardPage() {
  const { user } = useAuth();
  const { openEntry, entryVersion } = useEntry();
  const features = useFeatures();
  const [params, setParams] = useSearchParams();
  const rawAnchor = params.get('anchor') ?? '';
  const anchor = DATE_RE.test(rawAnchor) ? rawAnchor : undefined;

  const [period, setPeriod] = useState<DashboardPeriod>(readLens);
  const [data, setData] = useState<Dashboard | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [fetching, setFetching] = useState(true);
  const [reloadTick, setReloadTick] = useState(0);
  // A response from an older request must never overwrite a newer one.
  const seq = useRef(0);

  useEffect(() => {
    const mine = ++seq.current;
    setFetching(true);
    getDashboard(period, anchor)
      .then((res) => {
        if (mine !== seq.current) return;
        setData(res);
        setStatus('ready');
        setFetching(false);
      })
      .catch(() => {
        if (mine !== seq.current) return;
        setStatus('error');
        setFetching(false);
      });
  }, [period, anchor, entryVersion, reloadTick]);

  const setAnchor = useCallback(
    (next: string | null) => {
      setParams(
        (current) => {
          const p = new URLSearchParams(current);
          if (next) p.set('anchor', next);
          else p.delete('anchor');
          return p;
        },
        { replace: false },
      );
    },
    [setParams],
  );

  const chooseLens = (next: DashboardPeriod) => {
    if (next === period) return;
    setPeriod(next);
    saveLens(next);
    // Looking at the current period (or a date that is not in the past)? Follow "now" in the new lens.
    if (anchor && (data?.range.isCurrent || anchor >= todayInIST())) setAnchor(null);
  };

  const noun = period;
  const range = data?.range;
  const firstRun = status === 'ready' && data !== null && data.earliestDate === null;
  const label = data && range ? formatPeriodLabel(data.period, range.from, range.to) : '';

  return (
    <>
      <header className="hero dash-hero">
        <div className="hero-bar">
          <span className="logo">
            <LogoMark size={30} reversed />
            FinPilot
          </span>
          <Link to="/settings" className="icon-btn" aria-label="Settings">
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M18.4 5.6l-2.1 2.1M7.7 16.3l-2.1 2.1" />
            </svg>
          </Link>
        </div>
        <h1 className="num dash-greeting">{user?.firstName ? `Hello, ${user.firstName}` : 'Hello'}</h1>
      </header>

      <div className="stack dash-stack">
        {firstRun ? (
          <div className="card dash-empty">
            <h2 className="dash-h2">{COPY.firstRunTitle}</h2>
            <p className="muted">{COPY.firstRunBody}</p>
            <button type="button" className="cta" onClick={openEntry}>
              {COPY.addEntry}
            </button>
            <p style={{ marginTop: 12 }}>
              <Link to="/import" className="dash-link">
                {COPY.importFile}
              </Link>
            </p>
          </div>
        ) : (
          <>
            <div className="card dash-lens">
              <div className="seg-toggle" role="group" aria-label="Time range">
                {LENSES.map((l) => (
                  <button key={l.value} type="button" aria-pressed={period === l.value} onClick={() => chooseLens(l.value)}>
                    {l.label}
                  </button>
                ))}
              </div>

              <div className="dash-period">
                <button
                  type="button"
                  className="dash-nav"
                  aria-label={`Previous ${noun}`}
                  disabled={!range || range.prevAnchor === null}
                  onClick={() => range?.prevAnchor && setAnchor(range.prevAnchor)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M15 6l-6 6 6 6" />
                  </svg>
                </button>
                <div className="dash-period-text" aria-live="polite" aria-atomic="true">
                  <h2 className="dash-label">{label || ' '}</h2>
                  <p className="dash-progress muted">
                    {range?.inProgress ? (
                      <span className="dash-tag">
                        In progress · day {range.elapsedDays} of {range.days}
                      </span>
                    ) : (
                      ' '
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  className="dash-nav"
                  aria-label={`Next ${noun}`}
                  disabled={!range || range.nextAnchor === null}
                  onClick={() => range?.nextAnchor && setAnchor(range.nextAnchor)}
                >
                  <svg viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M9 6l6 6-6 6" />
                  </svg>
                </button>
              </div>
            </div>

            {status === 'loading' && !data && (
              <div className="card dash-skeleton" role="status" aria-busy="true">
                <span className="sr-only">Loading your figures…</span>
                <div className="dash-figures" aria-hidden="true">
                  <span className="sk" />
                  <span className="sk" />
                  <span className="sk" />
                </div>
              </div>
            )}

            {status === 'error' && (
              <div className="card">
                <p>Your figures could not load. Check your connection and try again.</p>
                <button type="button" className="link-btn" onClick={() => setReloadTick((n) => n + 1)}>
                  Try again
                </button>
              </div>
            )}

            {status === 'ready' && data && range && (
              <div aria-busy={fetching} className={fetching ? 'dash-body is-fetching' : 'dash-body'}>
                {data.totals.count === 0 ? (
                  <div className="card dash-empty">
                    <h2 className="dash-h2">{emptyPeriodTitle(data.period)}</h2>
                    <p className="muted">
                      {emptyPeriodBody(
                        data.period,
                        formatPeriodLabel(data.period, range.from, range.to),
                        data.earliestDate ? formatDay(data.earliestDate) : null,
                      )}
                    </p>
                    <button type="button" className="cta" onClick={openEntry}>
                      {COPY.addEntry}
                    </button>
                  </div>
                ) : (
                  <>
                    <CompletenessNote
                      completeness={data.completeness}
                      period={data.period}
                      anchor={range.from}
                      onDismissed={(next) => setData((cur) => (cur ? { ...cur, completeness: next } : cur))}
                    />
                    <section className="card" aria-label="Totals for this period">
                      <div className="dash-figures">
                        <div className="dash-figure-wrap">
                          <Link to={historyHref(range, 'income')} className="dash-figure">
                            <span className="dash-figure-label">In</span>
                            <span className="dash-figure-value num">{formatRupees(data.totals.incomeMinor)}</span>
                          </Link>
                          <HelpButton contentKey="concept.money_in" label={COPY.helpIn} />
                        </div>
                        <div className="dash-figure-wrap">
                          <Link to={historyHref(range, 'spending')} className="dash-figure">
                            <span className="dash-figure-label">Out</span>
                            <span className="dash-figure-value num">{formatRupees(data.totals.expenseMinor)}</span>
                          </Link>
                          <HelpButton contentKey="concept.money_out" label={COPY.helpOut} />
                        </div>
                        <div className="dash-figure-wrap">
                          <Link to={historyHref(range)} className="dash-figure">
                            <span className="dash-figure-label">Difference</span>
                            <span className="dash-figure-value num">
                              {data.totals.surplusMinor < 0
                                ? `−${formatRupees(-data.totals.surplusMinor)}`
                                : formatRupees(data.totals.surplusMinor)}
                            </span>
                          </Link>
                          <HelpButton contentKey="concept.surplus" label={COPY.helpDifference} />
                        </div>
                      </div>
                      <p className="muted dash-note">
                        In minus Out. {data.totals.count === 1 ? '1 entry' : `${data.totals.count} entries`} in this {data.period}.
                      </p>
                      {data.totals.investingCount > 0 && (
                        <ul className="dash-used" aria-label="How the Difference was used">
                          <li>
                            <span>
                              {data.totals.investedNetMinor < 0 ? COPY.takenOutOfInvesting : COPY.putIntoInvesting}
                            </span>
                            <span className="num">{formatRupees(Math.abs(data.totals.investedNetMinor))}</span>
                            <HelpButton contentKey="concept.investing" label={COPY.helpInvesting} />
                          </li>
                          <li>
                            <span>{COPY.keptAsCash}</span>
                            <span className="num">
                              {data.totals.keptAsCashMinor < 0
                                ? `−${formatRupees(-data.totals.keptAsCashMinor)}`
                                : formatRupees(data.totals.keptAsCashMinor)}
                            </span>
                            <HelpButton contentKey="concept.investing" label={COPY.helpInvesting} />
                          </li>
                        </ul>
                      )}
                      {data.totals.movedBetweenAccountsMinor > 0 && (
                        <p className="muted dash-note">
                          {transferLine(formatRupees(data.totals.movedBetweenAccountsMinor))}{' '}
                          <HelpButton contentKey="concept.transfers" label={COPY.helpTransfers} />
                        </p>
                      )}
                    </section>

                    <ObservationsSection period={period} anchor={anchor} refreshKey={entryVersion} />

                    {features.timelyLessons && <LessonMomentCard />}

                    {features.moneyLeaks && <MoneyLeaksCard refreshKey={entryVersion} />}

                    {features.lessonChecks && <DueChecksCard />}

                    <ComparisonCard period={data.period} comparison={data.comparison} />

                    <Breakdown
                      id="bd-expense"
                      title="Where it went"
                      entries={data.breakdown.expense}
                      range={range}
                      direction="expense"
                    />
                    <Breakdown
                      id="bd-income"
                      title="Where it came from"
                      entries={data.breakdown.income}
                      range={range}
                      direction="income"
                    />
                  </>
                )}
                <YourBasicsCard />
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
