import { useFeatures } from '../features/FeaturesContext';
import { WhatIfPanel } from '../whatif/WhatIfPanel';
import { rangeText } from '../whatif/copy';
import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError } from '../api/client';
import {
  createGoal,
  deleteGoal,
  exploreGoal,
  listGoals,
  updateGoal,
  type ExploreResult,
  type Goal,
  type GoalList,
  type GoalPatch,
} from '../api/goals';
import { Toast, type ToastData } from '../components/Toast';
import { todayInIST } from '../dates';
import { paiseToRupees, parseAmount } from '../money';
import {
  INCOMPLETE_HEADLINE,
  STATIC,
  categoryAverage,
  connectionIntro,
  connectionShift,
  explorationText,
  fillLabel,
  incompleteReasons,
  observedLine,
  progressLine,
  projectionText,
  remainingLine,
  statusLine,
  targetDateLine,
} from './goalCopy';

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])';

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
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** The day after today in IST, as YYYY-MM-DD: the earliest date a new target may carry. */
function tomorrow(): string {
  const [y, m, d] = todayInIST().split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + 1)).toISOString().slice(0, 10);
}

/** "Already saved" may be empty or zero, which an ordinary amount may not be. */
function parseSaved(text: string): { ok: true; paise: number } | { ok: false; message: string } {
  const t = text.trim();
  if (t === '' || /^(₹|rs\.?|inr)?\s*0+(\.0{0,2})?$/i.test(t)) return { ok: true, paise: 0 };
  return parseAmount(t);
}

function errorText(err: unknown) {
  return err instanceof ApiError && err.status >= 400 && err.status < 500 ? err.message : STATIC.failed;
}

function Ring({ percent, size }: { percent: number; size: number }) {
  return (
    <svg
      viewBox="0 0 36 36"
      width={size}
      height={size}
      role="img"
      aria-label={`${percent} percent saved`}
      className="goal-ring"
    >
      <circle cx="18" cy="18" r="15.9" fill="none" stroke="var(--line)" strokeWidth="4" />
      <circle
        cx="18"
        cy="18"
        r="15.9"
        fill="none"
        stroke="var(--accent)"
        strokeWidth="4"
        strokeLinecap="round"
        strokeDasharray={`${percent} ${100 - percent}`}
      />
    </svg>
  );
}

/** Name, amounts, optional date and note: shared by adding and editing. */
interface FormValues {
  name: string;
  target: string;
  saved: string;
  date: string;
  note: string;
}

function GoalFields({
  idPrefix,
  values,
  onChange,
  errors,
  minDate,
}: {
  idPrefix: string;
  values: FormValues;
  onChange: (next: FormValues) => void;
  errors: Partial<Record<keyof FormValues, string>>;
  minDate?: string;
}) {
  const set = (key: keyof FormValues) => (e: { target: { value: string } }) =>
    onChange({ ...values, [key]: e.target.value });
  const field = (key: keyof FormValues, label: string, hint?: string, extra: Record<string, unknown> = {}) => {
    const id = `${idPrefix}-${key}`;
    return (
      <>
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          value={values[key]}
          onChange={set(key)}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={errors[key] ? `${id}-error` : hint ? `${id}-hint` : undefined}
          autoComplete="off"
          {...extra}
        />
        {hint && !errors[key] && (
          <p className="hint" id={`${id}-hint`}>
            {hint}
          </p>
        )}
        {errors[key] && (
          <p className="field-error" id={`${id}-error`} role="alert">
            {errors[key]}
          </p>
        )}
      </>
    );
  };
  return (
    <div className="field">
      {field('name', STATIC.fieldName, undefined, { maxLength: 60, placeholder: STATIC.fieldNamePlaceholder })}
      {field('target', STATIC.fieldTarget, undefined, { inputMode: 'decimal' })}
      {field('saved', STATIC.fieldSaved, STATIC.fieldSavedHint, { inputMode: 'decimal' })}
      {field('date', STATIC.fieldDate, STATIC.fieldDateHint, { type: 'date', min: minDate })}
      {field('note', STATIC.fieldNote, undefined, { maxLength: 200 })}
    </div>
  );
}

const EMPTY: FormValues = { name: '', target: '', saved: '', date: '', note: '' };

