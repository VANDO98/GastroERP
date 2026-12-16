/**
 * Motor OOXML nativo (.xlsx) sin dependencias externas:
 * - Generación de plantillas estilizadas multi-hoja (leyenda, encabezados obligatorios en rojo con *, filas ejemplo)
 * - Lectura universal de archivos .xlsx generados por Excel / LibreOffice / Google Sheets (ZIP STORE + DEFLATE + sharedStrings)
 */

export type TemplateCellFormat = 'text' | 'number' | 'currency';

export interface StyledTemplateColumn {
  key: string;
  header: string;
  required?: boolean;
  width?: number;
  format?: TemplateCellFormat;
  aliases?: string[];
}

export interface StyledTemplateRow {
  values: Array<string | number | boolean | null | undefined>;
  isSample?: boolean;
}

export interface StyledTemplateSheet {
  name: string;
  legendText?: string;
  columns: StyledTemplateColumn[];
  rows: StyledTemplateRow[];
}

export interface ParsedWorkbookSheet {
  name: string;
  rows: Array<{ rowNumber: number; cells: string[] }>;
}

export interface ParsedWorkbook {
  sheets: ParsedWorkbookSheet[];
}

export interface ExtractedSheetRecord {
  rowNumber: number;
  values: Record<string, string>;
}

export interface ExtractSheetResult {
  foundSheet: boolean;
  headerRowNumber: number | null;
  missingRequiredHeaders: string[];
  records: ExtractedSheetRecord[];
}

// ============================================================================
// UTILIDADES BINARIAS ZIP (CRC32 + STORE WRITER + CENTRAL DIRECTORY READER)
// ============================================================================

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipStoreArchive(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const entries: Array<{
    nameBytes: Uint8Array;
    dataBytes: Uint8Array;
    crc: number;
    offset: number;
  }> = [];
  let totalLocalSize = 0;

  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const dataBytes = encoder.encode(f.content);
    const entry = {
      nameBytes,
      dataBytes,
      crc: crc32(dataBytes),
      offset: totalLocalSize
    };
    totalLocalSize += 30 + nameBytes.length + dataBytes.length;
    entries.push(entry);
  }

  let centralDirSize = 0;
  for (const e of entries) {
    centralDirSize += 46 + e.nameBytes.length;
  }

  const out = new Uint8Array(totalLocalSize + centralDirSize + 22);
  const view = new DataView(out.buffer);
  let pos = 0;

  for (const e of entries) {
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 0x0800, true);
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, 0x5421, true);
    view.setUint32(pos + 14, e.crc, true);
    view.setUint32(pos + 18, e.dataBytes.length, true);
    view.setUint32(pos + 22, e.dataBytes.length, true);
    view.setUint16(pos + 26, e.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true);
    pos += 30;
    out.set(e.nameBytes, pos);
    pos += e.nameBytes.length;
    out.set(e.dataBytes, pos);
    pos += e.dataBytes.length;
  }

  const centralStart = pos;
  for (const e of entries) {
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0x0800, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, 0, true);
    view.setUint16(pos + 14, 0x5421, true);
    view.setUint32(pos + 16, e.crc, true);
    view.setUint32(pos + 20, e.dataBytes.length, true);
    view.setUint32(pos + 24, e.dataBytes.length, true);
    view.setUint16(pos + 28, e.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true);
    view.setUint16(pos + 32, 0, true);
    view.setUint16(pos + 34, 0, true);
    view.setUint16(pos + 36, 0, true);
    view.setUint32(pos + 38, 0, true);
    view.setUint32(pos + 42, e.offset, true);
    pos += 46;
    out.set(e.nameBytes, pos);
    pos += e.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, entries.length, true);
  view.setUint16(pos + 10, entries.length, true);
  view.setUint32(pos + 12, centralDirSize, true);
  view.setUint32(pos + 16, centralStart, true);
  view.setUint16(pos + 20, 0, true);

  return out;
}

