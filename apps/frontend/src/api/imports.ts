import { ApiError, apiFetch } from './client';
import { getSession } from '../auth/session';

export type ImportStatus = 'UPLOADED' | 'MAPPED' | 'PREVIEWED' | 'COMMITTED' | 'REVERSED';
export type AmountMode = 'signed' | 'split' | 'indicator';
export type DateFormat = 'YMD' | 'DMY' | 'MDY' | 'DMY_TEXT' | 'MDY_TEXT' | 'YYYYMMDD' | 'SERIAL';
export type Direction = 'EXPENSE' | 'INCOME';
export type Confidence = 'high' | 'medium' | 'low';

/** Which column of the file plays each role. Null means the role is not used. */
export interface ColumnMapping {
  date: number | null;
  description: number | null;
  amountMode: AmountMode;
  amount: number | null;
  debit: number | null;
  credit: number | null;
  indicator: number | null;
  negativeMeans: 'out' | 'in';
  dateFormat: DateFormat | null;
  reference: number | null;
}

export interface RoleGuess {
  column: number;
  confidence: Confidence;
}

export interface Notice {
  code: string;
  message: string;
}

export interface ImportLimits {
  maxFileBytes: number;
  maxFileLabel: string;
  maxDataRows: number;
  maxUnfinished: number;
  formats: string[];
}

export interface ImportView {
  id: string;
  fileName: string;
  fileFormat: string;
  status: ImportStatus;
  rowCount: number;
  uploadedAt: string;
  committedAt: string | null;
  reversedAt: string | null;
  dateRange: { from: string; to: string } | null;
  headers: string[];
  notices: Notice[];
  detection: {
    roles: Partial<Record<'date' | 'description' | 'amount' | 'debit' | 'credit' | 'indicator' | 'reference', RoleGuess>>;
    amountMode: AmountMode;
    dateFormat: DateFormat | null;
    dateAmbiguous: boolean;
    dateOptions: { format: DateFormat; label: string; parsed: number }[];
    dateConfidence: Confidence | 'none';
    findings: { code: string; message: string }[];
    savedMapping: 'none' | 'applied' | 'stale';
    savedMappingNote: string | null;
  };
  suggestedMapping: ColumnMapping;
  mapping: ColumnMapping | null;
  sampleRows: string[][];
  /** Row counts by state, once the columns are confirmed. */
  counts: RowCounts | null;
  /** What the commit did, once the import has been added. */
  result: CommitResult | null;
}

export interface MappingPreview {
  problems: { field: string; message: string }[];
  canConfirm: boolean;
  totals: { rows: number; readable: number; dateProblems: number; amountProblems: number };
  samples: {
    cells: string[];
    date: string | null;
    amountMinor: number | null;
    direction: Direction | null;
    description: string | null;
    problems: string[];
  }[];
}

export function getImportLimits() {
  return apiFetch<ImportLimits>('/imports/limits');
}

export function listImports() {
  return apiFetch<{ items: ImportView[] }>('/imports');
}

export function getImport(id: string) {
  return apiFetch<ImportView>(`/imports/${encodeURIComponent(id)}`);
}