/** Returns the parsed request or the errors to show, never both. */
function readForm(v: FormValues, requireFutureDate: boolean) {
  const errors: Partial<Record<keyof FormValues, string>> = {};
  const name = v.name.trim();
  if (!name) errors.name = STATIC.nameMissing;
  const target = parseAmount(v.target);
  if (!target.ok) errors.target = target.message;
  const saved = parseSaved(v.saved);
  if (!saved.ok) errors.saved = STATIC.savedInvalid;
  if (v.date && requireFutureDate && v.date <= todayInIST()) errors.date = STATIC.dateNotAhead;
  if (Object.keys(errors).length > 0 || !target.ok || !saved.ok) return { ok: false as const, errors };
  return {
    ok: true as const,
    errors,
    name,
    targetAmountMinor: target.paise,
    savedAmountMinor: saved.paise,
    targetDate: v.date || null,
    note: v.note.trim() || null,
  };
}

function AddGoalForm({ onAdded }: { onAdded: (goal: Goal) => void }) {
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;
    setFormError(null);
    const read = readForm(values, true);
    setErrors(read.errors);
    if (!read.ok) return;

    inFlight.current = true;
    setSubmitting(true);
    try {
      const goal = await createGoal({
        name: read.name,
        targetAmountMinor: read.targetAmountMinor,
        savedAmountMinor: read.savedAmountMinor,
        ...(read.targetDate ? { targetDate: read.targetDate } : {}),
        ...(read.note ? { note: read.note } : {}),
      });
      setValues(EMPTY);
      onAdded(goal);
    } catch (err) {
      // What was typed stays in the form.
      setFormError(errorText(err));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <form className="card" onSubmit={submit} noValidate aria-labelledby="goal-add-heading">
      <h2 id="goal-add-heading" className="goal-h2 goal-h2-in-card">
        {STATIC.addHeading}
      </h2>
      <GoalFields idPrefix="goal-add" values={values} onChange={setValues} errors={errors} minDate={tomorrow()} />
      {formError && (
        <p className="form-error" role="alert">
          {formError}
        </p>
      )}
      <button type="submit" className="cta" disabled={submitting}>
        {submitting ? STATIC.adding : STATIC.add}
      </button>
    </form>
  );
}

