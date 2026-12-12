import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Popover } from './Popover';
import { formatDay, todayInIST } from '../dates';

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const parse = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return { y, m, d: day };
};
const iso = (y: number, m: number, d: number) => new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10);
const shiftDays = (date: string, n: number) => {
  const { y, m, d } = parse(date);
  return iso(y, m, d + n);
};
const shiftMonths = (date: string, n: number) => {
  const { y, m } = parse(date);
  return iso(y, m + n, 1);
};

/**
 * The app's own date field, in place of the browser's. Values are calendar
 * dates (YYYY-MM-DD), and weeks start on Monday as everywhere else.
 */
export function DatePicker({
  id,
  value,
  onChange,
  min,
  max,
  disabled,
  invalid,
  className,
  placeholder = 'Any date',
  clearable,
  ariaLabel,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  invalid?: boolean;
  className?: string;
  placeholder?: string;
  /** Adds a Clear action, for filters where "no date" is a valid answer. */
  clearable?: boolean;
  ariaLabel?: string;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const today = todayInIST();

  const clamp = useCallback(
    (d: string) => (min && d < min ? min : max && d > max ? max : d),
    [min, max],
  );
  // The day the keyboard is on; the month shown follows it.
  const [focus, setFocus] = useState(value || clamp(today));

  const close = useCallback(() => setOpen(false), []);
  const show = () => {
    setFocus(value || clamp(today));
    setOpen(true);
  };

  const pick = (d: string) => {
    onChange(d);
    setOpen(false);
    trigger.current?.focus();
  };

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={ariaLabel}
        aria-invalid={invalid ? true : undefined}
        disabled={disabled}
        className={`select-trigger ${className ?? ''}`}
        onClick={() => (open ? close() : show())}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            setOpen(false);
          }
        }}
      >
        <span className={value ? 'select-value' : 'select-value select-placeholder'}>
          {value ? formatDay(value, today) : placeholder}
        </span>
        <svg className="select-caret" viewBox="0 0 24 24" aria-hidden="true">
          <rect x="4" y="5" width="16" height="15" rx="2" />
          <path d="M4 10h16M9 3v4M15 3v4" />
        </svg>
      </button>
      {open && (
        <Popover anchor={trigger} onClose={close} className="cal-pop" matchWidth={false} minWidth={288}>
          <Calendar
            selected={value}
            focus={focus}
            setFocus={setFocus}
            today={today}
            min={min}
            max={max}
            clamp={clamp}
            onPick={pick}
            onClear={clearable ? () => pick('') : undefined}
            onClose={() => {
              setOpen(false);
              trigger.current?.focus();
            }}
          />
        </Popover>
      )}
    </>
  );
}

function Calendar({
  selected,
  focus,
  setFocus,
  today,
  min,
  max,
  clamp,
  onPick,
  onClear,
  onClose,
}: {
  selected: string;
  focus: string;
  setFocus: (d: string) => void;
  today: string;
  min?: string;
  max?: string;
  clamp: (d: string) => string;
  onPick: (d: string) => void;
  onClear?: () => void;
  onClose: () => void;
}) {
  const gridRef = useRef<HTMLDivElement>(null);
  const { y, m } = parse(focus);
  const first = iso(y, m, 1);
  // Monday-first: JS Sunday=0 becomes 6.
  const lead = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells: (string | null)[] = [
    ...Array<null>(lead).fill(null),
    ...Array.from({ length: daysInMonth }, (_, i) => iso(y, m, i + 1)),
  ];

  const out = (d: string) => (min !== undefined && d < min) || (max !== undefined && d > max);
  const lastOfMonth = iso(y, m, daysInMonth);
  const canPrev = min === undefined || min < first;
  const canNext = max === undefined || max > lastOfMonth;

  const move = (to: string) => setFocus(clamp(to));

  // Keep real focus on the day the keyboard is on.
  useEffect(() => {
    gridRef.current?.querySelector<HTMLElement>('button[tabindex="0"]')?.focus();
  }, [focus]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const step: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (e.key in step) {
      e.preventDefault();
      move(shiftDays(focus, step[e.key]));
    } else if (e.key === 'PageUp' || e.key === 'PageDown') {
      e.preventDefault();
      const dir = e.key === 'PageUp' ? -1 : 1;
      move(shiftMonths(focus, dir).slice(0, 8) + String(Math.min(parse(focus).d, 28)).padStart(2, '0'));
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  return (
    <div className="cal" role="dialog" aria-label="Choose a date" onKeyDown={onKey}>
      <div className="cal-head">
        <button
          type="button"
          className="cal-nav"
          aria-label="Previous year"
          disabled={min !== undefined && min >= iso(y, 1, 1)}
          onClick={() => move(iso(y - 1, m, 1))}
        >
          «
        </button>
        <button
          type="button"
          className="cal-nav"
          aria-label="Previous month"
          disabled={!canPrev}
          onClick={() => move(shiftMonths(focus, -1))}
        >
          ‹
        </button>
        <div className="cal-title" aria-live="polite">
          {MONTHS[m - 1]} {y}
        </div>
        <button
          type="button"
          className="cal-nav"
          aria-label="Next month"
          disabled={!canNext}
          onClick={() => move(shiftMonths(focus, 1))}
        >
          ›
        </button>
        <button
          type="button"
          className="cal-nav"
          aria-label="Next year"
          disabled={max !== undefined && max <= iso(y, 12, 31)}
          onClick={() => move(iso(y + 1, m, 1))}
        >
          »
        </button>
      </div>
      <div className="cal-grid" ref={gridRef} role="grid">
        {WEEKDAYS.map((w) => (
          <div key={w} className="cal-dow" role="columnheader">
            {w}
          </div>
        ))}
        {cells.map((d, i) =>
          d === null ? (
            <div key={`b${i}`} />
          ) : (
            <button
              key={d}
              type="button"
              role="gridcell"
              tabIndex={d === focus ? 0 : -1}
              disabled={out(d)}
              aria-selected={d === selected}
              aria-current={d === today ? 'date' : undefined}
              aria-label={formatDay(d, today)}
              className={`cal-day${d === selected ? ' is-selected' : ''}${d === today ? ' is-today' : ''}`}
              onClick={() => onPick(d)}
            >
              {parse(d).d}
            </button>
          ),
        )}
      </div>
      <div className="cal-foot">
        <button type="button" className="link-btn" disabled={out(today)} onClick={() => onPick(today)}>
          Today
        </button>
        {onClear && (
          <button type="button" className="link-btn" onClick={onClear}>
            Clear
          </button>
        )}
      </div>
    </div>
  );
}
