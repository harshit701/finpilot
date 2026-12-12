import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Popover } from './Popover';

export interface SelectOption {
  value: string;
  label: string;
  /** Options with the same group are listed together under a small heading. */
  group?: string;
}

/**
 * The app's own dropdown, in place of the browser's. It keeps focus on the
 * trigger and follows the combobox/listbox pattern, so it works with the
 * keyboard and with a screen reader.
 */
export function Select({
  id,
  value,
  onChange,
  options,
  disabled,
  className,
  invalid,
  ariaLabel,
  placeholder,
}: {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  disabled?: boolean;
  className?: string;
  invalid?: boolean;
  ariaLabel?: string;
  placeholder?: string;
}) {
  const auto = useId();
  const listId = `${id ?? auto}-list`;
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const selected = options.findIndex((o) => o.value === value);
  const current = selected >= 0 ? options[selected] : undefined;

  const close = useCallback(() => setOpen(false), []);
  const show = () => {
    setActive(Math.max(0, selected));
    setOpen(true);
  };

  const choose = (i: number) => {
    const o = options[i];
    if (o) onChange(o.value);
    setOpen(false);
    trigger.current?.focus();
  };

  const rows = useMemo(() => {
    const out: ({ kind: 'group'; label: string } | { kind: 'option'; index: number })[] = [];
    let last: string | undefined;
    options.forEach((o, index) => {
      if (o.group && o.group !== last) out.push({ kind: 'group', label: o.group });
      last = o.group;
      out.push({ kind: 'option', index });
    });
    return out;
  }, [options]);

  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, listId]);

  const onKeyDown = (e: KeyboardEvent<HTMLButtonElement>) => {
    const last = options.length - 1;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        show();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown':
        e.preventDefault();
        setActive((a) => Math.min(last, a + 1));
        break;
      case 'ArrowUp':
        e.preventDefault();
        setActive((a) => Math.max(0, a - 1));
        break;
      case 'Home':
        e.preventDefault();
        setActive(0);
        break;
      case 'End':
        e.preventDefault();
        setActive(last);
        break;
      case 'Enter':
      case ' ':
        e.preventDefault();
        choose(active);
        break;
      case 'Escape':
        // Closes only the list, not the dialog the list sits in.
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        break;
      case 'Tab':
        setOpen(false);
        break;
      default:
        if (e.key.length === 1) {
          const i = options.findIndex((o) => o.label.toLowerCase().startsWith(e.key.toLowerCase()));
          if (i >= 0) setActive(i);
        }
    }
  };

  return (
    <>
      <button
        ref={trigger}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? `${listId}-${active}` : undefined}
        aria-label={ariaLabel}
        aria-invalid={invalid ? true : undefined}
        disabled={disabled}
        className={`select-trigger ${className ?? ''}`}
        onClick={() => (open ? close() : show())}
        onKeyDown={onKeyDown}
      >
        <span className={current ? 'select-value' : 'select-value select-placeholder'}>
          {current ? current.label : (placeholder ?? 'Choose')}
        </span>
        <svg className="select-caret" viewBox="0 0 24 24" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && (
        <Popover anchor={trigger} onClose={close} id={listId} className="select-list">
          <div role="listbox" aria-label={ariaLabel}>
            {rows.map((r, n) =>
              r.kind === 'group' ? (
                <div key={`g${n}`} className="select-group" role="presentation">
                  {r.label}
                </div>
              ) : (
                <div
                  key={r.index}
                  id={`${listId}-${r.index}`}
                  role="option"
                  aria-selected={r.index === selected}
                  className={`select-option${r.index === active ? ' is-active' : ''}${r.index === selected ? ' is-selected' : ''}`}
                  // Keep focus on the trigger while the pointer works the list.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setActive(r.index)}
                  onClick={() => choose(r.index)}
                >
                  <span>{options[r.index].label}</span>
                  {r.index === selected && (
                    <svg viewBox="0 0 24 24" aria-hidden="true" className="select-check">
                      <path d="m5 12 5 5 9-10" />
                    </svg>
                  )}
                </div>
              ),
            )}
          </div>
        </Popover>
      )}
    </>
  );
}