function EditDialog({
  goal,
  onClose,
  onSaved,
  onGone,
}: {
  goal: Goal;
  onClose: () => void;
  onSaved: (goal: Goal) => void;
  onGone: () => void;
}) {
  const [values, setValues] = useState<FormValues>({
    name: goal.name,
    target: paiseToRupees(goal.targetAmountMinor),
    saved: goal.savedAmountMinor === 0 ? '' : paiseToRupees(goal.savedAmountMinor),
    date: goal.targetDate ?? '',
    note: goal.note ?? '',
  });
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlight = useRef(false);
  const opener = useRef<Element | null>(document.activeElement);

  useEffect(() => {
    document.getElementById('goal-edit-name')?.focus();
  }, []);

  const close = () => {
    const el = opener.current;
    onClose();
    setTimeout(() => el instanceof HTMLElement && el.isConnected && el.focus(), 0);
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (inFlight.current) return;
    setFormError(null);
    // A date that is already on the goal is not re-checked: it may simply have passed.
    const dateChanged = values.date !== (goal.targetDate ?? '');
    const read = readForm(values, dateChanged);
    setErrors(read.errors);
    if (!read.ok) return;

    const patch: GoalPatch = {};
    if (read.name !== goal.name) patch.name = read.name;
    if (read.targetAmountMinor !== goal.targetAmountMinor) patch.targetAmountMinor = read.targetAmountMinor;
    if (read.savedAmountMinor !== goal.savedAmountMinor) patch.savedAmountMinor = read.savedAmountMinor;
    if (dateChanged) patch.targetDate = read.targetDate;
    if (read.note !== goal.note) patch.note = read.note;
    if (Object.keys(patch).length === 0) {
      close();
      return;
    }

    inFlight.current = true;
    setSubmitting(true);
    try {
      const updated = await updateGoal(goal.id, patch);
      onSaved(updated);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) onGone();
      else setFormError(errorText(err));
    } finally {
      inFlight.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <form
        className="modal card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="goal-edit-title"
        onSubmit={save}
        noValidate
        onKeyDown={(e) => dialogKeys(e, close)}
      >
        <b className="num" id="goal-edit-title" style={{ fontSize: 18 }}>
          {STATIC.editTitle}
        </b>
        <GoalFields idPrefix="goal-edit" values={values} onChange={setValues} errors={errors} />
        {formError && (
          <p className="form-error" role="alert">
            {formError}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="goal-btn" onClick={close}>
            {STATIC.cancel}
          </button>
          <button type="submit" className="edit-save" disabled={submitting}>
            {submitting ? STATIC.saving : STATIC.save}
          </button>
        </div>
      </form>
    </div>
  );
}

function RemoveDialog({
  goal,
  onCancel,
  onConfirm,
  busy,
  error,
}: {
  goal: Goal;
  onCancel: () => void;
  onConfirm: () => void;
  busy: boolean;
  error: string | null;
}) {
  const opener = useRef<Element | null>(document.activeElement);
  useEffect(() => {
    document.getElementById('goal-remove-keep')?.focus();
  }, []);
  const cancel = () => {
    const el = opener.current;
    onCancel();
    setTimeout(() => el instanceof HTMLElement && el.isConnected && el.focus(), 0);
  };
  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) cancel();
      }}
    >
      <div
        className="modal card"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="goal-remove-title"
        aria-describedby="goal-remove-body"
        onKeyDown={(e) => dialogKeys(e, cancel)}
      >
        <b className="num" id="goal-remove-title" style={{ fontSize: 18 }}>
          {`Remove ${goal.name}?`}
        </b>
        <p id="goal-remove-body" className="muted" style={{ marginTop: 8 }}>
          {STATIC.removeBody}
        </p>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" id="goal-remove-keep" className="goal-btn" onClick={cancel}>
            {STATIC.keep}
          </button>
          <button type="button" className="goal-btn" disabled={busy} onClick={onConfirm}>
            {STATIC.removeConfirm}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Lets a person move the monthly amount and see the timeline change; the server does the arithmetic. */
