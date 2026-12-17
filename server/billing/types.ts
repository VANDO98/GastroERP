export type FiscalDocType = '00' | '01' | '03' | '07' | '08';

export type ElectronicDocStatus =
  | 'LOCAL_ONLY'
  | 'PENDING_SEND'
  | 'SENT_PSE'
  | 'ACCEPTED'
  | 'OBSERVED'
  | 'REJECTED'
  | 'VOID_PENDING'
  | 'VOIDED_NC'
  | 'CONVERTED';

export type BillingErrorKind =
  | 'DUPLICATE_CORRELATIVE'
  | 'SCHEMA_VALIDATION_L01'
  | 'AUTH_ERROR'
  | 'SUNAT_REJECTED'
  | 'NETWORK_ERROR';

export type BillingMode = 'INTERNAL_ONLY' | 'HYBRID' | 'STRICT_FISCAL';
export type BillingProviderCode = 'NULL' | 'APISUNAT';
export type BillingEnvironment = 'SANDBOX' | 'PRODUCTION';
export type TaxRegime = 'GENERAL' | 'MYPE_RESTAURANTE' | 'NRUS';
export type TaxAffectationCode = '10' | '20' | '30' | '21';

export interface FiscalFeatureFlags {
  enableFreeAndExempt: boolean;
  enableCreditAndDebitNote: boolean;
  enableCorporateBilling: boolean;
  enableDispatchGuides: boolean;
  enableSireAndQueries: boolean;
}

export const DEFAULT_FISCAL_FEATURE_FLAGS: FiscalFeatureFlags = {
  enableFreeAndExempt: false,
  enableCreditAndDebitNote: false,
  enableCorporateBilling: false,
  enableDispatchGuides: false,
  enableSireAndQueries: false
};

export function parseFiscalFeatureFlags(raw: unknown): FiscalFeatureFlags {
  if (!raw) return { ...DEFAULT_FISCAL_FEATURE_FLAGS };
  let obj: Record<string, unknown> = {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') obj = parsed as Record<string, unknown>;
    } catch {
      return { ...DEFAULT_FISCAL_FEATURE_FLAGS };
    }
  } else if (typeof raw === 'object') {
    obj = raw as Record<string, unknown>;
  }
  return {
    enableFreeAndExempt: Boolean(obj.enableFreeAndExempt),
    enableCreditAndDebitNote: Boolean(obj.enableCreditAndDebitNote),
    enableCorporateBilling: Boolean(obj.enableCorporateBilling),
    enableDispatchGuides: Boolean(obj.enableDispatchGuides),
    enableSireAndQueries: Boolean(obj.enableSireAndQueries)
  };
}

export interface CustomerFiscalData {
  docType: '0' | '1' | '6' | '4' | '7' | 'B' | 'F'; // 0=Sin doc, 1=DNI, 6=RUC, 4=CE, 7=Pasaporte, B=Doc extranjero, F=PTP
  docNumber: string;
  name: string;
  address?: string;
}

export interface StandardCpeItemInput {
  code?: string;
  description: string;
  quantity: number;
  unitPriceWithIgv: number;
  lineTotalWithIgv?: number;
  unitCode?: string;
  taxAffectation?: TaxAffectationCode;
  itemDiscountAmount?: number;
  itemDiscountCode?: '00' | '01';
}

export interface CalculatedCpeItem {
  code: string;
  description: string;
  quantity: number;
  unitCode: string;
  taxAffectation: TaxAffectationCode;
  taxName: 'IGV' | 'EXO' | 'INA' | 'GRA';
  effectiveIgvRate: number;
  unitValueWithoutIgv: number;
  unitPriceWithIgv: number;
  lineTaxableAmount: number;
  lineIgvAmount: number;
  lineTotalWithIgv: number;
  itemDiscountAmount?: number;
  itemDiscountCode?: '00' | '01';
}

export interface CalculatedCpeTotals {
  igvRate: number;
  taxableAmount: number;
  exemptAmount: number;
  unaffectedAmount: number;
  freeAmount: number;
  igvAmount: number;
  totalAmount: number;
  globalDiscountAmount?: number;
  globalDiscountCode?: '02' | '03';
  items: CalculatedCpeItem[];
}

export interface BillingInstallmentInput {
  amount: number;
  dueDate: string; // YYYY-MM-DD
}

export interface BillingDetractionInput {
  code: string; // ej. 020, 037
  percent: number; // ej. 12
  amount: number;
  paymentMethod: string; // ej. 001
  bankAccount: string; // Cuenta Banco de la Nación
}

export interface BillingRetentionInput {
  amount: number; // Código 62 retención IGV
}

export interface BillingPrepaymentInput {
  docType: '01' | '03';
  series: string;
  number: string;
  amount: number;
}

export interface StandardCpePayload {
  documentId: string;
  saleId: string;
  docType: FiscalDocType;
  series: string;
  correlative: number;
  fullNumber: string;
  issueDate: string; // YYYY-MM-DD
  issueTime: string; // HH:mm:ss
  currency: 'PEN';
  taxRegime: TaxRegime;
  dueDate?: string;
  observation?: string;
  purchaseOrderRef?: string;
  installments?: BillingInstallmentInput[];
  detraction?: BillingDetractionInput;
  retention?: BillingRetentionInput;
  prepayments?: BillingPrepaymentInput[];
  emitter: {
    ruc: string;
    razonSocial: string;
    nombreComercial: string;
    direccionFiscal: string;
    ubigeo: string;
  };
  customer: CustomerFiscalData;
  totals: CalculatedCpeTotals;
  relatedDocument?: {
    docType: '01' | '03';
    fullNumber: string;
    reasonCode: string;
    reasonDescription: string;
  };
}

export interface ProviderEmitResult {
  status: ElectronicDocStatus;
  hashCode?: string;
  qrString?: string;
  sunatResponseCode?: string;
  sunatDescription?: string;
  pdfUrl?: string;
  xmlUrl?: string;
  cdrUrl?: string;
  retryable: boolean;
  errorMessage?: string;
  errorKind?: BillingErrorKind;
  rawRequestPayload?: Record<string, unknown>;
  rawResponsePayload?: unknown;
  voidTicket?: string;
}

export interface ProviderStatusResult {
  found: boolean;
  status?: ElectronicDocStatus;
  hashCode?: string;
  sunatResponseCode?: string;
  sunatDescription?: string;
  pdfUrl?: string;
  xmlUrl?: string;
  cdrUrl?: string;
  errorMessage?: string;
  notRegistered?: boolean;
  httpStatus?: number;
}

export interface ProviderContext {
  apiUrl: string;
  apiToken: string;
  environment: BillingEnvironment;
}

export interface ProviderVoidPayload {
  docType: '01' | '03';
  series: string;
  correlative: number;
  reason: string;
}

export interface IBillingProvider {
  readonly code: BillingProviderCode;
  emitDocument(payload: StandardCpePayload, ctx: ProviderContext): Promise<ProviderEmitResult>;
  checkStatus(
    docType: FiscalDocType,
    series: string,
    correlative: number,
    ctx: ProviderContext
  ): Promise<ProviderStatusResult>;
  voidDocument?(payload: ProviderVoidPayload, ctx: ProviderContext): Promise<ProviderEmitResult>;
}
