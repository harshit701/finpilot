import { inflateRawSync } from 'node:zlib';

/**
 * A deliberately small, read-only zip reader for the one thing the import
 * needs: pulling a handful of named parts out of an .xlsx file safely.
 *
 * The file is untrusted. Nothing is written to disk, names are only ever used
 * as lookup keys, and every part is inflated with a hard output ceiling, so a
 * compression bomb is stopped by the ceiling rather than by trusting the sizes
 * the archive claims for itself.
 */
export type ZipFailure = 'not_zip' | 'encrypted' | 'too_large' | 'corrupt';

export class ZipError extends Error {
  constructor(
    readonly failure: ZipFailure,
    message: string,
  ) {
    super(message);
  }
}

export interface ZipEntry {
  name: string;
  method: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
}

const EOCD_SIG = 0x06054b50;
const CENTRAL_SIG = 0x02014b50;
const LOCAL_SIG = 0x04034b50;
const MAX_ENTRIES = 2000;

export function readZipDirectory(buf: Buffer): Map<string, ZipEntry> {
  if (buf.length < 22) throw new ZipError('not_zip', 'Not a zip archive.');

  // The end-of-central-directory record sits at the end, before an optional
  // comment of at most 65535 bytes.
  let eocd = -1;
  const lowest = Math.max(0, buf.length - 22 - 65_535);
  for (let i = buf.length - 22; i >= lowest; i--) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      eocd = i;
      break;
    }
  }
  if (eocd === -1) throw new ZipError('not_zip', 'Not a zip archive.');

  const total = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  if (total === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ZipError('too_large', 'Zip64 archives are not supported.');
  }
  if (total > MAX_ENTRIES) {
    throw new ZipError('too_large', 'The archive has too many parts.');
  }
  if (cdOffset + cdSize > buf.length) {
    throw new ZipError('corrupt', 'The archive directory is damaged.');
  }

  const entries = new Map<string, ZipEntry>();
  let p = cdOffset;
  for (let i = 0; i < total; i++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CENTRAL_SIG) {
      throw new ZipError('corrupt', 'The archive directory is damaged.');
    }
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    const compressedSize = buf.readUInt32LE(p + 20);
    const uncompressedSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    if (p + 46 + nameLen > buf.length) {
      throw new ZipError('corrupt', 'The archive directory is damaged.');
    }
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    if (flags & 1) {
      throw new ZipError('encrypted', 'The archive is encrypted.');
    }
    entries.set(name, {
      name,
      method,
      compressedSize,
      uncompressedSize,
      localOffset,
    });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

/** Inflates one part, never producing more than `maxBytes`. */
export function readZipEntry(
  buf: Buffer,
  entry: ZipEntry,
  maxBytes: number,
): Buffer {
  if (entry.uncompressedSize > maxBytes) {
    throw new ZipError('too_large', 'A part of the file is too large.');
  }
  const o = entry.localOffset;
  if (o + 30 > buf.length || buf.readUInt32LE(o) !== LOCAL_SIG) {
    throw new ZipError('corrupt', 'The archive is damaged.');
  }
  const start = o + 30 + buf.readUInt16LE(o + 26) + buf.readUInt16LE(o + 28);
  const end = start + entry.compressedSize;
  if (end > buf.length) {
    throw new ZipError('corrupt', 'The archive is damaged.');
  }
  const data = buf.subarray(start, end);

  let out: Buffer;
  if (entry.method === 0) {
    out = data;
  } else if (entry.method === 8) {
    try {
      out = inflateRawSync(data, { maxOutputLength: maxBytes });
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'ERR_BUFFER_TOO_LARGE') {
        throw new ZipError('too_large', 'A part of the file is too large.');
      }
      throw new ZipError('corrupt', 'The archive is damaged.');
    }
  } else {
    throw new ZipError('corrupt', 'The archive uses an unsupported method.');
  }
  // What came out must match what the archive declared, or something is off.
  if (out.length !== entry.uncompressedSize) {
    throw new ZipError('corrupt', 'The archive is damaged.');
  }
  return out;
}
