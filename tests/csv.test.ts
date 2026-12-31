import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, unguardCsvText } from '../src/lib/csv';

test('text that a spreadsheet would run as a formula is written as plain text', () => {
  for (const name of ['=HYPERLINK("http://x","click")', '+1+2', '@SUM(A1)', '-cmd', '\t=1']) {
    const cell = csvCell(name);
    assert.ok(cell.startsWith(`"'`), cell);
  }
  assert.equal(csvCell('=1+1'), `"'=1+1"`);
});

test('ordinary values, numbers and negative numbers are unchanged; empty stays empty', () => {
  assert.equal(csvCell('Teff 5kg'), '"Teff 5kg"');
  assert.equal(csvCell('ጤፍ "ነጭ"'), '"ጤፍ ""ነጭ"""');
  assert.equal(csvCell(-5), '"-5"');
  assert.equal(csvCell('-5'), '"-5"');
  assert.equal(csvCell('-0.5'), '"-0.5"');
  assert.equal(csvCell(0), '"0"');
  assert.equal(csvCell(undefined), '""');
  assert.equal(csvCell(null), '""');
});

test('importing a Terit export gives back the original text', () => {
  for (const text of ['=SUM(A1)', '+251911', '@home', 'plain', "it's", "'quoted"]) {
    const cell = csvCell(text);
    const inner = cell.slice(1, -1).replace(/""/g, '"');
    assert.equal(unguardCsvText(inner), text);
  }
});
