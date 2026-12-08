export const ORDER_STATUSES = [
  'pending_confirmation',
  'awaiting_approval',
  'awaiting_payment',
  'payment_verification',
  'processing',
  'shipped',
  'completed',
  'cancelled'
] as const;

export type OrderStatus = typeof ORDER_STATUSES[number];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  pending_confirmation: 'Menunggu Konfirmasi Admin',
  awaiting_approval: 'Menunggu Persetujuan Penawaran',
  awaiting_payment: 'Menunggu Pembayaran',
  payment_verification: 'Verifikasi Pembayaran',
  processing: 'Sedang Diproses',
  shipped: 'Sedang Dikirim',
  completed: 'Selesai',
  cancelled: 'Dibatalkan'
};

const ADMIN_TRANSITIONS: Record<OrderStatus, readonly OrderStatus[]> = {
  pending_confirmation: ['pending_confirmation', 'cancelled'],
  awaiting_approval: ['awaiting_approval', 'cancelled'],
  awaiting_payment: ['awaiting_payment', 'cancelled'],
  payment_verification: ['payment_verification'],
  processing: ['processing', 'shipped'],
  shipped: ['shipped', 'completed'],
  completed: ['completed'],
  cancelled: ['cancelled']
};

export function isOrderStatus(value: unknown): value is OrderStatus {
  return typeof value === 'string' && (ORDER_STATUSES as readonly string[]).includes(value);
}

export function canAdminTransition(from: OrderStatus, to: OrderStatus): boolean {
  return ADMIN_TRANSITIONS[from].includes(to);
}

export function calculateOfferTotal(input: {
  unitPrice: number;
  quantity: number;
  jastipFee: number;
  additionalFee: number;
}): number {
  const values = [input.unitPrice, input.quantity, input.jastipFee, input.additionalFee];
  if (!values.every(Number.isSafeInteger) || input.unitPrice < 0 || input.quantity < 1 ||
      input.jastipFee < 0 || input.additionalFee < 0) {
    throw new Error('Nilai penawaran harus berupa bilangan bulat positif yang valid.');
  }
  const total = input.unitPrice * input.quantity + input.jastipFee + input.additionalFee;
  if (!Number.isSafeInteger(total)) throw new Error('Total penawaran melebihi batas yang didukung.');
  return total;
}
