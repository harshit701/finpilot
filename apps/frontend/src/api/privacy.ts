import { apiDownload, apiFetch } from './client';

export interface ConsentStatus {
  current: { version: string; title: string; paragraphs: string[]; acceptLabel: string };
  accepted: { version: string; acceptedAt: string } | null;
  needsConsent: boolean;
}

export const getConsent = () => apiFetch<ConsentStatus>('/users/me/consent');

export const acceptConsent = (version: string) =>
  apiFetch<ConsentStatus>('/users/me/consent', { method: 'POST', body: JSON.stringify({ version }) });

export const deleteAccount = (confirmation: string) =>
  apiFetch<{ deleted: true }>('/users/me', { method: 'DELETE', body: JSON.stringify({ confirmation }) });

/** Fetches the export with the session attached, then hands the file to the browser. */
export async function downloadExport(format: 'json' | 'csv') {
  const { blob, filename } = await apiDownload(`/users/me/export?format=${format}`);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
