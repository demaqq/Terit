// Firestore rules for the cloud copies of sales, debts, expenses and staff, against the emulator.
// Run: firebase emulators:exec --only firestore --project demo-terit "node --test .github/app-test/rules/"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { initializeTestEnvironment, assertSucceeds, assertFails } from '@firebase/rules-unit-testing';
import { doc, setDoc, getDoc, deleteDoc, updateDoc, getDocs, collection, query, where } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-terit',
    firestore: { rules: readFileSync('firestore.rules', 'utf8'), host: '127.0.0.1', port: 8080 },
  });
});
after(async () => env && (await env.cleanup()));

const owner = () => env.authenticatedContext('tigist', { email: 't@example.com', email_verified: true }).firestore();
const other = () => env.authenticatedContext('eve', { email: 'e@example.com', email_verified: true }).firestore();
const rec = (uid, recordId, data) => ({ userId: uid, businessType: 'shop', recordId, data, updatedAt: '2026-12-31T06:00:00.000Z' });
const sale = { id: 's1', receiptNo: 'S-1', createdAt: '2026-12-31', payment: 'cash', lines: [], total: 360, cost: 300 };
const debt = { id: 'c1', createdAt: '2026-12-31', totalAmount: 260, paidAmount: 0, remainingAmount: 260 };

test('owner records a sale; it can never be changed or deleted', async () => {
  const db = owner();
  const ref = doc(db, 'sales_records', 'tigist_shop_s1');
  await assertSucceeds(setDoc(ref, rec('tigist', 's1', sale)));
  await assertSucceeds(setDoc(ref, rec('tigist', 's1', sale))); // the same again is fine
  await assertFails(setDoc(ref, rec('tigist', 's1', { ...sale, total: 1 })));
  await assertFails(deleteDoc(ref));
});

test('another account cannot read or write the shop records', async () => {
  await assertFails(getDoc(doc(other(), 'sales_records', 'tigist_shop_s1')));
  await assertFails(getDocs(query(collection(other(), 'sales_records'), where('userId', '==', 'tigist'))));
  await assertFails(setDoc(doc(other(), 'sales_records', 'tigist_shop_s2'), rec('tigist', 's2', sale)));
  await assertFails(setDoc(doc(other(), 'sales_records', 'tigist_shop_s3'), rec('eve', 's3', sale)));
  await assertSucceeds(getDocs(query(collection(owner(), 'sales_records'), where('userId', '==', 'tigist'))));
});

test('a debt can be paid down but not deleted or have its total changed', async () => {
  const db = owner();
  const ref = doc(db, 'credit_records', 'tigist_shop_c1');
  await assertSucceeds(setDoc(ref, rec('tigist', 'c1', debt)));
  await assertSucceeds(setDoc(ref, rec('tigist', 'c1', { ...debt, paidAmount: 100, remainingAmount: 160 })));
  await assertFails(setDoc(ref, rec('tigist', 'c1', { ...debt, totalAmount: 10 })));
  await assertFails(setDoc(ref, rec('tigist', 'c1', { ...debt, remainingAmount: -5 })));
  await assertFails(deleteDoc(ref));
});

test('an older debt saved without a date can still be paid down', async () => {
  const db = owner();
  const ref = doc(db, 'credit_records', 'tigist_shop_c2');
  const { createdAt, ...old } = { ...debt, id: 'c2' };
  await assertSucceeds(setDoc(ref, rec('tigist', 'c2', old)));
  await assertSucceeds(setDoc(ref, rec('tigist', 'c2', { ...old, paidAmount: 60, remainingAmount: 200 })));
  await assertFails(setDoc(ref, rec('tigist', 'c2', { ...old, createdAt: '2020-01-01' })));
});

test('expenses and staff can be changed and deleted by the owner', async () => {
  const db = owner();
  const e = doc(db, 'expenses', 'tigist_shop_e1');
  await assertSucceeds(setDoc(e, rec('tigist', 'e1', { id: 'e1', date: '2026-12-31', amount: 50 })));
  await assertFails(setDoc(e, rec('tigist', 'e1', { id: 'e1', date: '2026-12-31', amount: -1 })));
  await assertSucceeds(deleteDoc(e));
  const s = doc(db, 'staff_members', 'tigist_shop_st1');
  await assertSucceeds(setDoc(s, rec('tigist', 'st1', { id: 'st1', name: 'Dawit', pinHash: 'ab' })));
  await assertSucceeds(deleteDoc(s));
});

test('records must have the expected shape', async () => {
  const db = owner();
  await assertFails(setDoc(doc(db, 'sales_records', 'tigist_shop_s9'), { ...rec('tigist', 's9', sale), extra: 1 }));
  await assertFails(setDoc(doc(db, 'sales_records', 'tigist_shop_s9'), { ...rec('tigist', 's9', sale), businessType: 'casino' }));
  await assertFails(setDoc(doc(db, 'sales_records', 'other_shop_s9'), rec('tigist', 's9', sale)));
  const unverified = env.authenticatedContext('tigist', { email: 't@example.com', email_verified: false }).firestore();
  await assertFails(setDoc(doc(unverified, 'expenses', 'tigist_shop_e2'), rec('tigist', 'e2', { id: 'e2', amount: 1 })));
});
