import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { KIND_COPY, KIND_ORDER } from './categoryCopy';
import { ApiError } from '../api/client';
import {
  createCategory,
  deleteCategory,
  listCategories,
  restoreDefaultCategories,
  updateCategory,
  type Category,
  type CategoryType,
} from '../api/categories';
import { Select } from '../components/Select';

const GENERIC_ERROR = 'Something went wrong. Please try again.';

function errorText(err: unknown) {
  return err instanceof ApiError ? err.message : GENERIC_ERROR;
}

function countLabel(n: number) {
  return `${n} ${n === 1 ? 'entry' : 'entries'}`;
}

function DeleteDialog({
  category,
  all,
  onClose,
  onDeleted,
}: {
  category: Category;
  all: Category[];
  onClose: () => void;
  onDeleted: () => void;
}) {
  const n = category.transactionCount;
  const targets = all.filter((c) => c.type === category.type && c.id !== category.id);
  const [choice, setChoice] = useState<'move' | 'leave'>(targets.length > 0 ? 'move' : 'leave');
  const [target, setTarget] = useState(targets[0]?.id ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const firstRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    firstRef.current?.focus();
  }, []);

  async function confirm() {
    setError(null);
    setBusy(true);
    try {
      if (n === 0) {
        await deleteCategory(category.id);
      } else if (choice === 'move' && target) {
        await deleteCategory(category.id, { reassignTo: target });
      } else {
        await deleteCategory(category.id, { uncategorise: true });
      }
      onDeleted();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="modal card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-title"
        onKeyDown={(e) => {
          if (e.key === 'Escape') onClose();
        }}
      >
        <b className="num" id="delete-title" style={{ fontSize: 18 }}>
          Delete {category.name}?
        </b>
        {n === 0 ? (
          <p className="muted" style={{ lineHeight: 1.5, marginTop: 8 }}>
            No entries use this category.
          </p>
        ) : (
          <div className="field">
            <p className="muted" style={{ lineHeight: 1.5, marginTop: 8 }}>
              {countLabel(n)} {n === 1 ? 'uses' : 'use'} {category.name}. Choose what happens to{' '}
              {n === 1 ? 'it' : 'them'}. No entry is deleted.
            </p>
            <label className="choice">
              <input
                type="radio"
                name="delete-choice"
                checked={choice === 'move'}
                disabled={targets.length === 0}
                ref={(el) => {
                  if (choice === 'move') firstRef.current = el;
                }}
                onChange={() => setChoice('move')}
              />
              Move them to another category
            </label>
            {choice === 'move' && targets.length > 0 && (
              <Select
                ariaLabel="Move entries to"
                value={target}
                onChange={setTarget}
                options={targets.map((c) => ({ value: c.id, label: c.name }))}
              />
            )}
            <label className="choice">
              <input
                type="radio"
                name="delete-choice"
                checked={choice === 'leave'}
                ref={(el) => {
                  if (choice === 'leave') firstRef.current = el;
                }}
                onChange={() => setChoice('leave')}
              />
              Leave them without a category
            </label>
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button
            type="button"
            className="link-btn"
            onClick={onClose}
            ref={(el) => {
              if (n === 0) firstRef.current = el;
            }}
          >
            Keep it
          </button>
          <button type="button" className="link-btn" onClick={confirm} disabled={busy}>
            {busy ? 'Deleting…' : 'Delete category'}
          </button>
        </div>
      </div>
    </div>
  );
}

function CategoryRow({
  category,
  onRenamed,
  onDelete,
}: {
  category: Category;
  onRenamed: () => void;
  onDelete: (c: Category) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(category.name);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const next = name.trim().replace(/\s+/g, ' ');
    if (!next) {
      setError('Enter a name.');
      return;
    }
    if (next === category.name) {
      setEditing(false);
      setError(null);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await updateCategory(category.id, { name: next });
      setEditing(false);
      onRenamed();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function cancel() {
    setEditing(false);
    setName(category.name);
    setError(null);
  }

  if (editing) {
    return (
      <li className="cat-row">
        <form onSubmit={save} className="field cat-edit">
          <input
            aria-label={`New name for ${category.name}`}
            maxLength={40}
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') cancel();
            }}
          />
          <div>
            <button type="submit" className="link-btn" disabled={busy}>
              Save
            </button>
            <button type="button" className="link-btn" onClick={cancel}>
              Cancel
            </button>
          </div>
          {error && (
            <p className="field-error" role="alert">
              {error}
            </p>
          )}
        </form>
      </li>
    );
  }

  return (
    <li className="cat-row">
      <span>
        {category.icon ? <span aria-hidden="true">{category.icon} </span> : null}
        {category.name} <span className="muted">· {category.transactionCount}</span>
      </span>
      <span>
        <button
          type="button"
          className="link-btn"
          aria-label={`Rename ${category.name}`}
          onClick={() => setEditing(true)}
        >
          Rename
        </button>
        <button
          type="button"
          className="link-btn"
          aria-label={`Delete ${category.name}`}
          onClick={() => onDelete(category)}
        >
          Delete
        </button>
      </span>
    </li>
  );
}

function CategoryGroup({
  title,
  blurb,
  items,
  onRenamed,
  onDelete,
}: {
  title: string;
  blurb: string;
  items: Category[];
  onRenamed: () => void;
  onDelete: (c: Category) => void;
}) {
  return (
    <>
      <h2>{title}</h2>
      <p className="muted" style={{ margin: '0 0 8px', lineHeight: 1.5 }}>
        {blurb}
      </p>
      <div className="card" style={{ padding: '6px 16px' }}>
        {items.length === 0 ? (
          <p className="muted" style={{ padding: '8px 0' }}>
            None here. You can restore the starting categories below, or add your own.
          </p>
        ) : (
          <ul className="cat-list">
            {items.map((c) => (
              <CategoryRow key={c.id} category={c} onRenamed={onRenamed} onDelete={onDelete} />
            ))}
          </ul>
        )}
      </div>
    </>
  );
}

export function CategoriesPage() {
  const navigate = useNavigate();
  const [items, setItems] = useState<Category[]>([]);
  const [uncategorised, setUncategorised] = useState(0);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const [restoreMessage, setRestoreMessage] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [newType, setNewType] = useState<CategoryType>('EXPENSE');
  const [newName, setNewName] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const refetch = useCallback(async () => {
    try {
      const data = await listCategories();
      setItems(data.items);
      setUncategorised(data.uncategorisedCount);
      setLoadError(null);
    } catch (err) {
      setLoadError(errorText(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  async function handleAdd(event: FormEvent) {
    event.preventDefault();
    const name = newName.trim().replace(/\s+/g, ' ');
    if (!name) {
      setAddError('Enter a name.');
      return;
    }
    setAdding(true);
    setAddError(null);
    setNotice(null);
    try {
      await createCategory({ name, type: newType });
      setNewName('');
      setNotice('Category added.');
      await refetch();
    } catch (err) {
      setAddError(errorText(err));
    } finally {
      setAdding(false);
    }
  }

  async function handleRestore() {
    setRestoring(true);
    setRestoreMessage(null);
    try {
      const { restored } = await restoreDefaultCategories();
      setRestoreMessage(
        restored === 0
          ? 'Nothing to restore.'
          : `${restored} starting ${restored === 1 ? 'category' : 'categories'} restored.`,
      );
      await refetch();
    } catch (err) {
      setRestoreMessage(errorText(err));
    } finally {
      setRestoring(false);
    }
  }


  return (
    <div className="page-pad">
      <div className="cat-head">
        <button
          type="button"
          className="icon-btn back-btn"
          aria-label="Back to settings"
          onClick={() => navigate('/settings')}
        >
          <span aria-hidden="true">←</span>
        </button>
        <h1>Categories</h1>
      </div>
      <p className="muted" style={{ margin: '12px 0', lineHeight: 1.5 }}>
        Your own names. Changes apply to past entries too. A category cannot switch to another kind. To
        change it, delete it and create a new one.
      </p>

      {loading && (
        <p className="muted" role="status">
          Loading…
        </p>
      )}
      {loadError && (
        <p className="form-error" role="alert">
          {loadError}
        </p>
      )}
      {notice && (
        <p className="muted" role="status">
          {notice}
        </p>
      )}

      {!loading && !loadError && (
        <>
          {uncategorised > 0 && (
            <p className="muted" style={{ marginBottom: 8 }}>
              {countLabel(uncategorised)} {uncategorised === 1 ? 'has' : 'have'} no category.
            </p>
          )}
          {KIND_ORDER.map((kind) => (
            <CategoryGroup
              key={kind}
              title={KIND_COPY[kind].title}
              blurb={KIND_COPY[kind].blurb}
              items={items.filter((c) => c.type === kind)}
              onRenamed={refetch}
              onDelete={setDeleting}
            />
          ))}
        </>
      )}

      <div className="card" style={{ marginTop: 14 }}>
        <b className="num" style={{ fontSize: 18 }}>
          Restore starting categories
        </b>
        <p className="muted" style={{ lineHeight: 1.5, margin: '4px 0 10px' }}>
          Brings back any starting category you deleted. Your own categories and entries are not changed.
        </p>
        <button type="button" className="link-btn" onClick={handleRestore} disabled={restoring}>
          {restoring ? 'Restoring…' : 'Restore'}
        </button>
        {restoreMessage && (
          <p className="muted" role="status">
            {restoreMessage}
          </p>
        )}
      </div>

      <h2>New category</h2>
      <form className="card field" onSubmit={handleAdd}>
        <div className="seg-toggle" role="group" aria-label="Type">
          {KIND_ORDER.map((kind) => (
            <button key={kind} type="button" aria-pressed={newType === kind} onClick={() => setNewType(kind)}>
              {KIND_COPY[kind].title}
            </button>
          ))}
        </div>
        <p className="muted" style={{ margin: 0, lineHeight: 1.5 }}>
          {KIND_COPY[newType].blurb}
        </p>
        <label htmlFor="new-category-name">Name</label>
        <input
          id="new-category-name"
          maxLength={40}
          placeholder="e.g. Fuel"
          value={newName}
          onChange={(e) => setNewName(e.target.value)}
        />
        {addError && (
          <p className="field-error" role="alert">
            {addError}
          </p>
        )}
        <button type="submit" className="cta" disabled={adding}>
          {adding ? 'Adding…' : 'Add'}
        </button>
      </form>

      {deleting && (
        <DeleteDialog
          category={deleting}
          all={items}
          onClose={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            setNotice('Category deleted.');
            void refetch();
          }}
        />
      )}
    </div>
  );
}
