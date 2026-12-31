import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeRecords, cloudDocId, toCloudData, isSample } from '../src/lib/cloudRecordsCore.ts';

const sale = (id: string, createdAt: string) => ({ id, receiptNo: id, createdAt, payment: 'cash', lines: [], total: 1, cost: 0 });

test('a record only this device has is kept and uploaded', () => {
  const { merged, upload } = mergeRecords('sales', [sale('a', '2026-12-30')], new Map(), new Set(), true);
  assert.deepEqual(merged.map((r) => r.id), ['a']);
  assert.deepEqual(upload.map((r) => r.id), ['a']);
});

test('records from another device appear, newest first', () => {
  const cloud = new Map([['b', sale('b', '2026-12-31')]]);
  const { merged, upload } = mergeRecords('sales', [sale('a', '2026-12-30')], cloud, new Set(['b']), true);
  assert.deepEqual(merged.map((r) => r.id), ['b', 'a']);
  assert.deepEqual(upload.map((r) => r.id), ['a']);
});

test('an expense deleted on another device goes away here, but only on a server answer', () => {
  const exp = { id: 'e1', date: '2026-12-30', category: 'rent', amount: 5, payment: 'cash' };
  const fromServer = mergeRecords('expenses', [exp], new Map(), new Set(['e1']), true);
  assert.equal(fromServer.merged.length, 0);
  const fromCache = mergeRecords('expenses', [exp], new Map(), new Set(['e1']), false);
  assert.equal(fromCache.merged.length, 1);
  assert.equal(fromCache.upload.length, 0);
});

test('a debt is never dropped, even if the cloud no longer lists it', () => {
  const debt = { id: 'cr1', createdAt: '2026-12-30', totalAmount: 260, paidAmount: 0, remainingAmount: 260 };
  const { merged, upload } = mergeRecords('credit', [debt], new Map(), new Set(['cr1']), true);
  assert.equal(merged.length, 1);
  assert.equal(upload.length, 1);
});

test('the cloud copy of a debt wins, unless it was paid here before the cloud answered', () => {
  const here = { id: 'cr1', createdAt: '2026-12-30', totalAmount: 260, paidAmount: 100, remainingAmount: 160 };
  const there = { ...here, paidAmount: 0, remainingAmount: 260 };
  const cloud = new Map([['cr1', there]]);
  assert.equal(mergeRecords('credit', [here], cloud, new Set(['cr1']), true).merged[0].remainingAmount, 260);
  const r = mergeRecords('credit', [here], cloud, new Set(['cr1']), true, new Set(['cr1']));
  assert.equal(r.merged[0].remainingAmount, 160);
  assert.equal(r.upload.length, 1);
});

test('an expense photo stays on this device', () => {
  const exp = { id: 'e1', date: '2026-12-30', amount: 5, receiptPhoto: 'data:image/jpeg;base64,xx' };
  assert.equal('receiptPhoto' in toCloudData('expenses', exp), false);
  const cloud = new Map([['e1', { id: 'e1', date: '2026-12-30', amount: 5 }]]);
  assert.equal(mergeRecords('expenses', [exp], cloud, new Set(['e1']), true).merged[0].receiptPhoto, exp.receiptPhoto);
});

test('document ids start with the account and use only safe characters', () => {
  const id = cloudDocId('uid123', 'shop', 'S-261230/07244 x');
  assert.match(id, /^uid123_shop_[A-Za-z0-9_-]+$/);
});

test('made-up debts and staff from older versions are never synced', () => {
  assert.equal(isSample('credit', { id: 'cr-ph-1', invoiceNumber: 'INV-PH-2026-081' }), true);
  assert.equal(isSample('credit', { id: 'cr-171', invoiceNumber: 'INV-1' }), false);
  assert.equal(isSample('sales', { id: 'cr-ph-1', invoiceNumber: 'INV-PH-2026-081' }), false);
});
