/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

export enum TrackingStatus {
  PENDING_CONFIRMATION = 'pending_confirmation',
  AWAITING_APPROVAL = 'awaiting_approval',
  AWAITING_PAYMENT = 'awaiting_payment',
  PAYMENT_VERIFICATION = 'payment_verification',
  PROCESSING = 'processing',
  SHIPPED = 'shipped',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
}

export const statusLabels: Record<TrackingStatus, string> = {
  [TrackingStatus.PENDING_CONFIRMATION]: 'Menunggu Konfirmasi Admin',
  [TrackingStatus.AWAITING_APPROVAL]: 'Menunggu Persetujuan Penawaran',
  [TrackingStatus.AWAITING_PAYMENT]: 'Menunggu Pembayaran',
  [TrackingStatus.PAYMENT_VERIFICATION]: 'Verifikasi Pembayaran',
  [TrackingStatus.PROCESSING]: 'Sedang Diproses',
  [TrackingStatus.SHIPPED]: 'Sedang Dikirim',
  [TrackingStatus.COMPLETED]: 'Pesanan Selesai / Diterima',
  [TrackingStatus.CANCELLED]: 'Dibatalkan',
};

export type CategoryType = 'Stanley' | 'Gift Set' | 'Limited Edition' | 'Tumbler Accessories';

export const categoryLabels: Record<CategoryType, string> = {
  'Stanley': 'Stanley',
  'Gift Set': 'Paket Hadiah (Gift Set)',
  'Limited Edition': 'Edisi Terbatas (Limited)',
  'Tumbler Accessories': 'Aksesoris Tumbler',
};

export interface Product {
  id: string;
  name: string;
  category: CategoryType;
  description: string;
  price: number;
  stock: number;
  image: string;
}

export interface Order {
  id: string;
  order_code: string;
  customer_name: string;
  whatsapp: string;
  product_id?: string; // helper to map to actual product if needed
  product: string; // product name
  quantity: number;
  estimated_unit_price?: number;
  estimated_total?: number;
  notes: string;
  total_price: number;
  final_total?: number | null;
  current_offer_id?: string | null;
  current_offer?: OrderOffer | null;
  order_items?: OrderItem[];
  payment_records?: PaymentRecord[];
  payment_status?: 'not_submitted' | 'submitted' | 'rejected' | 'verified';
  payment_rejection_reason?: string | null;
  status: TrackingStatus;
  legacy_status?: string | null;
  created_at: string;
  payment_receipt?: string;
  resi_number?: string;
  admin_notes?: string;
  is_deleted?: boolean;
  customer_email?: string;
  notifications_log?: string[];
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id?: string | null;
  product_name_snapshot: string;
  product_category_snapshot?: string | null;
  product_image_snapshot?: string | null;
  estimated_unit_price: number;
  requested_quantity: number;
}

export interface OrderOffer {
  id: string;
  order_id: string;
  version: number;
  quantity: number;
  actual_unit_price: number;
  jastip_fee: number;
  additional_fee: number;
  final_total: number;
  notes: string;
  status: 'pending' | 'accepted' | 'declined' | 'superseded';
  created_at: string;
  responded_at?: string | null;
}

export interface PaymentRecord {
  id: string;
  order_id: string;
  amount: number;
  status: 'submitted' | 'verified' | 'rejected';
  rejection_reason?: string | null;
  created_at: string;
  verified_at?: string | null;
}

export interface TrackingHistory {
  id: string;
  order_id: string;
  status: TrackingStatus;
  updated_at: string;
}

export interface Testimonial {
  id: string;
  customer_name: string;
  review: string;
  rating: number;
  image: string;
}

export interface Admin {
  id: string;
  username: string;
  password_hash: string;
}

export interface SalesStat {
  totalOrders: number;
  totalRevenue: number;
  monthlyOrders: { month: string; ordersCount: number; revenue: number }[];
  categoryDistribution: { category: string; count: number }[];
  popularProducts: { name: string; salesCount: number; revenue: number }[];
  currentMonthRevenue: number;
  previousMonthRevenue: number;
  currentMonthOrders: number;
  previousMonthOrders: number;
  ordersByStatus: Record<TrackingStatus, number>;
  dailyOrders30d: { date: string; ordersCount: number; revenue: number }[];
}
