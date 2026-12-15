import test from 'node:test';
import assert from 'node:assert/strict';
import {stockCode, qrChangePackCode} from '../src/stock-codes.js';

test('each product and physical card variant has its own stable stock code', () => {
  const ids = ['google', 'instagram', 'whatsapp', 'ilan', 'web', 'iban', 'menu'];
  const codes = ids.flatMap(id => ['nfc', 'hybrid', 'qr'].map(method => stockCode(id, method)));
  assert.equal(new Set(codes).size, 21);
  assert.equal(stockCode('google', 'nfc'), 'NFH-GOO-NFC');
  assert.equal(stockCode('google', 'hybrid'), 'NFH-GOO-QRNFC');
  assert.equal(stockCode('google', 'qr'), 'NFH-GOO-QR');
  assert.equal(stockCode('unknown', 'nfc'), null);
  assert.equal(stockCode('google', 'unknown'), null);
  assert.ok(!codes.includes(qrChangePackCode));
});
