/**
 * Reading spreadsheet rows without a library: CSV / TSV text (also what Excel or Google Sheets
 * put on the clipboard) and the first sheet of an .xlsx file.
 */

/** A cell: text, or a number when the file stored one (xlsx). */
export type Cell = string | number;

/** Splits CSV / TSV text into rows; the delimiter (comma, semicolon or tab) is guessed. */
export function parseDelimited(text: string): string[][] {
  const body = text.replace(/^﻿/, '');
  const delimiter = guessDelimiter(body);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (quoted) {
      if (ch === '"') {
        if (body[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && body[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

function guessDelimiter(text: string): string {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const outsideQuotes = firstLine.replace(/"[^"]*"/g, '');
  const counts = ['\t', ';', ','].map((d) => [d, outsideQuotes.split(d).length - 1] as const);
  const best = counts.reduce((a, b) => (b[1] > a[1] ? b : a));
  return best[1] > 0 ? best[0] : ',';
}

// ---------- .xlsx: a zip of XML files ----------

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The files of a zip archive (stored or deflated), by path. */
async function unzip(buffer: ArrayBuffer): Promise<Map<string, () => Promise<string>>> {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  // The central directory is found from its end record, at most 64 KiB + 22 bytes from the end.
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('Not a zip file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const files = new Map<string, () => Promise<string>>();
  const decoder = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('Broken zip directory');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const commentLength = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at += 46 + nameLength + extraLength + commentLength;
    const dataStart = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.subarray(dataStart, dataStart + size);
    files.set(name, async () => {
      if (method === 0) return decoder.decode(data);
      if (method === 8) return decoder.decode(await inflate(data));
      throw new Error('Unsupported zip compression');
    });
  }
  return files;
}

const xmlText = (el: Element | null | undefined) => el?.textContent ?? '';

/** Column letters of a cell reference: "C12" -> 2. */
function columnIndex(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? 'A';
  return [...letters].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
}

/** The rows of the first sheet of an .xlsx file; dates come as Excel day numbers. */
export async function readXlsx(buffer: ArrayBuffer): Promise<Cell[][]> {
  const files = await unzip(buffer);
  const read = async (path: string) => {
    const file = files.get(path);
    return file ? new DOMParser().parseFromString(await file(), 'application/xml') : null;
  };
  const workbook = await read('xl/workbook.xml');
  const rels = await read('xl/_rels/workbook.xml.rels');
  if (!workbook) throw new Error('Not an xlsx file');
  const firstSheet = workbook.getElementsByTagName('sheet')[0];
  const relId = firstSheet?.getAttribute('r:id') ?? firstSheet?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  const target = [...(rels?.getElementsByTagName('Relationship') ?? [])]
    .find((r) => r.getAttribute('Id') === relId)
    ?.getAttribute('Target');
  const sheetPath = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : 'xl/worksheets/sheet1.xml';
  const sheet = await read(sheetPath);
  if (!sheet) throw new Error('No sheet');
  const sharedDoc = await read('xl/sharedStrings.xml');
  const shared = [...(sharedDoc?.getElementsByTagName('si') ?? [])].map((si) =>
    [...si.getElementsByTagName('t')].map((t) => t.textContent ?? '').join(''),
  );

  const rows: Cell[][] = [];
  for (const rowEl of sheet.getElementsByTagName('row')) {
    const row: Cell[] = [];
    let next = 0;
    for (const c of rowEl.getElementsByTagName('c')) {
      const ref = c.getAttribute('r');
      const col = ref ? columnIndex(ref) : next;
      next = col + 1;
      const type = c.getAttribute('t');
      const v = xmlText(c.getElementsByTagName('v')[0]);
      let value: Cell;
      if (type === 's') value = shared[Number(v)] ?? '';
      else if (type === 'inlineStr') value = [...c.getElementsByTagName('t')].map((t) => t.textContent ?? '').join('');
      else if (type === 'str' || type === 'e') value = v;
      else if (type === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
      else value = v === '' ? '' : Number(v);
      while (row.length < col) row.push('');
      row[col] = value;
    }
    if (row.some((cell) => String(cell).trim() !== '')) rows.push(row);
  }
  return rows;
}
