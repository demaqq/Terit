// Money on the credit (ዱቤ) ledger is kept to whole cents. Without rounding, 0.30 - 0.10 is
// 0.19999999999999998: the customer could not pay the 0.20 the screen shows (refused as more than
// they owe), and a debt paid in full could stay open with a tiny negative balance.
import type { CreditRecord, DebtStatus } from '../types/inventory';

export const cents = (n: number): number => Math.round((Number(n) || 0) * 100) / 100;

/** What the customer still owes, to the cent, as the screen shows it. */
export const amountOwed = (r: Pick<CreditRecord, 'remainingAmount'>): number => Math.max(0, cents(r.remainingAmount));

/** Whether a repayment can be recorded: more than zero and not more than what is owed. */
export const isValidPayment = (r: Pick<CreditRecord, 'remainingAmount'>, amount: number): boolean =>
  Number.isFinite(amount) && cents(amount) > 0 && cents(amount) <= amountOwed(r);

/** The paid, remaining and status fields after a repayment of `amount`. */
export function paymentResult(
  r: Pick<CreditRecord, 'totalAmount' | 'paidAmount'>,
  amount: number
): { paidAmount: number; remainingAmount: number; status: DebtStatus } {
  const paidAmount = cents(r.paidAmount + amount);
  const remainingAmount = Math.max(0, cents(r.totalAmount - paidAmount));
  return { paidAmount, remainingAmount, status: remainingAmount <= 0 ? 'paid' : 'partial' };
}
