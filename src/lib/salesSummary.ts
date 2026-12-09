import type { BusinessType } from '../i18n/translations';
import type { InventoryItem, StockLedgerEntry } from '../types/inventory';
import { loadSales, type SalePayment } from './salesRecords';
import { loadCreditRecords } from './creditRecords';
import { isSaleEntry } from './ledger';

export interface SalesSummary {
  total: number;
  cost: number;
  profit: number;
  count: number;
  byPayment: [SalePayment | 'other', number][];
  byStaff: [string, number][];
}

/**
 * Sales between `since` and `until` (ms). Quick Sale checkouts carry real prices, payment type
 * and staff; other sales in the ledger (credit sales, Stock Out as sale, dispatches) count at
 * the item's current price.
 */
export function summariseSales(biz: BusinessType, items: InventoryItem[], transactions: StockLedgerEntry[], since: number, until = Infinity): SalesSummary {
  const inRange = (iso: string) => {
    const t = new Date(iso).getTime();
    return t >= since && t < until;
  };
  const sales = loadSales(biz).filter((s) => inRange(s.createdAt));
  const byPay = new Map<SalePayment | 'other', number>();
  const byStaff = new Map<string, number>();
  let total = 0;
  let cost = 0;
  let count = sales.length;
  const counted = new Set(sales.map((s) => s.receiptNo));
  for (const s of sales) {
    total += s.total;
    cost += s.cost;
    byPay.set(s.payment, (byPay.get(s.payment) || 0) + s.total);
    if (s.staffName) byStaff.set(s.staffName, (byStaff.get(s.staffName) || 0) + s.total);
  }
  const creditInvoices = new Set(loadCreditRecords(biz).map((r) => r.invoiceNumber));
  const others = new Map<string, { total: number; cost: number; pay: SalePayment | 'other' }>();
  for (const tx of transactions) {
    if (!isSaleEntry(tx) || !inRange(tx.createdAt)) continue;
    const ref = tx.referenceId || tx.referenceNumber || tx.id;
    if (counted.has(ref)) continue;
    const item = items.find((i) => i.id === tx.itemId);
    const q = Math.abs(tx.quantity);
    const cur = others.get(ref) || { total: 0, cost: 0, pay: creditInvoices.has(ref) ? 'credit' : 'other' };
    cur.total += q * (item?.unitPrice || 0);
    cur.cost += q * (tx.unitCost ?? item?.costPrice ?? 0);
    others.set(ref, cur);
  }
  for (const o of others.values()) {
    total += o.total;
    cost += o.cost;
    count += 1;
    byPay.set(o.pay, (byPay.get(o.pay) || 0) + o.total);
  }
  return {
    total,
    cost,
    profit: total - cost,
    count,
    byPayment: [...byPay.entries()].sort((a, b) => b[1] - a[1]),
    byStaff: [...byStaff.entries()].sort((a, b) => b[1] - a[1]),
  };
}
