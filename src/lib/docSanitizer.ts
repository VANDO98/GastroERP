/**
 * Normaliza y limita números de documento de identidad según el catálogo SUNAT:
 * - '6' (RUC): exactamente solo dígitos, máximo 11 caracteres.
 * - '1' (DNI): exactamente solo dígitos, máximo 8 caracteres.
 * - '0' (Sin doc): vacío.
 * - Otros ('4' CE, '7' Pasaporte, 'B' Doc. país origen, 'F' PTP): alfanumérico / guión, máximo 15.
 */
export function sanitizeCustomerDocNumber(raw: string, docType: string): string {
  const val = String(raw || '');
  if (docType === '6') return val.replace(/\D/g, '').slice(0, 11);
  if (docType === '1') return val.replace(/\D/g, '').slice(0, 8);
  if (docType === '0') return '';
  return val.replace(/[^A-Za-z0-9-]/g, '').slice(0, 15);
}

export function getCustomerDocInputProps(docType: string): {
  maxLength: number;
  inputMode: 'numeric' | 'text';
} {
  if (docType === '6') return { maxLength: 11, inputMode: 'numeric' };
  if (docType === '1') return { maxLength: 8, inputMode: 'numeric' };
  if (docType === '0') return { maxLength: 0, inputMode: 'numeric' };
  return { maxLength: 15, inputMode: 'text' };
}
