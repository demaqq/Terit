import type { BusinessType } from '../i18n/translations';
import type { CreditRecord } from '../types/inventory';

const key = (biz: BusinessType) => `terit_credit_records_${biz}`;

function isCreditRecord(value: unknown): value is CreditRecord {
  if (!value || typeof value !== 'object') return false;
  const record = value as Partial<CreditRecord>;
  return typeof record.id === 'string' &&
    typeof record.customerName === 'string' &&
    typeof record.customerPhone === 'string' &&
    typeof record.invoiceNumber === 'string' &&
    Number.isFinite(record.totalAmount) &&
    Number.isFinite(record.paidAmount) &&
    Number.isFinite(record.remainingAmount) &&
    typeof record.dueDate === 'string' &&
    Array.isArray(record.itemsPurchased) &&
    typeof record.createdAt === 'string';
}

/** Credit (receivable) records explicitly saved for this business on this device. */
export function loadCreditRecords(biz: BusinessType): CreditRecord[] {
  try {
    const saved = localStorage.getItem(key(biz));
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed)) return parsed.filter(isCreditRecord);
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
