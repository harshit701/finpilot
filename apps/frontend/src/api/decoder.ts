import { apiFetch } from './client';

export interface DecodedCode {
  code: string;
  contentKey: string;
  version: number;
  title: string;
  paragraphs: string[];
}

/** Story 12.3: what the codes on one of the person's own entries mean. */
export function decodeEntry(id: string) {
  return apiFetch<{ items: DecodedCode[]; unknownCodes: string[] }>(`/decoder/entries/${encodeURIComponent(id)}`);
}
