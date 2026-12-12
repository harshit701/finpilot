import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '../api/client';
import {
  confirmMapping,
  previewMapping,
  type AmountMode,
  type ColumnMapping,
  type DateFormat,
  type ImportView,
  type MappingPreview,
} from '../api/imports';
import { formatDay } from '../dates';
import { formatRupees } from '../money';
import { COPY } from './copy';
import { DATE_FORMATS, DATE_FORMAT_LABELS, exampleDate } from './format';
import { Select } from '../components/Select';

interface Props {
  view: ImportView;
  onConfirmed: (view: ImportView) => void;
  onBack: () => void;
}

const LAYOUTS: { value: AmountMode; label: string }[] = [
  { value: 'signed', label: COPY.layoutSigned },
  { value: 'split', label: COPY.layoutSplit },
  { value: 'indicator', label: COPY.layoutIndicator },
];

type RoleKey = 'date' | 'description' | 'amount' | 'debit' | 'credit' | 'indicator' | 'reference';

export function MapStep({ view, onConfirmed, onBack }: Props) {
  const [m, setM] = useState<ColumnMapping>(view.mapping ?? view.suggestedMapping);
  const [preview, setPreview] = useState<MappingPreview | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Live preview: re-read the file's rows whenever a choice changes.
  useEffect(() => {
    const ctl = new AbortController();
    const timer = setTimeout(() => {
      previewMapping(view.id, m, ctl.signal)
        .then(setPreview)
        .catch((err: unknown) => {
          if (ctl.signal.aborted) return;
          setError(err instanceof ApiError ? err.message : COPY.genericError);
        });
    }, 200);
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [view.id, m]);

  const set = <K extends keyof ColumnMapping>(key: K, value: ColumnMapping[K]) => {
    setError(null);
    setM((prev) => ({ ...prev, [key]: value }));
  };

  const firstSample = view.sampleRows[0];
  const sampleOf = (col: number) => (firstSample?.[col] ? ` · ${firstSample[col].slice(0, 24)}` : '');

  // A plain function, not a component, so selects keep focus while state changes.
  function columnSelect(role: RoleKey, label: string) {
    const value = m[role];
    const confidence = view.detection.roles[role]?.confidence;
    const guessed = confidence && value === view.detection.roles[role]?.column;
    const id = `map-${role}`;
    return (
      <div className="imp-field" key={role}>
        <label htmlFor={id}>{label}</label>
        <Select
          id={id}
          value={value === null ? '' : String(value)}
          onChange={(v) => set(role, v === '' ? null : Number(v))}
          options={[
            { value: '', label: role === 'reference' ? COPY.noColumn : COPY.chooseColumn },
            ...view.headers.map((h, i) => ({ value: String(i), label: `${h}${sampleOf(i)}` })),
          ]}
        />
        {guessed && <span className={`imp-conf imp-conf-${confidence}`}>{COPY.confidenceNote[confidence]}</span>}
      </div>
    );
  }

  const dateCell = m.date !== null ? (firstSample?.[m.date] ?? '') : '';
  const dmy = exampleDate(dateCell, 'DMY');
  const mdy = exampleDate(dateCell, 'MDY');
  const askDate = view.detection.dateAmbiguous && dmy !== null && mdy !== null;

  const dateOptions = useMemo(() => {
    const seen = new Set(view.detection.dateOptions.map((o) => o.format));
    return [
      ...view.detection.dateOptions.map((o) => o.format),
      ...DATE_FORMATS.filter((f) => !seen.has(f)),
    ];
  }, [view.detection.dateOptions]);

  async function save() {
    setSaving(true);
    setError(null);
    try {
      onConfirmed(await confirmMapping(view.id, m));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : COPY.genericError);
      setSaving(false);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const problems = preview?.problems ?? [];

  return (
    <>
      <h1>{COPY.matchTitle}</h1>
      <p className="muted" style={{ margin: '6px 0 14px', lineHeight: 1.5 }}>
        {COPY.matchIntro}
      </p>

      <div className="card imp-file">
        <span>
          <b>{view.fileName}</b>
          <span className="muted imp-block">{COPY.fileCard(view.rowCount, view.fileFormat)}</span>
        </span>
      </div>

      {view.detection.savedMapping !== 'none' && view.detection.savedMappingNote && (
        <p className="imp-note" role="status">
          {view.detection.savedMappingNote}
        </p>
      )}
      {view.notices
        .filter((n) => n.code !== 'no_data_rows')
        .map((n) => (
          <p className="imp-note" key={n.code} role="status">
            {n.message}
          </p>
        ))}
      {view.detection.findings.map((f) => (
        <p className="imp-note" key={f.code} role="status">
          {f.message}
        </p>
      ))}

      <div className="card">
        {columnSelect('date', COPY.roleDate)}

        {askDate && (
          <fieldset className="imp-ask">
            <legend>{COPY.dateAskTitle}</legend>
            <p className="muted">{COPY.dateAskBody(dateCell)}</p>
            {(['DMY', 'MDY'] as const).map((f) => (
              <label key={f} className="imp-radio">
                <input type="radio" name="date-format" checked={m.dateFormat === f} onChange={() => set('dateFormat', f)} />
                {COPY.dateOption(DATE_FORMAT_LABELS[f], f === 'DMY' ? dmy : mdy)}
              </label>
            ))}
          </fieldset>
        )}

        <div className="imp-field">
          <label htmlFor="map-dateformat">{COPY.dateFormatLabel}</label>
          <Select
            id="map-dateformat"
            value={m.dateFormat ?? ''}
            onChange={(v) => set('dateFormat', v === '' ? null : (v as DateFormat))}
            options={[
              { value: '', label: COPY.chooseColumn },
              ...dateOptions.map((f) => ({ value: f, label: DATE_FORMAT_LABELS[f] })),
            ]}
          />
        </div>

        {columnSelect('description', COPY.roleDescription)}

        <div className="imp-field">
          <label htmlFor="map-layout">{COPY.roleAmountLayout}</label>
          <Select
            id="map-layout"
            value={m.amountMode}
            onChange={(v) => set('amountMode', v as AmountMode)}
            options={LAYOUTS.map((l) => ({ value: l.value, label: l.label }))}
          />
        </div>

        {m.amountMode === 'split' ? (
          <>
            {columnSelect('debit', COPY.roleDebit)}
            {columnSelect('credit', COPY.roleCredit)}
          </>
        ) : (
          columnSelect('amount', COPY.roleAmount)
        )}
        {m.amountMode === 'indicator' && columnSelect('indicator', COPY.roleIndicator)}
        {m.amountMode === 'signed' && (
          <div className="imp-field">
            <label htmlFor="map-neg">{COPY.negativeMeans}</label>
            <Select
              id="map-neg"
              value={m.negativeMeans}
              onChange={(v) => set('negativeMeans', v as 'out' | 'in')}
              options={[
                { value: 'out', label: COPY.negativeOut },
                { value: 'in', label: COPY.negativeIn },
              ]}
            />
          </div>
        )}
        {columnSelect('reference', COPY.roleReference)}
      </div>

      <h2 className="imp-h2">{COPY.readTitle}</h2>
      <div className="card imp-read" aria-live="polite">
        {preview && preview.samples.length > 0 ? (
          <>
            {preview.samples.map((s, i) => (
              <div key={i} className="imp-read-row">
                <span>
                  {s.date ? formatDay(s.date, today) : '—'} · {s.description ?? COPY.noDescription}
                </span>
                <b className="num">
                  {s.amountMinor !== null && s.direction
                    ? `${s.direction === 'INCOME' ? 'In' : 'Out'} ${formatRupees(s.amountMinor)}`
                    : '—'}
                </b>
                {s.problems.map((p) => (
                  <span className="muted imp-block" key={p}>
                    {COPY.readProblem(p)}
                  </span>
                ))}
              </div>
            ))}
            <p className="muted" style={{ marginTop: 8 }}>
              {COPY.readableCount(preview.totals.readable, preview.totals.rows)}
            </p>
          </>
        ) : (
          <p className="muted">{preview ? COPY.nothingAddedYet : COPY.loading}</p>
        )}
      </div>

      <h2 className="imp-h2">{COPY.sampleTitle}</h2>
      <div className="card imp-table-wrap">
        <table className="imp-table">
          <thead>
            <tr>
              {view.headers.map((h, i) => (
                <th key={i}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {view.sampleRows.slice(0, 5).map((r, i) => (
              <tr key={i}>
                {view.headers.map((_h, c) => (
                  <td key={c}>{r[c] ?? ''}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {problems.length > 0 && (
        <ul className="imp-problems" role="status">
          {problems.map((p) => (
            <li key={p.field + p.message}>{p.message}</li>
          ))}
        </ul>
      )}
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}

      <button type="button" className="cta" disabled={saving || !preview?.canConfirm} onClick={() => void save()}>
        {saving ? COPY.mappingSaving : COPY.continueToReview}
      </button>
      <p className="muted imp-center">{COPY.nothingAddedYet}</p>
      <div className="imp-actions">
        <button type="button" className="link-btn" onClick={onBack}>
          {COPY.back}
        </button>
      </div>
    </>
  );
}
