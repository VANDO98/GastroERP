import type { CompanyConfig } from '../types';

export type CellFormat = 'text' | 'number' | 'currency' | 'percent';

export interface ExportSheet {
  name: string;
  headers: string[];
  formats?: CellFormat[];
  rows: Array<Array<string | number | null | undefined>>;
}

export interface PrintableSection {
  title: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export interface PrintablePdfDoc {
  title: string;
  subtitle: string;
  periodLabel: string;
  companyConfig: CompanyConfig;
  kpis: Array<{ label: string; value: string; note?: string }>;
  sections: PrintableSection[];
}

// ----------------- CSV PLANO (UTF-8 con BOM, RFC 4180) -----------------

export function escapeCsvField(val: string | number | null | undefined): string {
  if (val === null || val === undefined) return '';
  const str = String(val);
  if (/[",\r\n;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildCsvContent(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): string {
  const lines = [
    headers.map(escapeCsvField).join(','),
    ...rows.map(row => row.map(escapeCsvField).join(','))
  ];
  return '\uFEFF' + lines.join('\r\n');
}

export function exportToCsv(
  fileName: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): void {
  const content = buildCsvContent(headers, rows);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  triggerBlobDownload(blob, fileName.endsWith('.csv') ? fileName : `${fileName}.csv`);
}

// ----------------- EXCEL NATIVO MULTI-HOJA (.xlsx OOXML) -----------------

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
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

function escapeXml(raw: string): string {
  // Eliminar caracteres de control XML inválidos sin regex de control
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

function buildWorksheetXml(sheet: ExportSheet): string {
  const formats = sheet.formats || [];
  const colWidths = sheet.headers.map(h => Math.max(12, String(h).length + 4));

  sheet.rows.forEach(row => {
    row.forEach((cell, cIdx) => {
      if (cell === null || cell === undefined) return;
      const len = String(cell).length + 3;
      if (cIdx < colWidths.length && len > colWidths[cIdx]) {
        colWidths[cIdx] = Math.min(48, len);
      }
    });
  });

  const colsXml = colWidths
    .map((w, idx) => `<col min="${idx + 1}" max="${idx + 1}" width="${w.toFixed(1)}" customWidth="1"/>`)
    .join('');

  const headerCells = sheet.headers
    .map((h, cIdx) => {
      const ref = `${columnIndexToName(cIdx)}1`;
      return `<c r="${ref}" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(String(h))}</t></is></c>`;
    })
    .join('');

  const dataRowsXml = sheet.rows
    .map((row, rIdx) => {
      const rowNum = rIdx + 2;
      const cellsXml = sheet.headers
        .map((_, cIdx) => {
          const val = row[cIdx];
          const ref = `${columnIndexToName(cIdx)}${rowNum}`;
          if (val === null || val === undefined || val === '') {
            return `<c r="${ref}" s="0"/>`;
          }
          const fmt = formats[cIdx] || (typeof val === 'number' ? 'number' : 'text');
          if (typeof val === 'number' && Number.isFinite(val) && fmt !== 'text') {
            const styleId = fmt === 'currency' ? 2 : fmt === 'percent' ? 3 : 4;
            const numericVal = fmt === 'percent' ? val / 100 : val;
            return `<c r="${ref}" s="${styleId}"><v>${numericVal}</v></c>`;
          }
          return `<c r="${ref}" t="inlineStr" s="0"><is><t xml:space="preserve">${escapeXml(String(val))}</t></is></c>`;
        })
        .join('');
      return `<row r="${rowNum}">${cellsXml}</row>`;
    })
    .join('');

  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    `<cols>${colsXml}</cols>` +
    `<sheetData><row r="1" ht="22" customHeight="1">${headerCells}</row>${dataRowsXml}</sheetData>` +
    '</worksheet>'
  );
}

interface ZipEntry {
  nameBytes: Uint8Array;
  dataBytes: Uint8Array;
  crc: number;
  offset: number;
}

function buildZipStoreArchive(files: Array<{ name: string; content: string }>): Uint8Array {
  const encoder = new TextEncoder();
  const entries: ZipEntry[] = [];
  let totalLocalSize = 0;

  for (const f of files) {
    const nameBytes = encoder.encode(f.name);
    const dataBytes = encoder.encode(f.content);
    const entry: ZipEntry = {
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

  // Local file headers + file data
  for (const e of entries) {
    view.setUint32(pos, 0x04034b50, true); // local header signature
    view.setUint16(pos + 4, 20, true);     // version needed (2.0)
    view.setUint16(pos + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(pos + 8, 0, true);      // compression: STORE (0)
    view.setUint16(pos + 10, 0, true);     // mod time
    view.setUint16(pos + 12, 0x5421, true);// mod date
    view.setUint32(pos + 14, e.crc, true);
    view.setUint32(pos + 18, e.dataBytes.length, true);
    view.setUint32(pos + 22, e.dataBytes.length, true);
    view.setUint16(pos + 26, e.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true);     // extra len
    pos += 30;
    out.set(e.nameBytes, pos);
    pos += e.nameBytes.length;
    out.set(e.dataBytes, pos);
    pos += e.dataBytes.length;
  }

  const centralStart = pos;
  for (const e of entries) {
    view.setUint32(pos, 0x02014b50, true); // central dir signature
    view.setUint16(pos + 4, 20, true);     // version made by
    view.setUint16(pos + 6, 20, true);     // version needed
    view.setUint16(pos + 8, 0x0800, true); // UTF-8 flag
    view.setUint16(pos + 10, 0, true);     // STORE
    view.setUint16(pos + 12, 0, true);     // mod time
    view.setUint16(pos + 14, 0x5421, true);// mod date
    view.setUint32(pos + 16, e.crc, true);
    view.setUint32(pos + 20, e.dataBytes.length, true);
    view.setUint32(pos + 24, e.dataBytes.length, true);
    view.setUint16(pos + 28, e.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true);     // extra len
    view.setUint16(pos + 32, 0, true);     // comment len
    view.setUint16(pos + 34, 0, true);     // disk start
    view.setUint16(pos + 36, 0, true);     // internal attrs
    view.setUint32(pos + 38, 0, true);     // external attrs
    view.setUint32(pos + 42, e.offset, true);
    pos += 46;
    out.set(e.nameBytes, pos);
    pos += e.nameBytes.length;
  }

  // End of Central Directory Record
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

export function exportWorkbookXlsxBuffer(sheets: ExportSheet[]): Uint8Array {
  const usedNames = new Set<string>();
  const normalizedSheets = (sheets.length > 0 ? sheets : [{ name: 'Reporte', headers: ['Sin datos'], rows: [] }]).map(
    s => ({
      ...s,
      safeName: sanitizeSheetName(s.name, usedNames)
    })
  );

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

  const stylesXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="2">' +
    '<numFmt numFmtId="164" formatCode="&quot;S/ &quot;#,##0.00"/>' +
    '<numFmt numFmtId="165" formatCode="0.0%"/>' +
    '</numFmts>' +
    '<fonts count="2">' +
    '<font><sz val="10"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>' +
    '</fonts>' +
    '<fills count="3">' +
    '<fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill>' +
    '<fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>' +
    '</fills>' +
    '<borders count="2">' +
    '<border><left/><right/><top/><bottom/><diagonal/></border>' +
    '<border><left style="thin"><color rgb="FFCBD5E1"/></left><right style="thin"><color rgb="FFCBD5E1"/></right><top style="thin"><color rgb="FFCBD5E1"/></top><bottom style="thin"><color rgb="FFCBD5E1"/></bottom></border>' +
    '</borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="5">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"><alignment vertical="center"/></xf>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
    '<xf numFmtId="2" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>' +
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
      content: buildWorksheetXml(s)
    }))
  ];

  return buildZipStoreArchive(zipFiles);
}

export function exportToExcelXlsx(fileName: string, sheets: ExportSheet[]): void {
  const bytes = exportWorkbookXlsxBuffer(sheets);
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy.buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  triggerBlobDownload(blob, fileName.endsWith('.xlsx') ? fileName : `${fileName}.xlsx`);
}

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ----------------- PDF A4 CON MEMBRETE DE EMPRESA -----------------

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportToPrintablePdf(doc: PrintablePdfDoc): void {
  const win = window.open('', '_blank', 'width=980,height=780');
  if (!win) {
    alert('Tu navegador bloqueó la ventana emergente de impresión. Permite las ventanas emergentes para exportar a PDF.');
    return;
  }

  const emittedAt = new Date().toLocaleString('es-PE');
  const kpiCardsHtml = doc.kpis
    .map(
      k => `
      <div class="kpi">
        <div class="kpi-label">${escapeHtml(k.label)}</div>
        <div class="kpi-val">${escapeHtml(k.value)}</div>
        ${k.note ? `<div class="kpi-note">${escapeHtml(k.note)}</div>` : ''}
      </div>`
    )
    .join('');

  const sectionsHtml = doc.sections
    .map(sec => {
      const ths = sec.headers.map(h => `<th>${escapeHtml(h)}</th>`).join('');
      const trs =
        sec.rows.length === 0
          ? `<tr><td colspan="${Math.max(1, sec.headers.length)}" style="text-align:center;color:#64748b;padding:14px;">Sin registros para este período</td></tr>`
          : sec.rows
              .map(r => `<tr>${r.map(c => `<td>${escapeHtml(String(c ?? ''))}</td>`).join('')}</tr>`)
              .join('');

      return `
      <section class="sec">
        <h3>${escapeHtml(sec.title)}</h3>
        <table>
          <thead><tr>${ths}</tr></thead>
          <tbody>${trs}</tbody>
        </table>
      </section>`;
    })
    .join('');

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>${escapeHtml(doc.title)} - ${escapeHtml(doc.companyConfig.tradeName || 'GastroERP')}</title>
  <style>
    @page { size: A4; margin: 14mm; }
    * { box-sizing: border-box; font-family: 'Segoe UI', Arial, sans-serif; }
    body { margin: 0; color: #0f172a; background: #fff; font-size: 11px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; }
    .brand h1 { margin: 0; font-size: 18px; }
    .brand p { margin: 2px 0; color: #475569; font-size: 10px; }
    .meta { text-align: right; font-size: 10px; color: #334155; }
    .meta strong { font-size: 13px; color: #0f172a; display: block; margin-bottom: 3px; }
    .kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
    .kpi { border: 1px solid #cbd5e1; border-radius: 8px; padding: 8px 10px; background: #f8fafc; }
    .kpi-label { font-size: 9px; text-transform: uppercase; font-weight: 700; color: #475569; }
    .kpi-val { font-size: 14px; font-weight: 800; margin-top: 2px; color: #0f172a; }
    .kpi-note { font-size: 9px; color: #64748b; margin-top: 2px; }
    .sec { margin-bottom: 16px; page-break-inside: avoid; }
    .sec h3 { margin: 0 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; color: #0f172a; border-left: 3px solid #ea580c; padding-left: 6px; }
    table { width: 100%; border-collapse: collapse; font-size: 10px; }
    thead { display: table-header-group; }
    th { background: #0f172a; color: #fff; text-align: left; padding: 5px 6px; font-weight: 700; }
    td { border-bottom: 1px solid #e2e8f0; padding: 5px 6px; vertical-align: top; }
    tr:nth-child(even) td { background: #f8fafc; }
    .no-print { text-align: right; margin-bottom: 10px; }
    .btn { padding: 7px 14px; border: 0; border-radius: 6px; background: #0284c7; color: #fff; font-weight: 700; cursor: pointer; }
    @media print { .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="no-print">
    <button class="btn" onclick="window.print()">Imprimir / Guardar PDF</button>
  </div>
  <div class="header">
    <div class="brand">
      <h1>${escapeHtml(doc.companyConfig.tradeName || doc.companyConfig.businessName || 'GastroERP')}</h1>
      <p>${escapeHtml(doc.companyConfig.businessName || '')} • RUC: ${escapeHtml(doc.companyConfig.ruc || '-')}</p>
      <p>${escapeHtml(doc.companyConfig.address || '')}</p>
    </div>
    <div class="meta">
      <strong>${escapeHtml(doc.title)}</strong>
      <div>${escapeHtml(doc.subtitle)}</div>
      <div>Período: ${escapeHtml(doc.periodLabel)}</div>
      <div>Emitido: ${escapeHtml(emittedAt)}</div>
    </div>
  </div>
  <div class="kpis">${kpiCardsHtml}</div>
  ${sectionsHtml}
</body>
</html>`;

  win.document.open();
  win.document.write(html);
  win.document.close();
  setTimeout(() => {
    win.focus();
    win.print();
  }, 250);
}