async function inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('Este entorno no soporta DecompressionStream para archivos .xlsx comprimidos.');
  }
  const copy = new Uint8Array(compressed.byteLength);
  copy.set(compressed);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(
    new DecompressionStream('deflate-raw') as unknown as ReadableWritablePair<Uint8Array, Uint8Array>
  );
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

async function readZipEntries(bytes: Uint8Array): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const minOffset = Math.max(0, bytes.length - 65557);
  let eocdOffset = -1;
  for (let i = bytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('El archivo no es un Excel (.xlsx / ZIP) válido.');
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralOffset = view.getUint32(eocdOffset + 16, true);
  const decoder = new TextDecoder('utf-8');
  const result = new Map<string, string>();

  let pos = centralOffset;
  for (let idx = 0; idx < totalEntries && pos + 46 <= bytes.length; idx++) {
    if (view.getUint32(pos, true) !== 0x02014b50) {
      break;
    }
    const method = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);
    const entryName = decoder.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (entryName.endsWith('/')) continue;
    if (localHeaderOffset + 30 > bytes.length || view.getUint32(localHeaderOffset, true) !== 0x04034b50) {
      continue;
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > bytes.length) continue;

    const payload = bytes.subarray(dataStart, dataEnd);
    let plainBytes: Uint8Array;
    if (method === 0) {
      plainBytes = payload;
    } else if (method === 8) {
      plainBytes = await inflateDeflateRaw(payload);
    } else {
      throw new Error(`Método de compresión ZIP no soportado (${method}) en ${entryName}.`);
    }

    const normalizedName = entryName.replace(/\\/g, '/').replace(/^\/+/, '');
    result.set(normalizedName, decoder.decode(plainBytes));
  }

  return result;
}

// ============================================================================
// UTILIDADES XML Y FORMATOS DE CELDA OOXML
// ============================================================================

