import type { BusinessType } from '../i18n/translations';

export type SalePayment = 'cash' | 'telebirr' | 'cbe_birr' | 'bank_transfer' | 'credit';

export interface SaleLine {
  itemId: string;
  name: string;
  qty: number;
  unitPrice: number;
  unitCost: number;
}

/** One checkout from Quick Sale: what was sold, at what price, and how the customer paid. */
export interface SaleRecord {
  id: string;
  receiptNo: string;
  createdAt: string;
  payment: SalePayment;
  lines: SaleLine[];
  total: number;
  cost: number;
  customerName?: string;
  /** Staff member who made the sale (when staff PINs are in use). */
  staffName?: string;
  /** Id of a receipt photo in the photo store (telebirr/bank proof). */
  photoId?: string;
}

const key = (biz: BusinessType) => `terit_sales_${biz}`;

export function loadSales(biz: BusinessType): SaleRecord[] {
  try {
    const saved = localStorage.getItem(key(biz));
    const parsed = saved ? JSON.parse(saved) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveSales(biz: BusinessType, sales: SaleRecord[]): void {
  try {
    localStorage.setItem(key(biz), JSON.stringify(sales.slice(0, 5000)));
    window.dispatchEvent(new CustomEvent('terit:sales', { detail: biz }));
  } catch {
    // storage full or blocked: the stock movement is still in the ledger
  }
}

export const newReceiptNo = () => `S-${new Date().toISOString().slice(2, 10).replace(/-/g, '')}-${Date.now().toString().slice(-5)}`;
