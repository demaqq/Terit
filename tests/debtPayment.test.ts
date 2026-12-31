import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountOwed, isValidPayment, paymentResult } from '../src/lib/debtPayment.ts';

test('paying exactly what the screen shows is accepted and closes the debt', () => {
  // 0.30 total, 0.10 already paid: the screen shows 0.20 left.
  const r = { totalAmount: 0.3, paidAmount: 0.1, remainingAmount: 0.3 - 0.1 };
  assert.equal(amountOwed(r), 0.2);
  assert.equal(isValidPayment(r, 0.2), true);
  assert.deepEqual(paymentResult(r, 0.2), { paidAmount: 0.3, remainingAmount: 0, status: 'paid' });
});

test('many cent amounts: paying the shown balance always settles it', () => {
  for (let t = 1; t < 400; t++) {
    for (const c of [0.05, 0.1, 0.15, 0.3, 0.45, 0.7, 0.95]) {
      const total = Math.round((t + c) * 100) / 100;
      const first = Math.round((t * 0.37 + 0.1) * 100) / 100;
      if (first >= total) continue;
      const after = paymentResult({ totalAmount: total, paidAmount: 0 }, first);
      const rec = { totalAmount: total, ...after };
      const shown = amountOwed(rec);
      assert.equal(isValidPayment(rec, shown), true, `${total} - ${first}: shown ${shown} refused`);
      assert.equal(paymentResult(rec, shown).status, 'paid', `${total} - ${first}: not closed`);
    }
  }
});

test('zero, negative, too much and not-a-number are refused', () => {
  const r = { totalAmount: 360, paidAmount: 0, remainingAmount: 360 };
  for (const bad of [0, -50, 360.01, 9999, NaN, Infinity]) assert.equal(isValidPayment(r, bad), false, String(bad));
  assert.deepEqual(paymentResult(r, 100), { paidAmount: 100, remainingAmount: 260, status: 'partial' });
});
