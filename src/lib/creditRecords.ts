import type { BusinessType } from '../i18n/translations';
import type { CreditRecord } from '../types/inventory';
import { isSampleCredit } from './sampleData';
import { cents } from './debtPayment';

const key = (biz: BusinessType) => `terit_credit_records_${biz}`;

/**
 * Fill in missing or malformed fields rather than dropping the row: the ledger saves back what
 * it loaded, so a skipped record would be a customer debt lost for good.
 */
function repairCreditRecord(value: unknown, index: number): CreditRecord | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Partial<CreditRecord>;
  const str = (v: unknown, fallback: string) => (typeof v === 'string' && v ? v : fallback);
  const num = (v: unknown, fallback: number) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : fallback);
  // Amounts to the cent: older versions saved float leftovers (0.19999999999999998, 2.8e-15) that
  // left a fully paid debt open with nothing payable.
  const paidAmount = cents(num(r.paidAmount, 0));
  const totalAmount = cents(num(r.totalAmount, paidAmount + num(r.remainingAmount, 0)));
  const remainingAmount = cents(num(r.remainingAmount, Math.max(0, totalAmount - paidAmount)));
  const createdAt = str(r.createdAt, str(r.dueDate, new Date().toISOString()));
  return {
    ...r,
    id: str(r.id, `cr-recovered-${index}`),
    customerName: str(r.customerName, '?'),
    customerPhone: str(r.customerPhone, ''),
    invoiceNumber: str(r.invoiceNumber, ''),
    totalAmount,
    paidAmount,
    remainingAmount,
    dueDate: str(r.dueDate, createdAt),
    status: r.status || (remainingAmount <= 0 ? 'paid' : paidAmount > 0 ? 'partial' : 'unpaid'),
    itemsPurchased: Array.isArray(r.itemsPurchased) ? r.itemsPurchased : [],
    createdAt,
  };
}

/** Credit (receivable) records explicitly saved for this business on this device. */
export function loadCreditRecords(biz: BusinessType): CreditRecord[] {
  try {
    const saved = localStorage.getItem(key(biz));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) {
        return parsed
          .map(repairCreditRecord)
          .filter((r): r is CreditRecord => r !== null && !isSampleCredit(r));
      }
    }
  } catch {
    // Keep the ledger empty if storage is unavailable or corrupt; never show sample debt as real.
  }
  return [];
}

export function saveCreditRecords(biz: BusinessType, records: CreditRecord[]): void {
  try {
    localStorage.setItem(key(biz), JSON.stringify(records));
    window.dispatchEvent(new CustomEvent('terit:credit-records', { detail: biz }));
  } catch {
    // storage full or blocked: records stay in memory for this session
  }
}

const normaliseName = (s: string) => s.normalize('NFKC').trim().replace(/\s+/g, '').toLocaleLowerCase();
const normalisePhone = (s: string) => {
  const digits = s.replace(/\D/g, '');
  if (digits.startsWith('251') && digits.length === 12) return `0${digits.slice(3)}`;
  return digits;
};

/** What a customer still owes across all their open records (matched by phone, else name). */
export function outstandingForCustomer(records: CreditRecord[], name: string, phone: string): number {
  const p = normalisePhone(phone || '');
  const n = normaliseName(name || '');
  const hasPhone = p.length >= 9;
  return records
    .filter((r) => (hasPhone
      ? normalisePhone(r.customerPhone || '') === p
      : normaliseName(r.customerName || '') === n))
    .reduce((sum, r) => sum + Math.max(0, Number(r.remainingAmount) || 0), 0);
}

export function isOverdue(r: CreditRecord, now = new Date()): boolean {
  if (r.remainingAmount <= 0 || !r.dueDate) return false;
  return new Date(r.dueDate + 'T23:59:59').getTime() < now.getTime();
}
