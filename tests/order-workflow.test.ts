import assert from 'node:assert/strict';
import test from 'node:test';
import { canAdminTransition, calculateOfferTotal, ORDER_STATUSES } from '../shared/order-workflow.js';

test('order workflow exposes the complete canonical lifecycle', () => {
  assert.deepEqual(ORDER_STATUSES, [
    'pending_confirmation', 'awaiting_approval', 'awaiting_payment',
    'payment_verification', 'processing', 'shipped', 'completed', 'cancelled'
  ]);
});

test('admin transitions do not bypass customer approval or payment verification', () => {
  assert.equal(canAdminTransition('pending_confirmation', 'awaiting_payment'), false);
  assert.equal(canAdminTransition('awaiting_approval', 'awaiting_payment'), false);
  assert.equal(canAdminTransition('payment_verification', 'processing'), false);
  assert.equal(canAdminTransition('processing', 'shipped'), true);
  assert.equal(canAdminTransition('shipped', 'completed'), true);
  assert.equal(canAdminTransition('completed', 'processing'), false);
});

test('offer totals are calculated from validated server values', () => {
  assert.equal(calculateOfferTotal({ unitPrice: 100_000, quantity: 2, jastipFee: 15_000, additionalFee: 5_000 }), 220_000);
  assert.throws(() => calculateOfferTotal({ unitPrice: 10, quantity: 0, jastipFee: 0, additionalFee: 0 }));
  assert.throws(() => calculateOfferTotal({ unitPrice: 10.5, quantity: 1, jastipFee: 0, additionalFee: 0 }));
});
