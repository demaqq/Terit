// Run with: npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { profileFieldsToSend, remoteProfileChanges } from '../src/lib/profileSync.ts';

test('an edit sends only the fields it changed, never fridge readings or undefined', () => {
  const sent = profileFieldsToSend({ phone: '0911000000', taxId: undefined, fridgeReadings: [{ fridge: 'vaccine', tempC: 5, at: 'x' }] } as Record<string, unknown>);
  assert.deepEqual(sent, { phone: '0911000000' });
});

test("an older copy on phone A cannot undo phone B's edit", () => {
  // Phone A loaded { phone: 1, tin: 'old' }; phone B changes tin; phone A then edits the phone number.
  const sentByA = profileFieldsToSend({ phone: '2' });
  assert.equal('tin' in sentByA, false);
});

test('the first live snapshot changes nothing; later ones apply only what changed', () => {
  const signInRead = { companyName: 'Selam Suq', contactName: '', phone: '1' };
  assert.deepEqual(remoteProfileChanges(null, signInRead), {});
  assert.deepEqual(remoteProfileChanges(signInRead, signInRead), {});
  assert.deepEqual(remoteProfileChanges(signInRead, { ...signInRead, phone: '2' }), { phone: '2' });
  assert.deepEqual(
    remoteProfileChanges(signInRead, { ...signInRead, fridgeReadings: [{ fridge: 'vaccine', tempC: 5, at: 'x' }] }),
    {}
  );
});

test('a field cleared on another device is applied', () => {
  assert.deepEqual(remoteProfileChanges({ note: 'a' }, { note: '' }), { note: '' });
});
