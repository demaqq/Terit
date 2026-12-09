import type { BusinessType } from '../i18n/translations';

export type ExpenseCategory = 'rent' | 'salary' | 'utilities' | 'transport' | 'tax' | 'supplies' | 'other';
export const EXPENSE_CATEGORIES: ExpenseCategory[] = ['rent', 'salary', 'utilities', 'transport', 'tax', 'supplies', 'other'];
export type ExpensePayment = 'cash' | 'telebirr' | 'cbe_birr' | 'bank_transfer';

export interface Expense {
  id: string;
  /** Calendar day the money was spent (YYYY-MM-DD). */
  date: string;
  category: ExpenseCategory;
  amount: number;
  payment: ExpensePayment;
  note?: string;
  /** Who recorded it (staff name), when staff PINs are in use. */
  recordedBy?: string;
  /** Optional compressed photo of the receipt (data URL). */
  receiptPhoto?: string;
}

const key = (biz: BusinessType) => `terit_expenses_${biz}`;

export function loadExpenses(biz: BusinessType): Expense[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(key(biz)) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveExpenses(biz: BusinessType, list: Expense[]): boolean {
  try {
    localStorage.setItem(key(biz), JSON.stringify(list));
    window.dispatchEvent(new CustomEvent('terit:expenses', { detail: biz }));
    return true;
  } catch {
    return false;
  }
}

/** Local calendar day as YYYY-MM-DD. */
export const localDay = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
