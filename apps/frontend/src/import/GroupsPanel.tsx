import { MERCHANT_COPY } from '../merchants/copy';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '../api/client';
import { createCategory, type Category, type CategoryType } from '../api/categories';
import {
  acceptSuggestions,
  assignGroup,
  listGroups,
  type GroupsPage,
  type ImportGroup,
} from '../api/imports';
import { formatRupees } from '../money';
import { COPY } from './copy';
import { Select } from '../components/Select';

interface Props {
  importId: string;
  categories: Category[];
  onCategoryAdded: (c: Category) => void;
  onMessage: (message: string) => void;
}

function GroupCard({
  group,
  categories,
  busy,
  onApply,
}: {
  group: ImportGroup;
  categories: Category[];
  busy: boolean;
  onApply: (group: ImportGroup, categoryId: string | null) => void;
}) {
  // Investing and transfer categories take money either way (Story 10.1).
  const options = categories.filter(
    (c) => c.type === 'INVESTING' || c.type === 'TRANSFER' || c.type === group.direction,
  );
  const current = group.state === 'assigned' ? (group.categoryId ?? '') : '';
  const [choice, setChoice] = useState(current);
  useEffect(() => setChoice(current), [current]);
  const suggested = group.suggestion ? categories.find((c) => c.id === group.suggestion?.categoryId) : undefined;
  const label = group.label;
  const changed = choice !== current && (choice !== '' || group.state !== 'none');

  return (
    <div className="card imp-group">
      <b>{label}</b>
      <div className="muted">
        {COPY.catRows(group.rowCount, formatRupees(group.totalMinor))}
        {group.direction === 'INCOME' ? COPY.catInLabel : ''}
      </div>
      {suggested && group.state === 'none' && (
        <div className="imp-suggest">
          <span className="muted">
            {group.suggestion?.source === 'memory'
              ? MERCHANT_COPY.importFromMemory(suggested.name)
              : COPY.catSuggested(suggested.name)}
          </span>
          <button type="button" className="link-btn" disabled={busy} onClick={() => setChoice(suggested.id)}>
            {COPY.catUseSuggestion}
          </button>
        </div>
      )}
      <Select
        ariaLabel={COPY.catSelectLabel(label)}
        value={choice}
        onChange={setChoice}
        options={[
          { value: '', label: group.state === 'mixed' ? COPY.catMixed : COPY.catNone },
          ...options.map((c) => ({ value: c.id, label: c.name })),
        ]}
      />
      <button
        type="button"
        className="imp-btn imp-apply"
        disabled={busy || !changed}
        onClick={() => onApply(group, choice === '' ? null : choice)}
      >
        {COPY.catApply(group.rowCount)}
      </button>
    </div>
  );
}

export function GroupsPanel({ importId, categories, onCategoryAdded, onMessage }: Props) {
  const [data, setData] = useState<GroupsPage | null>(null);
  const [items, setItems] = useState<ImportGroup[]>([]);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<CategoryType>('EXPENSE');

  const load = useCallback(
    async (p: number, append: boolean) => {
      try {
        const res = await listGroups(importId, p);
        setData(res);
        setItems((prev) => (append ? [...prev, ...res.items] : res.items));
        setPage(p);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : COPY.genericError);
      }
    },
    [importId],
  );

  useEffect(() => {
    void load(1, false);
  }, [load]);

  async function apply(group: ImportGroup, categoryId: string | null) {
    setBusy(true);
    setError(null);
    try {
      const res = await assignGroup(importId, group.key, group.direction, categoryId);
      // Reload every page shown so far, so nothing the person scrolled past is lost.
      const shown = Math.max(1, Math.ceil(items.length / 30));
      const first = await listGroups(importId, 1, shown * 30);
      setData(first);
      setItems(first.items);
      onMessage(COPY.catApplied(res.updated));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.genericError);
    } finally {
      setBusy(false);
    }
  }

  async function acceptAll() {
    setBusy(true);
    try {
      const res = await acceptSuggestions(importId);
      await load(1, false);
      onMessage(COPY.catUsedAll(res.updated));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.genericError);
    } finally {
      setBusy(false);
    }
  }

  async function addCategory(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;
    setBusy(true);
    setError(null);
    try {
      const c = await createCategory({ name, type: newType });
      onCategoryAdded(c);
      setNewName('');
      onMessage(COPY.catNewDone);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.genericError);
    } finally {
      setBusy(false);
    }
  }

  if (!data) {
    return (
      <p className="muted" role="status">
        {error ?? COPY.loading}
      </p>
    );
  }
  const s = data.summary;

  return (
    <div>
      <p className="muted" style={{ marginBottom: 10, lineHeight: 1.5 }}>
        {COPY.catIntro}
      </p>
      <div className="card" aria-live="polite">
        <b>{COPY.catGroups(s.groups, s.rows)}</b>
        <div className="muted">{COPY.catProgress(s.assignedRows, s.rows)}</div>
        {s.singleRowGroups > 0 && s.singleRowGroups >= s.groups / 2 && (
          <div className="muted imp-reason">{COPY.catSingles(s.singleRowGroups, s.groups)}</div>
        )}
        {!s.hasHistory && <div className="muted imp-reason">{COPY.catNoHistory}</div>}
        {s.groupsWithSuggestion > 0 && (
          <div className="imp-actions">
            <button type="button" className="imp-btn" disabled={busy} onClick={() => void acceptAll()}>
              {COPY.catUseAll}
            </button>
          </div>
        )}
      </div>

      <form className="card" onSubmit={(e) => void addCategory(e)}>
        <b>{COPY.catNewTitle}</b>
        <div className="imp-edit-grid">
          <div className="imp-field imp-wide">
            <label htmlFor="new-cat-name">{COPY.catNewName}</label>
            <input
              id="new-cat-name"
              className="imp-select"
              maxLength={40}
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <div className="imp-field">
            <label htmlFor="new-cat-type">{COPY.catNewKind}</label>
            <Select
              id="new-cat-type"
              value={newType}
              onChange={(v) => setNewType(v as CategoryType)}
              options={[
                { value: 'EXPENSE', label: COPY.catNewSpend },
                { value: 'INCOME', label: COPY.catNewIncome },
                { value: 'INVESTING', label: COPY.catNewInvesting },
                { value: 'TRANSFER', label: COPY.catNewTransfer },
              ]}
            />
          </div>
        </div>
        <div className="imp-actions">
          <button type="submit" className="imp-btn" disabled={busy || newName.trim() === ''}>
            {COPY.catNewAdd}
          </button>
        </div>
      </form>

      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      {items.map((g) => (
        <GroupCard key={`${g.direction}|${g.key}`} group={g} categories={categories} busy={busy} onApply={(grp, c) => void apply(grp, c)} />
      ))}
      {items.length < data.total && (
        <button type="button" className="link-btn" onClick={() => void load(page + 1, true)}>
          {COPY.catMore}
        </button>
      )}
    </div>
  );
}