export function discardImport(id: string) {
  return apiFetch<{ discarded: true }>(`/imports/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export function previewMapping(id: string, mapping: ColumnMapping, signal?: AbortSignal) {
  return apiFetch<MappingPreview>(`/imports/${encodeURIComponent(id)}/mapping/preview`, {
    method: 'POST',
    body: JSON.stringify({ mapping }),
    signal,
  });
}

export function confirmMapping(id: string, mapping: ColumnMapping) {
  return apiFetch<ImportView>(`/imports/${encodeURIComponent(id)}/mapping`, {
    method: 'PUT',
    body: JSON.stringify({ mapping }),
  });
}

interface UploadOptions {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

/** Raised when the person cancels an upload in progress. */
export class UploadCancelled extends Error {}

function sendOnce(file: File, token: string | null, opts: UploadOptions) {
  return new Promise<{ status: number; body: unknown }>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/v1/imports');
    if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress?.(e.loaded / e.total);
    };
    xhr.onload = () => {
      let body: unknown = null;
      try {
        body = JSON.parse(xhr.responseText);
      } catch {
        body = null;
      }
      resolve({ status: xhr.status, body });
    };
    xhr.onerror = () => reject(new ApiError(0, 'The upload did not go through. Check your connection and try again.'));
    const abort = () => {
      xhr.abort();
      reject(new UploadCancelled());
    };
    if (opts.signal) {
      if (opts.signal.aborted) return abort();
      opts.signal.addEventListener('abort', abort, { once: true });
    }
    const form = new FormData();
    form.append('file', file);
    xhr.send(form);
  });
}

/**
 * Uploads with progress and cancel. fetch cannot report upload progress, so
 * this uses XMLHttpRequest, and renews an expired access token once.
 */
export async function uploadImport(file: File, opts: UploadOptions = {}): Promise<ImportView> {
  let res = await sendOnce(file, getSession().accessToken, opts);
  if (res.status === 401) {
    // A cheap authenticated call renews the access token when it has expired.
    await apiFetch('/auth/me');
    res = await sendOnce(file, getSession().accessToken, opts);
  }
  if (res.status >= 200 && res.status < 300) return res.body as ImportView;
  const body = res.body as { error?: { code?: string; message?: string; fields?: Record<string, string> } } | null;
  throw new ApiError(
    res.status,
    body?.error?.message ?? 'This file could not be uploaded. Try again.',
    body?.error?.code,
    body?.error?.fields,
  );
}

// ---- Review: rows, duplicates, groups (Stories 5.4 to 5.6) ----

export type RowStatus =
  | 'READY'
  | 'NEEDS_ATTENTION'
  | 'UNUSABLE'
  | 'EXCLUDED'
  | 'SUSPECTED_DUPLICATE'
  | 'CONFIRMED_NOT_DUPLICATE';

export type RowsView = 'all' | 'attention' | 'duplicates' | 'excluded' | 'ready' | 'import';

export interface RowCounts {
  total: number;
  ready: number;
  needsAttention: number;
  unusable: number;
  excluded: number;
  duplicates: number;
  notDuplicates: number;
}

export interface ImportRow {
  id: string;
  position: number;
  sourceRow: number;
  cells: string[];
  date: string | null;
  amountMinor: number | null;
  direction: Direction | null;
  description: string | null;
  status: RowStatus;
  problem: string | null;
  autoExcluded: boolean;
  categoryId: string | null;
  duplicate: {
    confidence: string | null;
    existing: {
      id: string;
      date: string;
      amountMinor: number;
      direction: Direction;
      description: string | null;
      categoryId: string | null;
    } | null;
    matchedRow: { id: string; position: number; description: string | null } | null;
  } | null;
}

export interface RowsPage {
  items: ImportRow[];
  page: number;
  pageSize: number;
  total: number;
  counts: RowCounts;
  pattern: { reason: string; count: number } | null;
}

export interface RowPatch {
  date?: string;
  /** Rupees as typed; the server reads it exactly. */
  amount?: string;
  direction?: Direction;
  description?: string;
  excluded?: boolean;
  notDuplicate?: boolean;
  categoryId?: string | null;
}

export interface ImportGroup {
  key: string;
  direction: Direction;
  label: string;
  rowCount: number;
  totalMinor: number;
  state: 'none' | 'assigned' | 'mixed';
  categoryId: string | null;
  /** source is present while merchant memory is on (Story 12.1). */
  suggestion: { categoryId: string; matches: number; source?: 'memory' | 'history' } | null;
}

export interface GroupsPage {
  items: ImportGroup[];
  page: number;
  pageSize: number;
  total: number;
  summary: {
    groups: number;
    rows: number;
    singleRowGroups: number;
    assignedRows: number;
    groupsWithSuggestion: number;
    hasHistory: boolean;
  };
}

const enc = encodeURIComponent;

export function listRows(id: string, view: RowsView, page: number, pageSize = 25) {
  return apiFetch<RowsPage>(`/imports/${enc(id)}/rows?view=${view}&page=${page}&pageSize=${pageSize}`);
}

export function patchRow(id: string, rowId: string, patch: RowPatch) {
  return apiFetch<{ row: ImportRow | null; counts: RowCounts }>(`/imports/${enc(id)}/rows/${enc(rowId)}`, {
    method: 'PATCH',
    body: JSON.stringify(patch),
  });
}

export function bulkDuplicates(id: string, action: 'skip_all' | 'add_all', range?: { from?: string; to?: string }) {
  return apiFetch<{ changed: number; counts: RowCounts }>(`/imports/${enc(id)}/duplicates/bulk`, {
    method: 'POST',
    body: JSON.stringify({ action, ...range }),
  });
}

export function listGroups(id: string, page: number, pageSize = 30) {
  return apiFetch<GroupsPage>(`/imports/${enc(id)}/groups?page=${page}&pageSize=${pageSize}`);
}

export function assignGroup(id: string, groupKey: string, direction: Direction, categoryId: string | null) {
  return apiFetch<{ updated: number }>(`/imports/${enc(id)}/groups/assign`, {
    method: 'POST',
    body: JSON.stringify({ groupKey, direction, categoryId }),
  });
}

export function acceptSuggestions(id: string) {
  return apiFetch<{ updated: number }>(`/imports/${enc(id)}/groups/accept-suggestions`, { method: 'POST' });
}

// ---- Preview, commit, history and reversal (Stories 5.7, 5.8) ----

/** The same terms before and after adding: what goes in, and what does not. */
export interface ImportSummary {
  total: number;
  toImport: number;
  skippedDuplicates: number;
  excluded: number;
  needsAttention: number;
  uncategorised: number;
  moneyInMinor: number;
  moneyOutMinor: number;
  dateFrom: string | null;
  dateTo: string | null;
}

export interface CommitResult extends ImportSummary {
  imported: number;
}

export function getPreview(id: string, page: number, pageSize = 25) {
  return apiFetch<{ status: ImportStatus; summary: ImportSummary; rows: RowsPage }>(
    `/imports/${enc(id)}/preview?view=import&page=${page}&pageSize=${pageSize}`,
  );
}

export function commitImport(id: string) {
  return apiFetch<CommitResult>(`/imports/${enc(id)}/commit`, { method: 'POST' });
}

export interface ReversalPreview {
  importId: string;
  status: ImportStatus;
  canReverse: boolean;
  alreadyReversed: boolean;
  willRemove: number;
  editedCount: number;
  edited: { id: string; date: string; amountMinor: number; description: string | null }[];
}

export function getReversal(id: string) {
  return apiFetch<ReversalPreview>(`/imports/${enc(id)}/reversal`);
}

export function reverseImport(id: string, acknowledgeEdited: boolean) {
  return apiFetch<{ alreadyReversed: boolean; removed: number; editedRemoved: number }>(
    `/imports/${enc(id)}/reverse`,
    { method: 'POST', body: JSON.stringify({ acknowledgeEdited }) },
  );
}
