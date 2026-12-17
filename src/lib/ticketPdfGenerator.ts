import type { CompanyConfig, Order, TableOrder } from '../types';
import type { ElectronicDocumentDto, TaxRegime } from '../services/apiService';
import { formatIgvRateLabel, getDocTypeTitle, getSunatStatusLabel } from '../components/BillingReceiptModal';
import { generateQrDataUrl } from './qrSvg';

export interface TicketPdfInput {
  companyConfig: CompanyConfig;
  doc?: ElectronicDocumentDto | null;
  order?: Order | null;
  tablePreview?: TableOrder | null;
  autoDisposablesCharge?: number;
  igvRate?: number;
  taxRegime?: TaxRegime;
}

export interface GeneratedTicketPdf {
  blob: Blob;
  bytes: Uint8Array;
  base64: string;
  fileName: string;
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const clean = String(text || '').trim();
  if (!clean) return [];
  const words = clean.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    if (ctx.measureText(word).width <= maxWidth) {
      current = word;
    } else {
      let chunk = '';
      for (const ch of word) {
        if (ctx.measureText(chunk + ch).width > maxWidth && chunk) {
          lines.push(chunk);
          chunk = ch;
        } else {
          chunk += ch;
        }
      }
      current = chunk;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function loadImageAsync(src: string): Promise<HTMLImageElement | null> {
  return new Promise(resolve => {
    const img = new Image();
    const timer = setTimeout(() => resolve(null), 2500);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

/**
 * Empaqueta una imagen JPEG en un archivo PDF 1.4 válido de 1 sola página (ancho 80mm).
 */
export function buildPdfFromJpegBytes(
  jpegBytes: Uint8Array,
  pixelWidth: number,
  pixelHeight: number
): Uint8Array {
  const pageWidthPt = Number(((80 / 25.4) * 72).toFixed(2)); // 226.77 pt (80mm exactos)
  const pageHeightPt = Number(((pixelHeight / Math.max(1, pixelWidth)) * pageWidthPt).toFixed(2));

  const encoder = new TextEncoder();
  const contentStream = `q\n${pageWidthPt} 0 0 ${pageHeightPt} 0 0 cm\n/Im0 Do\nQ\n`;
  const contentBytes = encoder.encode(contentStream);

  const chunks: Uint8Array[] = [];
  let cursor = 0;
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    cursor += b.length;
  };
  const pushStr = (s: string) => pushBytes(encoder.encode(s));

  const offsets: number[] = [0]; // índice 0 libre
  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  offsets[1] = cursor;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  offsets[2] = cursor;
  pushStr('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');

  offsets[3] = cursor;
  pushStr(
    `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidthPt} ${pageHeightPt}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`
  );

  offsets[4] = cursor;
  pushStr(
    `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pixelWidth} /Height ${pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpegBytes.length} >>\nstream\n`
  );
  pushBytes(jpegBytes);
  pushStr('\nendstream\nendobj\n');

  offsets[5] = cursor;
  pushStr(`5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n`);
  pushBytes(contentBytes);
  pushStr('endstream\nendobj\n');

  const xrefStart = cursor;
  pushStr('xref\n0 6\n0000000000 65535 f \n');
  for (let i = 1; i <= 5; i++) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefStart}\n%%EOF\n`);

  const finalBytes = new Uint8Array(cursor);
  let pos = 0;
  for (const part of chunks) {
    finalBytes.set(part, pos);
    pos += part.length;
  }
  return finalBytes;
}

/**
 * Renderiza el ticket 80mm de GastroERP en un canvas limpio y genera un archivo PDF 80mm.
 */
export async function generateTicket80mmPdf(input: TicketPdfInput): Promise<GeneratedTicketPdf> {
  const { companyConfig, doc, order, tablePreview, autoDisposablesCharge = 0 } = input;
  const isPreBill = !doc && !order && Boolean(tablePreview);

  const rawRate = doc?.igvRate ?? order?.igvRate ?? input.igvRate ?? 0.18;
  const isNrus =
    rawRate <= 0.0001 || order?.taxRegime === 'NRUS' || input.taxRegime === 'NRUS';
  const igvLabel = formatIgvRateLabel(rawRate);

  const totalAmount = doc
    ? Number(doc.totalAmount)
    : order
    ? Number(order.total)
    : Number(tablePreview?.total || 0);
  const taxableAmount = doc
    ? Number(doc.taxableAmount)
    : isNrus
    ? totalAmount
    : Number((totalAmount / (1 + rawRate)).toFixed(2));
  const igvAmount = doc
    ? Number(doc.igvAmount)
    : isNrus
    ? 0
    : Number((totalAmount - taxableAmount).toFixed(2));

  const titleText = isPreBill
    ? 'PRE-CUENTA (NO FISCAL)'
    : doc
    ? getDocTypeTitle(doc.docType)
    : `TICKET #${order?.ticketNumber || ''}`;
  const docNumberText = doc ? doc.fullNumber : order ? `#${order.ticketNumber}` : '';
  const safeIdPart = String(doc?.fullNumber || order?.ticketNumber || 'PreCuenta').replace(
    /[^A-Za-z0-9_-]/g,
    '_'
  );
  const fileName = `Comprobante_${safeIdPart}.pdf`;

  const items = order ? order.items : tablePreview?.items || [];
  const qrDataUrl = doc?.qrString
    ? (() => {
        try {
          return generateQrDataUrl(doc.qrString, 220);
        } catch {
          return '';
        }
      })()
    : '';
  const qrImage = qrDataUrl ? await loadImageAsync(qrDataUrl) : null;

  // Ancho 576px (~2x para 80mm nítido)
  const W = 576;
  const PAD = 28;
  const CW = W - PAD * 2;

  type DrawCmd = (ctx: CanvasRenderingContext2D, y: number) => number;
  const drawCommands: DrawCmd[] = [];

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = W;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d')!;

  const pushCenteredText = (
    text: string,
    font: string,
    color = '#0f172a',
    lineHeight = 24,
    extraBottom = 0
  ) => {
    if (!text?.trim()) return;
    mctx.font = font;
    const lines = wrapTextLines(mctx, text, CW);
    drawCommands.push((ctx, y) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      let cy = y;
      for (const ln of lines) {
        ctx.fillText(ln, W / 2, cy);
        cy += lineHeight;
      }
      return cy + extraBottom;
    });
  };

  const pushLeftText = (
    text: string,
    font: string,
    color = '#1e293b',
    lineHeight = 22,
    indent = 0
  ) => {
    if (!text?.trim()) return;
    mctx.font = font;
    const lines = wrapTextLines(mctx, text, CW - indent);
    drawCommands.push((ctx, y) => {
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      let cy = y;
      for (const ln of lines) {
        ctx.fillText(ln, PAD + indent, cy);
        cy += lineHeight;
      }
      return cy;
    });
  };

  const pushPairRow = (
    left: string,
    right: string,
    fontLeft: string,
    fontRight: string,
    color = '#0f172a',
    lineHeight = 23
  ) => {
    mctx.font = fontRight;
    const rightWidth = Math.ceil(mctx.measureText(right).width) + 12;
    mctx.font = fontLeft;
    const lines = wrapTextLines(mctx, left, Math.max(120, CW - rightWidth));
    drawCommands.push((ctx, y) => {
      ctx.textBaseline = 'top';
      let cy = y;
      lines.forEach((ln, idx) => {
        ctx.font = fontLeft;
        ctx.fillStyle = color;
        ctx.textAlign = 'left';
        ctx.fillText(ln, PAD, cy);
        if (idx === 0 && right) {
          ctx.font = fontRight;
          ctx.textAlign = 'right';
          ctx.fillText(right, W - PAD, cy);
        }
        cy += lineHeight;
      });
      return cy;
    });
  };

  const pushDashedRule = (padTop = 8, padBottom = 10) => {
    drawCommands.push((ctx, y) => {
      ctx.save();
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(PAD, y + padTop);
      ctx.lineTo(W - PAD, y + padTop);
      ctx.stroke();
      ctx.restore();
      return y + padTop + padBottom;
    });
  };

  const pushSpacer = (h: number) => {
    drawCommands.push((_ctx, y) => y + h);
  };

  // 1. Cabecera de empresa
  pushCenteredText((companyConfig.tradeName || 'GastroERP').toUpperCase(), 'bold 26px monospace', '#0f172a', 30, 2);
  if (companyConfig.businessName) {
    pushCenteredText(companyConfig.businessName, '17px monospace', '#334155', 21);
  }
  if (companyConfig.ruc) {
    pushCenteredText(`RUC: ${companyConfig.ruc}`, 'bold 18px monospace', '#0f172a', 22);
  }
  if (companyConfig.address) {
    pushCenteredText(companyConfig.address, '16px monospace', '#475569', 20, 6);
  }

  // Caja título documento
  drawCommands.push((ctx, y) => {
    const boxH = docNumberText ? 58 : 34;
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(PAD, y, CW, boxH);
    ctx.fillStyle = '#0f172a';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = 'bold 18px monospace';
    ctx.fillText(titleText, W / 2, y + 8);
    if (docNumberText) {
      ctx.font = 'bold 22px monospace';
      ctx.fillText(docNumberText, W / 2, y + 30);
    }
    return y + boxH + 6;
  });

  pushDashedRule(6, 12);

  // 2. Datos cliente y emisión
  if (doc) {
    pushLeftText(`Fecha Emisión: ${doc.issueDate}`, '17px monospace', '#1e293b', 22);
    pushLeftText(`Cliente: ${doc.customerName || 'CLIENTES VARIOS'}`, '17px monospace', '#1e293b', 22);
    const isGenericDoc =
      !doc.customerDocNumber ||
      doc.customerDocType === '0' ||
      doc.customerDocNumber === '00000000' ||
      (doc.customerDocNumber === '99999999' && /cliente(s)? varios/i.test(doc.customerName || ''));
    if (!isGenericDoc) {
      const docTag =
        doc.customerDocType === '6'
          ? 'RUC'
          : doc.customerDocType === '1'
          ? 'DNI'
          : doc.customerDocType === '4'
          ? 'CE'
          : 'Doc.';
      pushLeftText(`${docTag}: ${doc.customerDocNumber}`, '17px monospace', '#1e293b', 22);
    }
    if (doc.customerAddress) {
      pushLeftText(`Dir.: ${doc.customerAddress}`, '16px monospace', '#475569', 21);
    }
  } else {
    pushLeftText(`Mesa: ${order ? order.tableName : tablePreview?.tableName || 'General'}`, '17px monospace');
    const cname = order?.customerName || tablePreview?.customerName;
    if (cname) pushLeftText(`Cliente: ${cname}`, '17px monospace');
    pushLeftText(`Fecha: ${new Date(order?.createdAt || Date.now()).toLocaleString()}`, '16px monospace', '#475569');
  }

  pushDashedRule(8, 12);

  // 3. Ítems
  if (items.length > 0) {
    pushPairRow('CANT / DESCRIPCIÓN', 'TOTAL', 'bold 16px monospace', 'bold 16px monospace', '#475569', 22);
    pushSpacer(4);
    for (const it of items) {
      pushPairRow(
        `${it.quantity}x ${it.name}`,
        `S/ ${Number(it.itemTotal).toFixed(2)}`,
        'bold 17px monospace',
        'bold 17px monospace',
        '#0f172a',
        23
      );
      if (it.selectedModifiers && it.selectedModifiers.length > 0) {
        pushLeftText(
          `+ ${it.selectedModifiers.map(m => m.label).join(', ')}`,
          '14px monospace',
          '#475569',
          18,
          14
        );
      }
    }

    if (order?.manualDisposables) {
      for (const d of order.manualDisposables) {
        if ((d.unitPrice || 0) > 0 && (d.quantity || 0) > 0) {
          pushPairRow(
            `${d.quantity}x ${d.name}`,
            `S/ ${(Number(d.unitPrice) * Number(d.quantity)).toFixed(2)}`,
            '16px monospace',
            '16px monospace',
            '#1e293b',
            22
          );
        }
      }
    }

    if (isPreBill && autoDisposablesCharge > 0) {
      pushPairRow('Empaque / Descartables', `S/ ${autoDisposablesCharge.toFixed(2)}`, '16px monospace', '16px monospace');
    } else if (order && (order.disposablesCharged || 0) > 0) {
      const manualsTotal = (order.manualDisposables || []).reduce(
        (acc, d) => acc + (Number(d.unitPrice) || 0) * (Number(d.quantity) || 0),
        0
      );
      const autoDisp = Number(Math.max(0, (order.disposablesCharged || 0) - manualsTotal).toFixed(2));
      if (autoDisp > 0) {
        pushPairRow('Empaque / Descartables', `S/ ${autoDisp.toFixed(2)}`, '16px monospace', '16px monospace');
      }
    }

    if (order?.discountAmount) {
      pushPairRow(
        `Descuento (${order.discountReason || 'Aplicado'})`,
        `- S/ ${Number(order.discountAmount).toFixed(2)}`,
        'bold 16px monospace',
        'bold 16px monospace',
        '#be123c'
      );
    }

    pushDashedRule(8, 12);
  }

  // 4. Totales
  if (isNrus) {
    pushLeftText('Régimen NRUS (Sin IGV)', '16px monospace', '#475569', 22);
  } else {
    pushPairRow('Op. Gravada:', `S/ ${taxableAmount.toFixed(2)}`, '17px monospace', '17px monospace', '#1e293b', 23);
    pushPairRow(`IGV (${igvLabel}):`, `S/ ${igvAmount.toFixed(2)}`, '17px monospace', '17px monospace', '#1e293b', 23);
  }
  pushSpacer(4);
  pushPairRow('IMPORTE TOTAL:', `S/ ${totalAmount.toFixed(2)}`, 'bold 22px monospace', 'bold 22px monospace', '#0f172a', 28);

  if (order) {
    pushSpacer(4);
    pushLeftText(`Pago: ${order.paymentMethod.replace('_', '/').toUpperCase()}`, '15px monospace', '#475569', 20);
    if (order.paymentMethod === 'efectivo' && order.cashReceived !== undefined) {
      pushLeftText(
        `Recibido: S/ ${order.cashReceived.toFixed(2)} | Vuelto: S/ ${(order.cashChange || 0).toFixed(2)}`,
        '15px monospace',
        '#475569',
        20
      );
    }
  }

  pushDashedRule(8, 12);

  // 5. Estado SUNAT & QR
  if (doc) {
    const statusInfo = getSunatStatusLabel(doc.status, doc.sunatDescription);
    const badgeColor =
      statusInfo.tone === 'emerald'
        ? '#065f46'
        : statusInfo.tone === 'amber'
        ? '#92400e'
        : statusInfo.tone === 'rose'
        ? '#9f1239'
        : '#334155';
    pushCenteredText(statusInfo.label, 'bold 16px sans-serif', badgeColor, 24, 4);
  }

  if (qrImage) {
    drawCommands.push((ctx, y) => {
      const size = 210;
      ctx.drawImage(qrImage, (W - size) / 2, y, size, size);
      return y + size + 10;
    });
  }

  if (doc?.hashCode) {
    pushCenteredText(`Resumen Hash: ${doc.hashCode}`, '14px monospace', '#64748b', 18, 6);
  }

  const legalFooter = isPreBill
    ? 'Documento informativo previo al cobro.'
    : doc?.docType === '00'
    ? 'Documento de control interno — Canjeable por Boleta o Factura en caja.'
    : doc
    ? 'Representación impresa del Comprobante de Pago Electrónico.'
    : '¡Gracias por su preferencia!';
  pushCenteredText(legalFooter, '15px monospace', '#475569', 20, 6);

  // Calcular alto total ejecutando comandos en canvas de medición
  let totalHeight = 24;
  for (const cmd of drawCommands) {
    totalHeight = cmd(mctx, totalHeight);
  }
  totalHeight += 24;

  // Dibujar en el canvas definitivo sobre fondo blanco puro
  const finalCanvas = document.createElement('canvas');
  finalCanvas.width = W;
  finalCanvas.height = Math.ceil(totalHeight);
  const fctx = finalCanvas.getContext('2d')!;
  fctx.fillStyle = '#ffffff';
  fctx.fillRect(0, 0, finalCanvas.width, finalCanvas.height);

  let y = 24;
  for (const cmd of drawCommands) {
    y = cmd(fctx, y);
  }

  const jpegDataUrl = finalCanvas.toDataURL('image/jpeg', 0.92);
  const jpegBase64 = jpegDataUrl.split(',')[1] || '';
  const jpegBytes = base64ToUint8(jpegBase64);
  const pdfBytes = buildPdfFromJpegBytes(jpegBytes, finalCanvas.width, finalCanvas.height);
  const pdfCopy = new Uint8Array(pdfBytes.length);
  pdfCopy.set(pdfBytes);
  const blob = new Blob([pdfCopy.buffer], { type: 'application/pdf' });
  const base64 = uint8ToBase64(pdfBytes);

  return { blob, bytes: pdfBytes, base64, fileName };
}

/**
 * Genera el PDF 80mm de GastroERP y lo comparte por WhatsApp/hoja nativa Android
 * o lo descarga en navegadores de escritorio.
 */
export async function shareOrDownloadTicketPdf(input: TicketPdfInput): Promise<{
  mode: 'android_bridge' | 'web_share' | 'download';
  fileName: string;
}> {
  const generated = await generateTicket80mmPdf(input);
  const bridge = (
    window as unknown as {
      GastroAndroidBridge?: { sharePdfBase64?: (b64: string, name?: string) => void };
    }
  ).GastroAndroidBridge;

  if (bridge?.sharePdfBase64) {
    bridge.sharePdfBase64(generated.base64, generated.fileName);
    return { mode: 'android_bridge', fileName: generated.fileName };
  }

  const pdfFile = new File([generated.blob], generated.fileName, { type: 'application/pdf' });
  if (
    typeof navigator !== 'undefined' &&
    typeof navigator.share === 'function' &&
    navigator.canShare?.({ files: [pdfFile] })
  ) {
    await navigator.share({
      files: [pdfFile],
      title: generated.fileName,
      text: `Comprobante ${generated.fileName.replace(/\.pdf$/i, '')}`
    });
    return { mode: 'web_share', fileName: generated.fileName };
  }

  const objUrl = URL.createObjectURL(generated.blob);
  const a = document.createElement('a');
  a.href = objUrl;
  a.download = generated.fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(objUrl), 4000);
  return { mode: 'download', fileName: generated.fileName };
}
