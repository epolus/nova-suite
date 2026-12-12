/* SPDX-License-Identifier: AGPL-3.0-only */
import { inflateRawSync } from 'node:zlib';

type ZipEntry = { name: string; data: Buffer };

function readZip(buffer: Buffer): Map<string, Buffer> {
  const entries = new Map<string, Buffer>();
  let eocd = -1;
  for (let i = buffer.length - 22; i >= 0; i -= 1) {
    if (buffer.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('Invalid spreadsheet archive');
  const count = buffer.readUInt16LE(eocd + 10);
  let offset = buffer.readUInt32LE(eocd + 16);
  for (let i = 0; i < count; i += 1) {
    if (buffer.readUInt32LE(offset) !== 0x02014b50) throw new Error('Invalid spreadsheet directory');
    const method = buffer.readUInt16LE(offset + 10);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const nameLen = buffer.readUInt16LE(offset + 28);
    const extraLen = buffer.readUInt16LE(offset + 30);
    const commentLen = buffer.readUInt16LE(offset + 32);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const name = buffer.subarray(offset + 46, offset + 46 + nameLen).toString('utf8');
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    let data: Buffer;
    if (method === 0) data = Buffer.from(compressed);
    else if (method === 8) data = inflateRawSync(compressed);
    else throw new Error('Unsupported spreadsheet compression');
    entries.set(name, data);
    offset += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

function decodeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function sharedStrings(xml: string): string[] {
  const values: string[] = [];
  const items = xml.match(/<si[\s\S]*?<\/si>/g) ?? [];
  for (const item of items) {
    const texts = [...item.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((match) => decodeXml(match[1] ?? ''));
    values.push(texts.join(''));
  }
  return values;
}

function columnIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, '');
  let index = 0;
  for (const char of letters) index = index * 26 + (char.charCodeAt(0) - 64);
  return index - 1;
}

function firstSheetPath(files: Map<string, Buffer>): string {
  const workbook = files.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const sheet = workbook.match(/<sheet\b[^>]*r:id="([^"]+)"/);
  const relId = sheet?.[1];
  if (relId) {
    const target = rels.match(new RegExp(`Id="${relId}"[^>]*Target="([^"]+)"`))
      ?? rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${relId}"`));
    if (target?.[1]) {
      const path = target[1].replace(/^\//, '');
      return path.startsWith('xl/') ? path : `xl/${path}`;
    }
  }
  return [...files.keys()].find((name) => name.startsWith('xl/worksheets/sheet')) ?? 'xl/worksheets/sheet1.xml';
}

export function parseXlsxRows(buffer: Buffer): Record<string, string>[] {
  const files = readZip(buffer);
  const strings = sharedStrings(files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '');
  const sheet = files.get(firstSheetPath(files))?.toString('utf8');
  if (!sheet) return [];
  const rowsXml = sheet.match(/<row[\s\S]*?<\/row>/g) ?? [];
  const matrix: string[][] = [];
  for (const rowXml of rowsXml) {
    const cells: string[] = [];
    const cellMatches = rowXml.matchAll(/<c\b([^>]*)>([\s\S]*?)<\/c>|<c\b([^>]*)\/>/g);
    for (const cell of cellMatches) {
      const attrs = cell[1] ?? cell[3] ?? '';
      const body = cell[2] ?? '';
      const ref = attrs.match(/\br="([A-Z]+[0-9]+)"/)?.[1] ?? '';
      const type = attrs.match(/\bt="([^"]+)"/)?.[1] ?? '';
      const index = ref ? columnIndex(ref) : cells.length;
      let value: string;
      if (type === 's') {
        const raw = body.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? '';
        value = strings[Number(raw)] ?? '';
      } else if (type === 'inlineStr') {
        value = decodeXml(body.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? '');
      } else {
        value = decodeXml(body.match(/<v[^>]*>([\s\S]*?)<\/v>/)?.[1] ?? '');
      }
      cells[index] = value;
    }
    matrix.push(cells.map((cell) => cell ?? ''));
  }
  if (matrix.length === 0) return [];
  const headers = matrix[0] ?? [];
  return matrix.slice(1).map((row) => {
    const record: Record<string, string> = {};
    headers.forEach((header, index) => {
      if (!header) return;
      record[header] = row[index] ?? '';
    });
    return record;
  });
}

export type { ZipEntry };
