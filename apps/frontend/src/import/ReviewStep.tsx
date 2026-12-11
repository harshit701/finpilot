import { useCallback, useEffect, useRef, useState } from 'react';
import { listCategories, type Category } from '../api/categories';
import type { ImportView, RowCounts, RowsView } from '../api/imports';
import { Toast, type ToastData } from '../components/Toast';
import { COPY } from './copy';
import { GroupsPanel } from './GroupsPanel';
import { RowsPanel } from './RowsPanel';

type Tab = 'attention' | 'duplicates' | 'categories' | 'all';

interface Props {
  view: ImportView;
  onBack: () => void;
  /** Rendered below the tabs: the next step's call to action. */
  footer?: (counts: RowCounts | null) => React.ReactNode;
}

export function ReviewStep({ view, onBack, footer }: Props) {
  const [counts, setCounts] = useState<RowCounts | null>(view.counts);
  const [categories, setCategories] = useState<Category[]>([]);
  const [tab, setTab] = useState<Tab | null>(null);
  const [toast, setToast] = useState<ToastData | null>(null);
  const toastId = useRef(0);

  useEffect(() => {
    listCategories()
      .then((l) => setCategories(l.items))
      .catch(() => setCategories([]));
  }, []);

  // Open on the first thing that needs a person, else on categories.
  useEffect(() => {
    if (tab !== null || !counts) return;
    setTab(counts.needsAttention + counts.unusable > 0 ? 'attention' : counts.duplicates > 0 ? 'duplicates' : 'categories');
  }, [counts, tab]);

  const onCounts = useCallback((c: RowCounts) => setCounts(c), []);
  const say = useCallback((message: string) => setToast({ id: ++toastId.current, message }), []);

  const c = counts;
  const attention = c ? c.needsAttention + c.unusable : 0;
  const tabs: { id: Tab; label: string }[] = [
    { id: 'attention', label: COPY.tabAttention(attention) },
    { id: 'duplicates', label: COPY.tabDuplicates(c ? c.duplicates + c.notDuplicates : 0) },
    { id: 'categories', label: COPY.tabCategories },
    { id: 'all', label: COPY.tabAll(c?.total ?? 0) },
  ];
  const rowsView: RowsView = tab === 'attention' ? 'attention' : tab === 'duplicates' ? 'duplicates' : 'all';

  return (
    <>
      <h1>{COPY.reviewTitle}</h1>
      <p className="muted" style={{ margin: '6px 0 14px', lineHeight: 1.5 }}>
        {COPY.reviewIntro}
      </p>

      {c && (
        <div className="card" aria-live="polite">
          <b className="h3">{COPY.countsTitle}</b>
          <div className="imp-counts">
            <span>{COPY.countReady(c.ready + c.notDuplicates)}</span>
            <span>{COPY.countAttention(attention)}</span>
            <span>{COPY.countDuplicates(c.duplicates)}</span>
            <span>{COPY.countExcluded(c.excluded)}</span>
          </div>
        </div>
      )}

      <div className="imp-tabs" role="tablist" aria-label={COPY.reviewTitle}>
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={tab === t.id ? 'is-on' : ''}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'categories' ? (
        <GroupsPanel
          importId={view.id}
          categories={categories}
          onCategoryAdded={(cat) => setCategories((prev) => [...prev, cat])}
          onMessage={say}
        />
      ) : (
        tab && (
          <RowsPanel
            key={tab}
            importId={view.id}
            view={rowsView}
            categories={categories}
            onCounts={onCounts}
            onMessage={say}
          />
        )
      )}

      <p className="muted imp-center">{COPY.reviewSaved}</p>
      {footer?.(counts)}
      <div className="imp-actions">
        <button type="button" className="link-btn" onClick={onBack}>
          {COPY.back}
        </button>
      </div>
      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </>
  );
}
