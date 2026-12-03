import assert from 'node:assert/strict';
import test from 'node:test';
import {
  createTrackingToken,
  hashTrackingToken,
  toPublicOrder,
  validateReceiptBuffer,
  verifyTrackingToken
} from '../server-lib/order-security.js';

test('tracking tokens are random bearer credentials verified by their hash', () => {
  const customerToken = createTrackingToken();
  const anotherCustomerToken = createTrackingToken();
  const tokenHash = hashTrackingToken(customerToken);

  assert.notEqual(customerToken, anotherCustomerToken);
  assert.equal(verifyTrackingToken(customerToken, tokenHash), true);
  assert.equal(verifyTrackingToken(anotherCustomerToken, tokenHash), false);
  assert.equal(verifyTrackingToken(`${customerToken}x`, tokenHash), false);
  assert.equal(verifyTrackingToken(customerToken, 'not-a-hash'), false);
});

test('public order data excludes customer and administrator fields', () => {
  const publicOrder = toPublicOrder({
    id: 'order-1',
    order_code: 'BYDSI-0001',
    product: 'Tumbler',
    quantity: 1,
    total_price: 100,
    status: 'Waiting for Payment',
    created_at: '2025-01-01T00:00:00.000Z',
    resi_number: '',
    payment_receipt_path: 'receipts/private.jpg',
    customer_name: 'Private Customer',
    whatsapp: '628123456789',
    notes: 'Private note',
    admin_notes: 'Internal note',
    tracking_token_hash: 'secret'
  });

  assert.equal('customer_name' in publicOrder, false);
  assert.equal('whatsapp' in publicOrder, false);
  assert.equal('notes' in publicOrder, false);
  assert.equal('admin_notes' in publicOrder, false);
  assert.equal('payment_receipt_path' in publicOrder, false);
  assert.equal('tracking_token_hash' in publicOrder, false);
  assert.equal(publicOrder.has_payment_receipt, true);
});

test('receipt validation rejects MIME/signature mismatches and oversized uploads', () => {
  const tinyPng = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==',
    'base64'
  );
  const fakeJpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0xff, 0xd9]);
  const corruptPng = Buffer.from(tinyPng);
  corruptPng[51] ^= 0xff;

  assert.doesNotThrow(() => validateReceiptBuffer(tinyPng, 'image/png'));
  assert.throws(() => validateReceiptBuffer(fakeJpeg, 'image/jpeg'), /Isi file tidak sesuai/);
  assert.throws(() => validateReceiptBuffer(tinyPng, 'image/jpeg'), /Isi file tidak sesuai/);
  assert.throws(() => validateReceiptBuffer(corruptPng, 'image/png'), /Isi file tidak sesuai/);
  assert.throws(
    () => validateReceiptBuffer(Buffer.alloc(4 * 1024 * 1024 + 1), 'image/jpeg'),
    /maksimal 4 MB/
  );
});
