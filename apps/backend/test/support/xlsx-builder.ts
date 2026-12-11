import { crc32, deflateRawSync } from 'node:zlib';

/**
 * Builds small .xlsx files for tests without any spreadsheet library, so the
 * reader is tested against files whose every byte the test controls.
 */
export type Cell =
  | string
  | number
  | null
  | { date: number } // spreadsheet serial rendered with a date format
  | { text: string; asNumberText?: boolean }
  | { formula: string; cached: string | number };

export interface SheetSpec {
  name: string;
  rows: Cell[][];
  merges?: string[];
  hidden?: boolean;
}

interface Part {
  name: string;
  data: Buffer;
  /** Override the sizes written to the directory, to craft hostile files. */
  declaredUncompressed?: number;
}

const colLetter = (i: number) => {
  let n = i + 1;
  let s = '';
  while (n > 0) {
    const r = (n - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
};

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function sheetXml(spec: SheetSpec): string {
  const rows = spec.rows
    .map((cells, r) => {
      const cs = cells
        .map((cell, c) => {
          if (cell === null) return '';
          const ref = `${colLetter(c)}${r + 1}`;
          if (typeof cell === 'number')
            return `<c r="${ref}"><v>${cell}</v></c>`;
          if (typeof cell === 'string') {
            return `<c r="${ref}" t="inlineStr"><is><t>${esc(cell)}</t></is></c>`;
          }
          if ('date' in cell)
            return `<c r="${ref}" s="1"><v>${cell.date}</v></c>`;
          if ('formula' in cell) {
            return typeof cell.cached === 'number'
              ? `<c r="${ref}"><f>${esc(cell.formula)}</f><v>${cell.cached}</v></c>`
              : `<c r="${ref}" t="str"><f>${esc(cell.formula)}</f><v>${esc(cell.cached)}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr"><is><t>${esc(cell.text)}</t></is></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cs}</row>`;
    })
    .join('');
  const merges = spec.merges?.length
    ? `<mergeCells count="${spec.merges.length}">${spec.merges
        .map((m) => `<mergeCell ref="${m}"/>`)
        .join('')}</mergeCells>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${merges}</worksheet>`;
}

function zip(parts: Part[]): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const p of parts) {
    const name = Buffer.from(p.name);
    const comp = deflateRawSync(p.data);
    const crc = crc32(p.data);
    const usize = p.declaredUncompressed ?? p.data.length;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comp.length, 18);
    local.writeUInt32LE(usize, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, comp);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comp.length, 20);
    central.writeUInt32LE(usize, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += 30 + name.length + comp.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(parts.length, 8);
  eocd.writeUInt16LE(parts.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

export function buildXlsx(sheets: SheetSpec[], extra: Part[] = []): Buffer {
  const parts: Part[] = [
    {
      name: '[Content_Types].xml',
      data: Buffer.from(
        '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>',
      ),
    },
    {
      name: 'xl/workbook.xml',
      data: Buffer.from(
        `<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${sheets
          .map(
            (s, i) =>
              `<sheet name="${esc(s.name)}" sheetId="${i + 1}"${s.hidden ? ' state="hidden"' : ''} r:id="rId${i + 1}"/>`,
          )
          .join('')}</sheets></workbook>`,
      ),
    },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: Buffer.from(
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
          .map(
            (_s, i) =>
              `<Relationship Id="rId${i + 1}" Type="worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
          )
          .join('')}</Relationships>`,
      ),
    },
    {
      // Style 0 is General; style 1 is the built-in date format 14.
      name: 'xl/styles.xml',
      data: Buffer.from(
        '<?xml version="1.0"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>',
      ),
    },
    ...sheets.map((s, i) => ({
      name: `xl/worksheets/sheet${i + 1}.xml`,
      data: Buffer.from(sheetXml(s)),
    })),
    ...extra,
  ];
  return zip(parts);
}

/** A zip whose sheet inflates far beyond its size, optionally lying about it. */
export function buildZipBomb(inflatedBytes: number, lie: boolean): Buffer {
  const head = Buffer.from(
    '<?xml version="1.0"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>',
  );
  const data = Buffer.concat([head, Buffer.alloc(inflatedBytes, 0x20)]);
  return buildXlsx(
    [{ name: 'S', rows: [['a']] }],
    [
      {
        name: 'xl/worksheets/sheet1.xml',
        data,
        declaredUncompressed: lie ? 100 : data.length,
      },
    ],
  );
}

/** Bytes that start like an OLE container, as a password-protected XLSX does. */
export function oleContainer(): Buffer {
  const b = Buffer.alloc(2048);
  Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]).copy(b, 0);
  return b;
}
