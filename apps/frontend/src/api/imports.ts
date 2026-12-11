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
  const body = res.body as { message?: string | string[] } | null;
  const message = Array.isArray(body?.message) ? body.message.join(', ') : body?.message;
  throw new ApiError(res.status, message ?? 'This file could not be uploaded. Try again.');
}