function escapeXml(raw: string): string {
  const sanitized = Array.from(raw)
    .filter(ch => {
      const code = ch.charCodeAt(0);
      return code === 9 || code === 10 || code === 13 || code >= 32;
    })
    .join('');
  return sanitized
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(raw: string): string {
  return raw
    .replace(/_x([0-9A-Fa-f]{4})_/g, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9A-Fa-f]+);/g, (_m, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

function columnIndexToName(index: number): string {
  let col = index + 1;
  let name = '';
  while (col > 0) {
    const rem = (col - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    col = Math.floor((col - 1) / 26);
  }
  return name;
}

function columnRefToIndex(ref: string): number {
  const lettersMatch = ref.match(/^[A-Za-z]+/);
  if (!lettersMatch) return -1;
  const letters = lettersMatch[0].toUpperCase();
  let index = 0;
  for (let i = 0; i < letters.length; i++) {
    index = index * 26 + (letters.charCodeAt(i) - 64);
  }
  return index - 1;
}

function sanitizeSheetName(raw: string, usedNames: Set<string>): string {
  let base = raw.replace(/[\\/*?:[\]]/g, ' ').trim() || 'Hoja';
  if (base.length > 31) base = base.slice(0, 31).trim();
  let candidate = base;
  let counter = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const suffix = ` (${counter})`;
    candidate = base.slice(0, Math.max(1, 31 - suffix.length)) + suffix;
    counter++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function formatHeaderText(col: StyledTemplateColumn): string {
  const clean = col.header.trim();
  if (!col.required) return clean;
  return clean.endsWith('*') ? clean : `${clean} *`;
}

// ============================================================================
// GENERADOR DE PLANTILLAS .XLSX ESTILIZADAS
// ============================================================================

function buildStyledWorksheetXml(sheet: StyledTemplateSheet): string {
  const columns = sheet.columns;
  const headerTexts = columns.map(formatHeaderText);
  const colWidths = columns.map((col, idx) => {
    const base = col.width || Math.max(15, headerTexts[idx].length + 4);
    return base;
  });

  sheet.rows.forEach(row => {
    row.values.forEach((val, cIdx) => {
      if (val === null || val === undefined) return;
      const len = String(val).length + 4;
      if (cIdx < colWidths.length && len > colWidths[cIdx]) {
        colWidths[cIdx] = Math.min(52, len);
      }
    });
  });

  const colsXml = colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w.toFixed(1)}" customWidth="1"/>`)
    .join('');

  const hasLegend = Boolean(sheet.legendText && sheet.legendText.trim());
  const headerRowNum = hasLegend ? 2 : 1;
  const rowsXml: string[] = [];

  if (hasLegend && sheet.legendText) {
    const legendCells = columns
      .map((_, cIdx) => {
        const ref = `${columnIndexToName(cIdx)}1`;
        const text = cIdx === 0 ? sheet.legendText!.trim() : '';
        return `<c r="${ref}" t="inlineStr" s="6"><is><t xml:space="preserve">${escapeXml(text)}</t></is></c>`;
      })
      .join('');
    rowsXml.push(`<row r="1" ht="28" customHeight="1">${legendCells}</row>`);
  }

  const headerCells = columns
    .map((col, cIdx) => {
      const ref = `${columnIndexToName(cIdx)}${headerRowNum}`;
      const styleId = col.required ? 2 : 1;
      return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${escapeXml(headerTexts[cIdx])}</t></is></c>`;
    })
    .join('');
  rowsXml.push(`<row r="${headerRowNum}" ht="26" customHeight="1">${headerCells}</row>`);

  sheet.rows.forEach((row, rIdx) => {
    const rowNum = headerRowNum + 1 + rIdx;
    const cellsXml = columns
      .map((col, cIdx) => {
        const val = row.values[cIdx];
        const ref = `${columnIndexToName(cIdx)}${rowNum}`;
        if (val === null || val === undefined || val === '') {
          const emptyStyle = row.isSample ? 5 : 0;
          return `<c r="${ref}" s="${emptyStyle}"/>`;
        }
        if (typeof val === 'boolean') {
          const textVal = val ? 'SI' : 'NO';
          const styleId = row.isSample ? 5 : 0;
          return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${textVal}</t></is></c>`;
        }
        const fmt = col.format || (typeof val === 'number' ? 'number' : 'text');
        if (typeof val === 'number' && Number.isFinite(val) && fmt !== 'text') {
          const styleId = row.isSample ? 5 : fmt === 'currency' ? 3 : 4;
          return `<c r="${ref}" s="${styleId}"><v>${val}</v></c>`;
        }
        const styleId = row.isSample ? 5 : 0;
        return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t xml:space="preserve">${escapeXml(String(val))}</t></is></c>`;
      })
      .join('');
    rowsXml.push(`<row r="${rowNum}">${cellsXml}</row>`);
  });

  const mergeXml =
    hasLegend && columns.length > 1
      ? `<mergeCells count="1"><mergeCell ref="A1:${columnIndexToName(columns.length - 1)}1"/></mergeCells>`
      : '';

  // Orden estricto ECMA-376: cols -> sheetData -> mergeCells
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<cols>${colsXml}</cols>` +
    `<sheetData>${rowsXml.join('')}</sheetData>` +
    mergeXml +
    '</worksheet>'
  );
}

export function buildStyledTemplateXlsx(sheets: StyledTemplateSheet[]): Uint8Array {
  const usedNames = new Set<string>();
  const normalizedSheets = (
    sheets.length > 0
      ? sheets
      : [{ name: 'Plantilla', columns: [{ key: 'col1', header: 'Dato' }], rows: [] }]
  ).map(s => ({
    ...s,
    safeName: sanitizeSheetName(s.name, usedNames)
  }));

  const contentTypesOverrides = normalizedSheets
    .map(
      (_, idx) =>
        `<Override PartName="/xl/worksheets/sheet${idx + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    )
    .join('');

  const contentTypesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    contentTypesOverrides +
    '</Types>';

  const rootRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const sheetsXml = normalizedSheets
    .map((s, idx) => `<sheet name="${escapeXml(s.safeName)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`)
    .join('');

  const workbookXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<sheets>${sheetsXml}</sheets>` +
    '</workbook>';

  const workbookRelsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    normalizedSheets
      .map(
        (_, idx) =>
          `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
      )
      .join('') +
    `<Relationship Id="rId${normalizedSheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';

  // Estilos:
  // s=0: Texto normal
  // s=1: Encabezado opcional (negrita #1E293B sobre #E2E8F0)
  // s=2: Encabezado OBLIGATORIO (negrita ROJA #B91C1C sobre #FEE2E2, borde #FCA5A5)
  // s=3: Moneda PEN ("S/ "#,##0.00)
  // s=4: Número general
  // s=5: Fila EJEMPLO (cursiva #64748B sobre #F8FAFC)
  // s=6: Leyenda superior (negrita #92400E sobre #FEF3C7)
  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="1">' +
    '<numFmt numFmtId="164" formatCode="&quot;S/ &quot;#,##0.00"/>' +
    '</numFmts>' +
    '<fonts count="5">' +
    '<font><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FFB91C1C"/><name val="Calibri"/></font>' +
    '<font><i/><sz val="10"/><color rgb="FF64748B"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FF92400E"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="6">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEE2E2"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FFFEF3C7"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="3">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border>' +
    '<border><left style="thin"><color rgb="FFFCA5A5"/></left><right style="thin"><color rgb="FFFCA5A5"/></right><top style="thin"><color rgb="FFFCA5A5"/></top><bottom style="medium"><color rgb="FFB91C1C"/></bottom></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="7">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="0" fontId="2" fillId="3" borderId="2" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
    '<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>' +
    '<xf numFmtId="0" fontId="4" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center" wrapText="1"/></xf>' +
    '</cellXfs>' +
    '</styleSheet>';

  const zipFiles: Array<{ name: string; content: string }> = [
    { name: '[Content_Types].xml', content: contentTypesXml },
    { name: '_rels/.rels', content: rootRelsXml },
    { name: 'xl/workbook.xml', content: workbookXml },
    { name: 'xl/_rels/workbook.xml.rels', content: workbookRelsXml },
    { name: 'xl/styles.xml', content: stylesXml },
    ...normalizedSheets.map((s, idx) => ({
      name: `xl/worksheets/sheet${idx + 1}.xml`,
      content: buildStyledWorksheetXml(s)
    }))
  ];

  return buildZipStoreArchive(zipFiles);
}

export function downloadStyledTemplateXlsx(fileName: string, sheets: StyledTemplateSheet[]): void {
  const bytes = buildStyledTemplateXlsx(sheets);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// LECTOR UNIVERSAL .XLSX (COMPATIBLE EXCEL / LIBREOFFICE / GOOGLE SHEETS)
// ============================================================================

function extractAttr(attrs: string, name: string): string {
  const re = new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${name}\\s*=\\s*"([^"]*)"`, 'i');
  const match = attrs.match(re);
  if (match) return unescapeXml(match[1]);
  const reSingle = new RegExp(`(?:^|\\s)(?:[\\w-]+:)?${name}\\s*=\\s*'([^']*)'`, 'i');
  const matchSingle = attrs.match(reSingle);
  return matchSingle ? unescapeXml(matchSingle[1]) : '';
}

function extractTextNodes(fragment: string): string {
  let out = '';
  const tRegex = /<(?:[\w-]+:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?t>/gi;
  let match: RegExpExecArray | null;
  while ((match = tRegex.exec(fragment)) !== null) {
    out += unescapeXml(match[1]);
  }
  return out;
}

function parseSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const items: string[] = [];
  const siRegex = /<(?:[\w-]+:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?si>/gi;
  let match: RegExpExecArray | null;
  while ((match = siRegex.exec(xml)) !== null) {
    items.push(extractTextNodes(match[1]));
  }
  return items;
}

function parseWorkbookRelationships(relsXml: string | undefined): Map<string, string> {
  const map = new Map<string, string>();
  if (!relsXml) return map;
  const relRegex = /<Relationship\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  while ((match = relRegex.exec(relsXml)) !== null) {
    const attrs = match[1];
    const id = extractAttr(attrs, 'Id');
    const target = extractAttr(attrs, 'Target').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!id || !target) continue;
    const normalizedPath = target.startsWith('xl/') ? target : `xl/${target}`;
    map.set(id, normalizedPath);
  }
  return map;
}

function parseWorksheetRows(xml: string, sharedStrings: string[]): Array<{ rowNumber: number; cells: string[] }> {
  const rows: Array<{ rowNumber: number; cells: string[] }> = [];
  const rowRegex = /<(?:[\w-]+:)?row\b([^>]*)>([\s\S]*?)<\/(?:[\w-]+:)?row>/gi;
  let rowMatch: RegExpExecArray | null;

  while ((rowMatch = rowRegex.exec(xml)) !== null) {
    const rowAttrs = rowMatch[1];
    const rowBody = rowMatch[2];
    const explicitRowNum = parseInt(extractAttr(rowAttrs, 'r'), 10);
    const rowNumber = Number.isFinite(explicitRowNum) && explicitRowNum > 0 ? explicitRowNum : rows.length + 1;

    const cells: string[] = [];
    const cellRegex = /<(?:[\w-]+:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[\w-]+:)?c>)/gi;
    let cellMatch: RegExpExecArray | null;
    let sequentialCol = 0;

    while ((cellMatch = cellRegex.exec(rowBody)) !== null) {
      const attrs = cellMatch[1];
      const body = cellMatch[2] || '';
      const ref = extractAttr(attrs, 'r');
      const colIdx = ref ? columnRefToIndex(ref) : sequentialCol;
      const targetCol = colIdx >= 0 ? colIdx : sequentialCol;
      sequentialCol = targetCol + 1;

      const cellType = extractAttr(attrs, 't');
      let cellValue = '';

      if (cellType === 'inlineStr') {
        cellValue = extractTextNodes(body);
      } else {
        const vMatch = body.match(/<(?:[\w-]+:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:[\w-]+:)?v>/i);
        const rawV = vMatch ? unescapeXml(vMatch[1]) : '';
        if (cellType === 's') {
          const idx = parseInt(rawV, 10);
          cellValue = Number.isFinite(idx) && idx >= 0 && idx < sharedStrings.length ? sharedStrings[idx] : '';
        } else if (cellType === 'b') {
          cellValue = rawV === '1' || rawV.toLowerCase() === 'true' ? 'SI' : 'NO';
        } else if (cellType === 'str' || cellType === 'e') {
          cellValue = rawV;
        } else {
          cellValue = rawV;
        }
      }

      while (cells.length <= targetCol) cells.push('');
      cells[targetCol] = cellValue.trim();
    }

    if (cells.some(c => c !== '')) {
      rows.push({ rowNumber, cells });
    }
  }

  return rows;
}

export async function parseXlsxWorkbook(input: ArrayBuffer | Uint8Array): Promise<ParsedWorkbook> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const files = await readZipEntries(bytes);

  const workbookXml = files.get('xl/workbook.xml');
  if (!workbookXml) {
    throw new Error('El archivo .xlsx no contiene xl/workbook.xml válido.');
  }

  const sharedStrings = parseSharedStrings(files.get('xl/sharedStrings.xml'));
  const relsMap = parseWorkbookRelationships(files.get('xl/_rels/workbook.xml.rels'));

  const sheets: ParsedWorkbookSheet[] = [];
  const sheetTagRegex = /<(?:[\w-]+:)?sheet\b([^>]*?)\/?>/gi;
  let match: RegExpExecArray | null;
  let fallbackIndex = 1;

  while ((match = sheetTagRegex.exec(workbookXml)) !== null) {
    const attrs = match[1];
    const name = extractAttr(attrs, 'name') || `Hoja${fallbackIndex}`;
    const rId = extractAttr(attrs, 'r:id') || extractAttr(attrs, 'id');
    const targetPath = (rId && relsMap.get(rId)) || `xl/worksheets/sheet${fallbackIndex}.xml`;
    fallbackIndex++;

    const sheetXml = files.get(targetPath);
    if (!sheetXml) continue;

    sheets.push({
      name,
      rows: parseWorksheetRows(sheetXml, sharedStrings)
    });
  }

  if (sheets.length === 0) {
    throw new Error('No se encontraron hojas legibles dentro del archivo Excel.');
  }

  return { sheets };
}

// ============================================================================
// EXTRACTOR TOLERANTE DE REGISTROS POR ENCABEZADOS
// ============================================================================

export function normalizeHeaderToken(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\*/g, ' ')
    .replace(/\(.*?\)/g, ' ')
    .replace(/[^a-z0-9%]+/g, ' ')
    .trim();
}

export function findWorkbookSheet(
  workbook: ParsedWorkbook,
  candidateNames: string[]
): ParsedWorkbookSheet | undefined {
  const normalizedCandidates = candidateNames.map(normalizeHeaderToken);
  for (const cand of normalizedCandidates) {
    const exact = workbook.sheets.find(s => normalizeHeaderToken(s.name) === cand);
    if (exact) return exact;
  }
  for (const cand of normalizedCandidates) {
    const partial = workbook.sheets.find(s => normalizeHeaderToken(s.name).includes(cand));
    if (partial) return partial;
  }
  return undefined;
}

export function extractSheetRecords(
  sheet: ParsedWorkbookSheet | undefined,
  columns: StyledTemplateColumn[]
): ExtractSheetResult {
  if (!sheet) {
    return {
      foundSheet: false,
      headerRowNumber: null,
      missingRequiredHeaders: [],
      records: []
    };
  }

  const colMatchers = columns.map(col => {
    const tokens = new Set<string>([
      normalizeHeaderToken(col.header),
      normalizeHeaderToken(col.key),
      ...(col.aliases || []).map(normalizeHeaderToken)
    ]);
    tokens.delete('');
    return { col, tokens };
  });

  // Buscar fila de encabezados dentro de las primeras 6 filas no vacías
  let bestRowIdx = -1;
  let bestScore = 0;
  let bestColMap = new Map<number, string>();

  const maxScan = Math.min(6, sheet.rows.length);
  for (let rIdx = 0; rIdx < maxScan; rIdx++) {
    const row = sheet.rows[rIdx];
    const colMap = new Map<number, string>();
    const assignedKeys = new Set<string>();
    let score = 0;

    row.cells.forEach((cellVal, cIdx) => {
      const token = normalizeHeaderToken(cellVal);
      if (!token) return;
      const found = colMatchers.find(m => !assignedKeys.has(m.col.key) && m.tokens.has(token));
      if (found) {
        colMap.set(cIdx, found.col.key);
        assignedKeys.add(found.col.key);
        score++;
      }
    });

    if (score > bestScore) {
      bestScore = score;
      bestRowIdx = rIdx;
      bestColMap = colMap;
    }
  }

  if (bestRowIdx < 0 || bestScore < Math.min(2, columns.length)) {
    return {
      foundSheet: true,
      headerRowNumber: null,
      missingRequiredHeaders: columns.filter(c => c.required).map(c => formatHeaderText(c)),
      records: []
    };
  }

  const presentKeys = new Set(bestColMap.values());
  const missingRequiredHeaders = columns
    .filter(c => c.required && !presentKeys.has(c.key))
    .map(c => formatHeaderText(c));

  const records: ExtractedSheetRecord[] = [];
  for (let rIdx = bestRowIdx + 1; rIdx < sheet.rows.length; rIdx++) {
    const row = sheet.rows[rIdx];
    const values: Record<string, string> = {};
    columns.forEach(c => {
      values[c.key] = '';
    });

    let hasAny = false;
    bestColMap.forEach((key, cIdx) => {
      const val = (row.cells[cIdx] || '').trim();
      values[key] = val;
      if (val !== '') hasAny = true;
    });

    if (hasAny) {
      records.push({ rowNumber: row.rowNumber, values });
    }
  }

  return {
    foundSheet: true,
    headerRowNumber: sheet.rows[bestRowIdx].rowNumber,
    missingRequiredHeaders,
    records
  };
}
