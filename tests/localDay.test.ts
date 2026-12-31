import test from 'node:test';
import assert from 'node:assert/strict';
import { localIsoDay } from '../src/lib/localDay';
import { defaultDueDate, getBusinessProfile } from '../src/data/businessProfiles';
import { isOverdue } from '../src/lib/creditRecords';

process.env.TZ = 'Africa/Addis_Ababa'; // UTC+3, no daylight saving

test('a sale at 01:30 in Addis is dated today, not yesterday (UTC)', () => {
  const at = new Date('2026-12-31T01:30:00+03:00'); // still 30 Dec in UTC
  assert.equal(at.toISOString().slice(0, 10), '2026-12-30');
  assert.equal(localIsoDay(at), '2026-12-31');
});

test('the default due date counts whole local days from the day of the sale', () => {
  const profile = getBusinessProfile('shop');
  const at = new Date('2026-12-31T01:30:00+03:00');
  const due = defaultDueDate(profile, at);
  const expected = new Date(2026, 11, 31 + profile.credit.termDays);
  assert.equal(due, localIsoDay(expected));
  // Not overdue on its due day, overdue the day after.
  const rec = { remainingAmount: 10, dueDate: due } as any;
  assert.equal(isOverdue(rec, new Date(expected.getFullYear(), expected.getMonth(), expected.getDate(), 20)), false);
  assert.equal(isOverdue(rec, new Date(expected.getFullYear(), expected.getMonth(), expected.getDate() + 1, 9)), true);
});