function ExplorePanel({ goal }: { goal: Goal }) {
  const connection = goal.connection;
  const [amount, setAmount] = useState('');
  const [more, setMore] = useState(true);
  const [result, setResult] = useState<ExploreResult | null>(null);
  const [shown, setShown] = useState<{ change: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!connection) return null;

  const run = async (text: string, isMore: boolean) => {
    const parsed = parseAmount(text);
    if (!parsed.ok) {
      setError(STATIC.exploreInvalid);
      return;
    }
    setError(null);
    setBusy(true);
    try {
      const change = isMore ? parsed.paise : -parsed.paise;
      const res = await exploreGoal(goal.id, change);
      setResult(res);
      setShown({ change });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="goal-explore">
      <div className="seg-toggle" role="group" aria-label={STATIC.exploreGroup}>
        <button type="button" aria-pressed={more} onClick={() => setMore(true)}>
          {STATIC.exploreMore}
        </button>
        <button type="button" aria-pressed={!more} onClick={() => setMore(false)}>
          {STATIC.exploreLess}
        </button>
      </div>
      <div className="field">
        <label htmlFor={`explore-${goal.id}`}>{STATIC.exploreLabel}</label>
        <div className="goal-explore-row">
          <input
            id={`explore-${goal.id}`}
            inputMode="decimal"
            autoComplete="off"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            aria-invalid={error ? true : undefined}
          />
          <button type="button" className="goal-btn" disabled={busy} onClick={() => void run(amount, more)}>
            {STATIC.exploreRun}
          </button>
        </div>
        {error && (
          <p className="field-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div className="goal-chips">
        {connection.categories.map((c) => (
          <button
            key={c.categoryId}
            type="button"
            className="chip"
            onClick={() => {
              const text = paiseToRupees(c.averageMonthlyMinor);
              setAmount(text);
              void run(text, more);
            }}
          >
            {fillLabel(c.name, c.averageMonthlyMinor)}
          </button>
        ))}
      </div>
      <p className="goal-result" role="status" aria-live="polite">
        {result && shown ? explorationText(shown.change, result.baseline, result.adjusted) : ''}
      </p>
    </div>
  );
}

function GoalCard({
  goal,
  basis,
  onEdit,
  onStatus,
  onRemove,
}: {
  goal: Goal;
  basis: GoalList['basis'];
  onEdit: () => void;
  onStatus: (status: 'ACTIVE' | 'COMPLETED' | 'ABANDONED') => void;
  onRemove: () => void;
}) {
  const active = goal.status === 'ACTIVE';
  const date = targetDateLine(goal);
  const status = statusLine(goal);
  const lines = projectionText(goal, basis);
  const [basisOpen, setBasisOpen] = useState(false);
  const showIncomplete =
    active && basis.mayBeIncomplete && goal.projection !== null && goal.projection.kind !== 'REACHED';

  return (
    <article className="card goal-card" aria-labelledby={`goal-${goal.id}-name`}>
      <div className="goal-head">
        <Ring percent={goal.progress.percentComplete} size={72} />
        <div className="goal-head-text">
          <h3 id={`goal-${goal.id}-name`} className="num goal-name">
            {goal.name}
          </h3>
          <p className="muted">{progressLine(goal)}</p>
          <p className="muted">{remainingLine(goal)}</p>
          {status && <p className="muted">{status}</p>}
          {date && <p className="goal-sub">{date}</p>}
          {goal.note && <p className="goal-sub">{goal.note}</p>}
        </div>
      </div>

      <p className="goal-sub goal-observed">{observedLine(goal)}</p>

      {lines.length > 0 && (
        <div className="goal-projection">
          {lines.map((l) => (
            <p key={l}>{l}</p>
          ))}
        </div>
      )}
      {active && goal.dateRange && rangeText(goal.dateRange) && (
        <p className="goal-sub goal-range">{rangeText(goal.dateRange)}</p>
      )}

      {showIncomplete && (
        <div className="goal-incomplete">
          <p>{INCOMPLETE_HEADLINE}</p>
          <ul>
            {incompleteReasons(basis).map((r) => (
              <li key={r}>{r}</li>
            ))}
          </ul>
        </div>
      )}

      {active && goal.projection && goal.projection.kind !== 'REACHED' && (
        <>
          <button
            type="button"
            className="link-btn"
            aria-expanded={basisOpen}
            aria-controls={`goal-${goal.id}-basis`}
            onClick={() => setBasisOpen((o) => !o)}
          >
            {basisOpen ? STATIC.howHeading : STATIC.basisHeading}
          </button>
          {basisOpen && (
            <div id={`goal-${goal.id}-basis`} className="goal-basis">
              <h4 className="goal-h4">{STATIC.howHeading}</h4>
              <p>{STATIC.howBody}</p>
            </div>
          )}
        </>
      )}

      {active && goal.projection?.kind === 'NO_SURPLUS' && <p className="goal-sub">{STATIC.connectionNoSurplus}</p>}

      {goal.connection && (
        <section className="goal-connection" aria-label={STATIC.connectionHeading}>
          <h4 className="goal-h4">{STATIC.connectionHeading}</h4>
          <p>{connectionIntro(goal.connection)}</p>
          <ul>
            {goal.connection.categories.map((c) => (
              <li key={c.categoryId}>{categoryAverage(c.name, c.averageMonthlyMinor)}</li>
            ))}
          </ul>
          <p>{connectionShift(goal.connection)}</p>
          <ExplorePanel goal={goal} />
        </section>
      )}

      <div className="goal-actions">
        {active ? (
          <>
            <button type="button" className="goal-btn" onClick={onEdit}>
              {STATIC.edit}
            </button>
            <button type="button" className="goal-btn" onClick={() => onStatus('COMPLETED')}>
              {STATIC.complete}
            </button>
            <button type="button" className="goal-btn" onClick={() => onStatus('ABANDONED')}>
              {STATIC.setAside}
            </button>
          </>
        ) : (
          <>
            <button type="button" className="goal-btn" onClick={onEdit}>
              {STATIC.edit}
            </button>
            <button type="button" className="goal-btn" onClick={() => onStatus('ACTIVE')}>
              {STATIC.restore}
            </button>
          </>
        )}
        <button type="button" className="link-btn" onClick={onRemove}>
          {STATIC.remove}
        </button>
      </div>
    </article>
  );
}

export function GoalsPage() {
  const features = useFeatures();
  const [data, setData] = useState<GoalList | null>(null);
  const [state, setState] = useState<'loading' | 'error' | 'ready'>('loading');
  const [editing, setEditing] = useState<Goal | null>(null);
  const [removing, setRemoving] = useState<Goal | null>(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const toastId = useRef(0);
  const say = useCallback((message: string) => setToast({ id: ++toastId.current, message }), []);

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setState('loading');
    try {
      setData(await listGoals());
      setState('ready');
    } catch {
      // A failed quiet refresh keeps what is already on screen.
      if (!quiet) setState('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const changeStatus = async (goal: Goal, status: 'ACTIVE' | 'COMPLETED' | 'ABANDONED') => {
    try {
      await updateGoal(goal.id, { status });
      say(status === 'COMPLETED' ? STATIC.toastCompleted : status === 'ABANDONED' ? STATIC.toastAbandoned : STATIC.toastRestored);
    } catch (err) {
      say(err instanceof ApiError && err.status === 404 ? STATIC.gone : STATIC.failed);
    }
    await load(true);
  };

  const confirmRemove = async () => {
    if (!removing) return;
    setRemoveBusy(true);
    setRemoveError(null);
    try {
      await deleteGoal(removing.id);
      setRemoving(null);
      say(STATIC.toastRemoved);
      await load(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        setRemoving(null);
        say(STATIC.gone);
        await load(true);
      } else {
        setRemoveError(STATIC.failed);
      }
    } finally {
      setRemoveBusy(false);
    }
  };

  const active = data?.items.filter((g) => g.status === 'ACTIVE') ?? [];
  const past = data?.items.filter((g) => g.status !== 'ACTIVE') ?? [];

  return (
    <div className="page-pad goals-page">
      <h1>{STATIC.title}</h1>
      <p className="muted goals-intro">{STATIC.intro}</p>

      {state === 'loading' && (
        <p className="card muted" role="status">
          {STATIC.loading}
        </p>
      )}

      {state === 'error' && (
        <div className="card" role="alert">
          <p>{STATIC.loadError}</p>
          <button type="button" className="goal-btn" onClick={() => void load()}>
            {STATIC.retry}
          </button>
        </div>
      )}

      {state === 'ready' && data && (
        <>
          {data.items.length === 0 && (
            <div className="card goal-empty">
              <b className="num">{STATIC.emptyTitle}</b>
              <p className="muted">{STATIC.emptyBody}</p>
            </div>
          )}

          {data.sharedSurplus.applies && (
            <p className="card goal-shared" role="note">
              {STATIC.sharedSurplus}
            </p>
          )}

          {data.items.length > 0 && active.length === 0 && <p className="card muted">{STATIC.noActive}</p>}

          {active.map((g) => (
            <GoalCard
              key={g.id}
              goal={g}
              basis={data.basis}
              onEdit={() => setEditing(g)}
              onStatus={(s) => void changeStatus(g, s)}
              onRemove={() => {
                setRemoveError(null);
                setRemoving(g);
              }}
            />
          ))}

          {past.length > 0 && (
            <>
              <h2 className="goal-h2">{STATIC.pastHeading}</h2>
              {past.map((g) => (
                <GoalCard
                  key={g.id}
                  goal={g}
                  basis={data.basis}
                  onEdit={() => setEditing(g)}
                  onStatus={(s) => void changeStatus(g, s)}
                  onRemove={() => {
                    setRemoveError(null);
                    setRemoving(g);
                  }}
                />
              ))}
            </>
          )}

          <AddGoalForm
            onAdded={() => {
              say(STATIC.toastAdded);
              void load(true);
            }}
          />

          {features.whatIf && <WhatIfPanel />}
        </>
      )}

      {editing && (
        <EditDialog
          goal={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            say(STATIC.toastSaved);
            void load(true);
          }}
          onGone={() => {
            setEditing(null);
            say(STATIC.gone);
            void load(true);
          }}
        />
      )}

      {removing && (
        <RemoveDialog
          goal={removing}
          busy={removeBusy}
          error={removeError}
          onCancel={() => setRemoving(null)}
          onConfirm={() => void confirmRemove()}
        />
      )}

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
