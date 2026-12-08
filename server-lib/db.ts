/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';

// Load environmental configuration (.env file)
dotenv.config();

// 1. Initialize Supabase if credentials are provided in env (such as on Vercel)
let rawSupabaseUrl = (process.env.SUPABASE_URL || '').trim();
if (rawSupabaseUrl.endsWith('/rest/v1')) {
  rawSupabaseUrl = rawSupabaseUrl.slice(0, -8);
} else if (rawSupabaseUrl.endsWith('/rest/v1/')) {
  rawSupabaseUrl = rawSupabaseUrl.slice(0, -9);
}
const supabaseUrl = rawSupabaseUrl;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_SERVICE_KEY || '';
const supabaseConfigured = Boolean(supabaseUrl || supabaseKey);

const supabaseConfigurationError = supabaseUrl && !supabaseKey
  ? 'SUPABASE_URL is configured, but SUPABASE_SERVICE_ROLE_KEY is missing.'
  : supabaseConfigured && (
  !supabaseUrl.startsWith('https://') ||
  supabaseUrl.includes('xxxxxx') ||
  supabaseUrl.includes('placeholder')
  )
    ? 'Supabase configuration is invalid.'
    : null;

if (supabaseConfigurationError) {
  console.error(`[DSI Database] ${supabaseConfigurationError} Refusing to use another database or in-memory storage.`);
}

export const hasSupabaseConfig = !!(
  supabaseUrl &&
  supabaseKey &&
  supabaseUrl.startsWith('https://') &&
  !supabaseUrl.includes('xxxxxx') &&
  !supabaseUrl.includes('placeholder')
);
export let isSupabaseEnabled = false;
export let supabase: any = null;

if (hasSupabaseConfig) {
  try {
    supabase = createClient(supabaseUrl, supabaseKey, {
      auth: {
        persistSession: false
      }
    });
    isSupabaseEnabled = true;
    console.log('[DSI Database] Supabase Cloud Engine activated successfully! 🟢⚡');
  } catch (err: any) {
    console.error('[DSI Database] Failed to initialize Supabase Engine:', err.message || err);
    isSupabaseEnabled = false;
  }
}

function assertPersistentDatabase(): void {
  if (!hasSupabaseConfig || !isSupabaseEnabled || !supabase) {
    throw new Error('Supabase database is not configured or unavailable; the operation was not accepted.');
  }
}

export async function incrementSharedRateLimit(keyHash: string, windowMs: number): Promise<{ totalHits: number; resetTime: Date }> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase.rpc('increment_rate_limit', {
      p_key_hash: keyHash,
      p_window_ms: windowMs
    });
    if (error) throw new Error(`Supabase shared rate limit failed: ${error.message}`);
    const result = Array.isArray(data) ? data[0] : data;
    if (!result) throw new Error('Supabase shared rate limit returned no counter.');
    return { totalHits: Number(result.total_hits), resetTime: new Date(result.reset_at) };
  }

  throw new Error('No persistent database is configured for shared rate limiting.');
}

export async function decrementSharedRateLimit(keyHash: string): Promise<void> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { error } = await supabase.rpc('decrement_rate_limit', { p_key_hash: keyHash });
    if (error) throw new Error(`Supabase shared rate limit decrement failed: ${error.message}`);
    return;
  }

  throw new Error('No persistent database is configured for shared rate limiting.');
}

export async function resetSharedRateLimit(keyHash: string): Promise<void> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { error } = await supabase.rpc('reset_rate_limit', { p_key_hash: keyHash });
    if (error) throw new Error(`Supabase shared rate limit reset failed: ${error.message}`);
    return;
  }

  throw new Error('No persistent database is configured for shared rate limiting.');
}

// Helper to execute any promise with a maximum timeout (e.g. 2500ms)
export function withTimeout<T>(promise: Promise<T>, timeoutMs = 2500): Promise<T> {
  let timeoutId: any;
  let finished = false;

  const timeoutPromise = new Promise<T>((_, reject) => {
    timeoutId = setTimeout(() => {
      if (!finished) {
        finished = true;
        reject(new Error(`Database operation timed out after ${timeoutMs}ms`));
      }
    }, timeoutMs);
  });

  const wrappedPromise = new Promise<T>((resolve, reject) => {
    promise
      .then((res) => {
        if (!finished) {
          finished = true;
          clearTimeout(timeoutId);
          resolve(res);
        }
      })
      .catch((err) => {
        if (!finished) {
          finished = true;
          clearTimeout(timeoutId);
          reject(err);
        } else {
          // Prevent unhandled rejection by logging or ignoring the late failure
          console.warn('[DSI Database - Timeout Safeguard] Swallowed late database rejection:', err.message || err);
        }
      });
  });

  return Promise.race([wrappedPromise, timeoutPromise]);
}

/**
 * ADMINS ENDPOINTS
 */
export async function getAdminByUsername(username: string): Promise<any> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = (await withTimeout(
        supabase
          .from('admins')
          .select('*'),
        2500
      )) as any;

      if (error) throw error;
      const matched = data?.find((a: any) => a.username && a.username.toLowerCase() === username.trim().toLowerCase());
      return matched || null;
    } catch (err: any) {
      console.error('[DSI Database - Supabase] getAdminByUsername error:', err.message || err);
      throw new Error(`Supabase admin lookup failed: ${err.message || err}`);
    }
  }
  throw new Error('No persistent database is configured for administrator authentication.');
}

/**
 * Updates an administrator password in the configured primary database.
 */
export async function updateAdminPasswordHash(adminId: string, newHash: string): Promise<boolean> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    try {
      const { error } = await supabase
        .from('admins')
        .update({ password_hash: newHash })
        .eq('id', adminId);
      if (error) throw error;
      console.log(`[DSI Database - Supabase] Updated password_hash for admin ${adminId} successfully.`);
    } catch (err: any) {
      throw new Error(`Supabase admin password update failed: ${err.message || err}`);
    }
    return true;
  }



  throw new Error('No persistent database is configured for administrator password updates.');
}

/**
 * PRODUCTS ENDPOINTS
 */
export function applyProductsFiltersAndSorting(
  productsList: any[],
  search?: string,
  minPrice?: number,
  maxPrice?: number,
  inStockOnly?: boolean,
  sortBy?: string
): any[] {
  let result = [...productsList];

  // Search filter
  if (search && search.trim() !== '') {
    const term = search.toLowerCase().trim();
    result = result.filter(p =>
      (p.name && p.name.toLowerCase().includes(term)) ||
      (p.description && p.description.toLowerCase().includes(term))
    );
  }

  // Min Price filter
  if (minPrice !== undefined && minPrice !== null && !isNaN(minPrice)) {
    result = result.filter(p => Number(p.price) >= minPrice);
  }

  // Max Price filter
  if (maxPrice !== undefined && maxPrice !== null && !isNaN(maxPrice)) {
    result = result.filter(p => Number(p.price) <= maxPrice);
  }

  // In Stock Only filter
  if (inStockOnly === true) {
    result = result.filter(p => Number(p.stock) > 0);
  }

  // Sort By
  if (sortBy) {
    if (sortBy === 'price-asc') {
      result.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (sortBy === 'price-desc') {
      result.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (sortBy === 'name-asc') {
      result.sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    } else if (sortBy === 'newest') {
      // Sort by numeric ID timestamp/index desc, falling back to string comparison
      result.sort((a, b) => {
        const numA = parseInt((a.id || '').replace(/\D+/g, ''), 10);
        const numB = parseInt((b.id || '').replace(/\D+/g, ''), 10);
        if (!Number.isNaN(numA) && !Number.isNaN(numB) && numA !== numB) {
          return numB - numA;
        }
        return (b.id || '').localeCompare(a.id || '');
      });
    }
  }

  return result;
}

export async function getProducts(
  category?: string,
  search?: string,
  minPrice?: number,
  maxPrice?: number,
  inStockOnly?: boolean,
  sortBy?: string
): Promise<any[]> {
  assertPersistentDatabase();

  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      let q = supabase.from('products').select('*');
      if (category && category !== 'All') {
        q = q.eq('category', category);
      }
      const { data, error } = (await withTimeout(q, 2500)) as any;
      if (error) throw error;

      const rawProducts = data || [];
      return applyProductsFiltersAndSorting(rawProducts, search, minPrice, maxPrice, inStockOnly, sortBy);
    } catch (err: any) {
      throw new Error(`Supabase product query failed: ${err.message || err}`);
    }
  }
  throw new Error('No persistent database is configured for product listing.');
}

export async function getProductById(id: string): Promise<any> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = await supabase
        .from('products')
        .select('*')
        .eq('id', id);
      if (error) throw error;
      return (data && data.length > 0) ? data[0] : null;
    } catch (err) {
      throw new Error(`Supabase product lookup failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for product lookup.');
}

export async function createProduct(p: { name: string; category: string; description: string; price: number; stock: number; image: string }): Promise<any> {
  assertPersistentDatabase();
  const id = 'prod-' + Date.now();
  const pData = {
    id,
    name: p.name,
    category: p.category,
    description: p.description || '',
    price: Number(p.price),
    stock: Number(p.stock),
    image: p.image
  };

  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { error } = await supabase.from('products').insert(pData);
      if (error) throw error;
      return pData;
    } catch (err) {
      throw new Error(`Supabase product creation failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for product creation.');
}

export async function updateProduct(id: string, p: { name: string; category: string; description: string; price: number; stock: number; image: string }): Promise<any> {
  assertPersistentDatabase();
  const updateData = {
    name: p.name,
    category: p.category,
    description: p.description || '',
    price: Number(p.price),
    stock: Number(p.stock),
    image: p.image
  };

  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { error } = await supabase.from('products').update(updateData).eq('id', id);
      if (error) throw error;
      return { id, ...updateData };
    } catch (err) {
      throw new Error(`Supabase product update failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for product updates.');
}

export async function deleteProduct(id: string): Promise<boolean> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { error } = await supabase.from('products').delete().eq('id', id);
      if (error) throw error;
    } catch (err) {
      throw new Error(`Supabase product deletion failed: ${(err as Error).message || err}`);
    }
    return true;
  }
  throw new Error('No persistent database is configured for product deletion.');
}

/**
 * ORDERS & TRACKING ENDPOINTS
 */
export async function getLatestOrderCode(): Promise<string | null> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('order_code')
        .order('created_at', { ascending: false })
        .limit(1);

      if (error) throw error;
      return (data && data.length > 0) ? data[0].order_code : null;
    } catch (err) {
      throw new Error(`Supabase latest order-code lookup failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for order-code lookup.');
}

export async function createOrder(o: {
  customer_name: string;
  whatsapp: string;
  customer_email?: string;
  product_id: string;
  quantity: number;
  notes: string;
  tracking_token_hash: string;
  created_at: string;
}): Promise<any> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = await supabase.rpc('create_order_atomic', {
        p_customer_name: o.customer_name,
        p_whatsapp: o.whatsapp,
        p_customer_email: o.customer_email || null,
        p_product_id: o.product_id,
        p_quantity: o.quantity,
        p_notes: o.notes,
        p_tracking_token_hash: o.tracking_token_hash,
        p_created_at: o.created_at
      });
      if (error) throw error;
      const createdOrder = Array.isArray(data) ? data[0] : data;
      if (!createdOrder) throw new Error('Atomic order creation returned no order.');
      return createdOrder;
    } catch (err: any) {
      throw new Error(`Supabase could not save the order transaction: ${err.message || err}`);
    }
  }



  throw new Error('No persistent database is configured; the order was not accepted.');
}

export async function createOrderOffer(input: {
  order_id: string;
  actual_unit_price: number;
  available_quantity: number;
  jastip_fee: number;
  additional_fee: number;
  notes: string;
}): Promise<any> {
  assertPersistentDatabase();
  const { data, error } = await supabase.rpc('admin_create_order_offer', {
    p_order_id: input.order_id,
    p_actual_unit_price: input.actual_unit_price,
    p_available_quantity: input.available_quantity,
    p_jastip_fee: input.jastip_fee,
    p_additional_fee: input.additional_fee,
    p_notes: input.notes,
    p_updated_at: new Date().toISOString()
  });
  if (error) throw new Error(`Supabase could not save the order offer: ${error.message}`);
  return data;
}

export async function respondToOrderOffer(input: {
  order_id: string;
  tracking_token_hash: string;
  offer_id: string;
  accept: boolean;
}): Promise<any> {
  assertPersistentDatabase();
  const { data, error } = await supabase.rpc('customer_respond_to_order_offer', {
    p_order_id: input.order_id,
    p_tracking_token_hash: input.tracking_token_hash,
    p_offer_id: input.offer_id,
    p_accept: input.accept,
    p_updated_at: new Date().toISOString()
  });
  if (error) throw new Error(`Supabase could not record the offer response: ${error.message}`);
  return data;
}

export async function cancelCustomerOrder(input: {
  order_id: string;
  tracking_token_hash: string;
  reason: string;
}): Promise<any> {
  assertPersistentDatabase();
  const { data, error } = await supabase.rpc('customer_cancel_order', {
    p_order_id: input.order_id,
    p_tracking_token_hash: input.tracking_token_hash,
    p_reason: input.reason,
    p_updated_at: new Date().toISOString()
  });
  if (error) throw new Error(`Supabase could not cancel the order: ${error.message}`);
  return data;
}

export async function submitOrderPayment(input: {
  order_id: string;
  tracking_token_hash: string;
  receipt_path: string;
}): Promise<any> {
  assertPersistentDatabase();
  const { data, error } = await supabase.rpc('submit_order_payment', {
    p_order_id: input.order_id,
    p_tracking_token_hash: input.tracking_token_hash,
    p_receipt_path: input.receipt_path,
    p_updated_at: new Date().toISOString()
  });
  if (error) throw new Error(`Supabase could not submit the payment: ${error.message}`);
  return data;
}

export async function verifyOrderPayment(input: {
  order_id: string;
  approve: boolean;
  note: string;
}): Promise<any> {
  assertPersistentDatabase();
  const { data, error } = await supabase.rpc('admin_verify_order_payment', {
    p_order_id: input.order_id,
    p_approve: input.approve,
    p_note: input.note,
    p_updated_at: new Date().toISOString()
  });
  if (error) throw new Error(`Supabase could not verify the payment: ${error.message}`);
  return data;
}

async function attachOrderDetails(orders: any[]): Promise<any[]> {
  if (!orders.length) return orders;
  const ids = orders.map((order) => order.id);
  const [itemsResult, offersResult, paymentsResult] = await Promise.all([
    supabase.from('order_items').select('*').in('order_id', ids),
    supabase.from('order_offers').select('*').in('order_id', ids).order('version', { ascending: true }),
    supabase.from('payment_records').select('*').in('order_id', ids).order('created_at', { ascending: true })
  ]);
  for (const result of [itemsResult, offersResult, paymentsResult]) {
    if (result.error) throw new Error(`Supabase order detail lookup failed: ${result.error.message}`);
  }
  const itemsByOrder = new Map<string, any[]>();
  const offersByOrder = new Map<string, any[]>();
  const paymentsByOrder = new Map<string, any[]>();
  for (const item of itemsResult.data || []) itemsByOrder.set(item.order_id, [...(itemsByOrder.get(item.order_id) || []), item]);
  for (const offer of offersResult.data || []) offersByOrder.set(offer.order_id, [...(offersByOrder.get(offer.order_id) || []), offer]);
  for (const payment of paymentsResult.data || []) paymentsByOrder.set(payment.order_id, [...(paymentsByOrder.get(payment.order_id) || []), payment]);
  return orders.map((order) => {
    const orderOffers = offersByOrder.get(order.id) || [];
    return {
      ...order,
      order_items: itemsByOrder.get(order.id) || [],
      order_offers: orderOffers,
      current_offer: orderOffers.find((offer) => offer.id === order.current_offer_id) || null,
      payment_records: paymentsByOrder.get(order.id) || []
    };
  });
}

export async function decrementProductStock(productId: string, quantity: number): Promise<void> {
  throw new Error('Stock must be reserved atomically while creating an order; standalone decrement is disabled.');
}

export async function createTrackingHistory(h: { id: string; order_id: string; status: string; updated_at: string }): Promise<any> {
  throw new Error('Tracking history must be created with its order/status transaction; standalone writes are disabled.');
}

export async function getAllOrders(): Promise<any[]> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      return attachOrderDetails(data || []);
    } catch (err) {
      throw new Error(`Supabase order listing failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for order listing.');
}

export async function getOrderByCode(code: string): Promise<any> {
  assertPersistentDatabase();
  const cleanCode = code.toUpperCase().trim();

  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .ilike('order_code', cleanCode);

      if (error) throw error;
      const order = (data && data.length > 0) ? data[0] : null;
      if (order && order.is_deleted) return null;
      return order ? (await attachOrderDetails([order]))[0] : null;
    } catch (err) {
      throw new Error(`Supabase order lookup failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for order lookup.');
}

export async function getOrderByTrackingToken(trackingTokenHash: string): Promise<any> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .eq('tracking_token_hash', trackingTokenHash)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error) throw new Error(`Supabase tracking lookup failed: ${error.message}`);
    return data ? (await attachOrderDetails([data]))[0] : null;
    return data || null;
  }

  throw new Error('No persistent database is configured for order tracking.');
}

export async function setOrderTrackingTokenHash(id: string, trackingTokenHash: string): Promise<boolean> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase
      .from('orders')
      .update({ tracking_token_hash: trackingTokenHash })
      .eq('id', id)
      .eq('is_deleted', false)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(`Supabase tracking token update failed: ${error.message}`);
    return Boolean(data);
  }

  throw new Error('No persistent database is configured for tracking-token migration.');
}

export async function getOrderById(id: string): Promise<any> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = await supabase
        .from('orders')
        .select('*')
        .eq('id', id);
      if (error) throw error;
      return (data && data.length > 0) ? (await attachOrderDetails([data[0]]))[0] : null;
    } catch (err) {
      throw new Error(`Supabase order lookup failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for order lookup.');
}

export async function getTrackingHistoryForOrder(orderId: string): Promise<any[]> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = await supabase
        .from('tracking_history')
        .select('*')
        .eq('order_id', orderId)
        .order('updated_at', { ascending: true });

      if (error) throw error;
      return data || [];
    } catch (err) {
      throw new Error(`Supabase tracking history query failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for tracking history.');
}

export async function updateOrderStatus(id: string, status: string, resi: string, notes: string, cancelReason = ''): Promise<any> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase.rpc('admin_update_order_status', {
      p_order_id: id,
      p_status: status,
      p_resi_number: resi,
      p_admin_notes: notes,
      p_cancel_reason: cancelReason,
      p_updated_at: new Date().toISOString()
    });
    if (error) throw new Error(`Supabase status update failed: ${error.message}`);
    return data;
  }

  throw new Error('No persistent database is configured for order status updates.');
}

export async function countTrackingHistory(orderId: string, status: string): Promise<number> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    const { count, error } = await supabase
      .from('tracking_history')
      .select('*', { count: 'exact', head: true })
      .eq('order_id', orderId)
      .eq('status', status);
    if (error) throw new Error(`Supabase tracking history count failed: ${error.message}`);
    return count || 0;
  }
  throw new Error('No persistent database is configured for tracking history.');
}

export async function updateOrderPaymentReceipt(id: string, paymentReceiptPath: string): Promise<any> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase
      .from('orders')
      .update({ payment_receipt_path: paymentReceiptPath })
      .eq('id', id)
      .eq('is_deleted', false)
      .eq('status', 'Waiting for Payment')
      .is('payment_receipt_path', null)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(`Supabase receipt reference update failed: ${error.message}`);
    return data;
  }

  throw new Error('No persistent database is configured for payment receipt updates.');
}

export async function deleteOrder(id: string): Promise<boolean> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase.from('orders').update({ is_deleted: true }).eq('id', id).select('id').maybeSingle();
    if (error) throw new Error(`Supabase order deletion failed: ${error.message}`);
    return Boolean(data);
  }



  throw new Error('No persistent database is configured for order deletion.');
}

export async function restoreOrder(id: string): Promise<boolean> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase.from('orders').update({ is_deleted: false }).eq('id', id).select('id').maybeSingle();
    if (error) throw new Error(`Supabase order restoration failed: ${error.message}`);
    return Boolean(data);
  }



  throw new Error('No persistent database is configured for order restoration.');
}

export async function deleteOrderPermanently(id: string): Promise<boolean> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase.from('orders').delete().eq('id', id).select('id').maybeSingle();
    if (error) throw new Error(`Supabase permanent order deletion failed: ${error.message}`);
    return Boolean(data);
  }



  throw new Error('No persistent database is configured for permanent order deletion.');
}

/**
 * TESTIMONIALS ENDPOINTS
 */
export async function getTestimonials(): Promise<any[]> {
  assertPersistentDatabase();
  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { data, error } = (await withTimeout(
        supabase
          .from('testimonials')
          .select('*')
          .order('customer_name', { ascending: true }),
        2500
      )) as any;

      if (error) throw error;
      return data || [];
    } catch (err: any) {
      throw new Error(`Supabase testimonials query failed: ${err.message || err}`);
    }
  }
  throw new Error('No persistent database is configured for testimonials.');
}

export async function createTestimonial(t: { customer_name: string; review: string; rating: number; image: string }): Promise<any> {
  assertPersistentDatabase();
  const id = 'testi-' + Date.now();
  const tData = {
    id,
    customer_name: t.customer_name,
    review: t.review,
    rating: Number(t.rating),
    image: t.image
  };

  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { error } = await supabase.from('testimonials').insert(tData);
      if (error) throw error;
      return tData;
    } catch (err) {
      throw new Error(`Supabase testimonial creation failed: ${(err as Error).message || err}`);
    }
  }
  throw new Error('No persistent database is configured for testimonial creation.');
}

export async function deleteTestimonial(id: string): Promise<boolean> {
  assertPersistentDatabase();

  // Try Supabase first if active
  if (isSupabaseEnabled && supabase) {
    try {
      const { error } = await supabase.from('testimonials').delete().eq('id', id);
      if (error) throw error;
    } catch (err) {
      throw new Error(`Supabase testimonial deletion failed: ${(err as Error).message || err}`);
    }
    return true;
  }
  throw new Error('No persistent database is configured for testimonial deletion.');
}

/**
 * Additive catalog seeding only; customer orders and administrator records are never seeded or reset.
 */
export async function autoSeedSupabase(force = false) {
  assertPersistentDatabase();
  console.log(`[DSI Database] Safe additive seed requested (force=${force}); existing records will be preserved.`);

  // If we have configurations, temporarily assume enabled to perform active verification query
  if (hasSupabaseConfig && supabase) {
    isSupabaseEnabled = true;
  }

  // 1. Seed Supabase if active
  if (isSupabaseEnabled && supabase) {
    try {
      if (force) {
        console.warn('[DSI Database] Destructive force seeding is disabled; existing database records will be preserved.');
      }

      console.log('[DSI Database] Mengecek status seed di Supabase...');

      // Test basic connection using admins check
      const { error: adminErr } = await supabase.from('admins').select('id').limit(1);
      if (adminErr) {
        throw new Error(`Supabase seed check failed: ${adminErr.message || adminErr}`);
      } else {
        console.log('[DSI Database] Koneksi Supabase sehat. Memproses seeding individual...');

        // Seed catalog only when the configured catalog is empty.
        const { data: prodSnap } = await supabase.from('products').select('id').limit(1);
        const isFreshProducts = (!prodSnap || prodSnap.length === 0);
        if (isFreshProducts) {
          console.log('[DSI Database] Melakukan seed data katalog jastip awal di Supabase...');
          const seedProducts = [
            {
              id: 'prod-001',
              name: 'Stanley Quencher H2.0 FlowState (40oz) - Pastel Pink',
              category: 'Stanley',
              description: 'The iconic Stanley Quencher in a stunning, bright pastel matte pink finish. Your perfect companion for premium all-day hydration. Comes with the modern FlowState™ 3-way lid.',
              price: 1150000,
              stock: 12,
              image: '/pastel_pink_tumbler.png'
            },
            {
              id: 'prod-002',
              name: 'Stanley Quencher H2.0 (40oz) - Limited Edition Floral Watercolor',
              category: 'Limited Edition',
              description: 'An elegant limited-edition Stanley tumbler adorned with exquisite blush pink watercolor florals. Features an insulated double-wall vacuum stainless steel design. Intricately numbered.',
              price: 1450000,
              stock: 4,
              image: '/floral_watercolor_tumbler.png'
            },
            {
              id: 'prod-003',
              name: 'Sakura Blossom Curated Gift Set Box',
              category: 'Gift Set',
              description: 'A beautifully-curated luxury boutique gift box. Includes a pastel pink tumbler, custom satin sleeping mask, vanilla orchid lavender aromatherapy candle, and a gold-stamped greeting card.',
              price: 1950000,
              stock: 6,
              image: '/sakura_gift_box.png'
            },
            {
              id: 'prod-004',
              name: 'Handcrafted Blush Pink Leather Crossbody Strap',
              category: 'Tumbler Accessories',
              description: 'Carry your luxury tumbler in ultimate hands-free style. Lovingly hand-cut from premium full-grain Italian leather in a soft rose blush color, featuring beautiful, heavy brass clips.',
              price: 380000,
              stock: 20,
              image: '/pink_leather_strap.png'
            },
            {
              id: 'prod-005',
              name: 'Stanley IceFlow Flip Straw Tumbler (30oz) - Soft Rose',
              category: 'Stanley',
              description: 'Designed for on-the-go luxury life. This beautiful soft rose tumbler features leakproof flip straw technology and an integrated folding carrying handle.',
              price: 1050000,
              stock: 8,
              image: '/soft_rose_tumbler.png'
            },
            {
              id: 'prod-006',
              name: 'Rose Gold Metallic Stanley Accessory Charm Set',
              category: 'Tumbler Accessories',
              description: 'Dazzle up your Stanley Quencher. Premium metallic rose-gold personalized name tag and matching silicon straw cover shaped like a beautiful pink cherry blossom blossom.',
              price: 180000,
              stock: 15,
              image: '/rose_gold_charms.png'
            }
          ];
          const { error } = await supabase.from('products').insert(seedProducts);
          if (error) throw error;
        }

        console.log('[DSI Database] Proses seeding Supabase selesai dengan aman! 🎆');
      }
    } catch (err: any) {
      throw new Error(`Supabase seeding failed: ${err.message || err}`);
    }
  }

}

/**
 * DATABASE DIAGNOSTICS FOR SUPPORT PANEL
 */
export async function getDbDiagnostics() {
  const result = {
    isSupabaseEnabled,
    supabaseUrlConfigured: !!supabaseUrl,
    supabaseServiceRoleKeyConfigured: !!supabaseKey,
    isVercel: !!process.env.VERCEL,
    supabaseConnectionStatus: 'disabled' as 'disabled' | 'error' | 'connected_and_healthy',
    supabaseError: null as string | null,
    catalogCount: 0
  };

  if (!hasSupabaseConfig || !supabase) {
    result.supabaseConnectionStatus = 'disabled';
    result.supabaseError = supabaseConfigured
      ? 'Supabase configuration is invalid.'
      : 'Supabase is not configured.';
    result.isSupabaseEnabled = false;
    return result;
  }

  try {
    const { data, error } = await supabase.from('products').select('id').limit(1);
    if (error) throw error;
    result.supabaseConnectionStatus = 'connected_and_healthy';
    result.catalogCount = data ? data.length : 0;
    isSupabaseEnabled = true;
  } catch (err: any) {
    result.supabaseConnectionStatus = 'error';
    result.supabaseError = err?.message || String(err);
    isSupabaseEnabled = false;
  }

  result.isSupabaseEnabled = isSupabaseEnabled;
  return result;
}

export async function getSalesStats(): Promise<any> {
  const allOrders = await getAllOrders();
  const orders = allOrders.filter((o: any) => !o.is_deleted);
  const products = await getProducts();

  const productMap = new Map<string, string>();
  for (const p of products) {
    productMap.set(p.name, p.category);
  }

  // Calc aggregates
  let totalOrders = orders.length;
  let totalRevenue = 0;

  // Monthly statistics mapping
  const monthsMap = new Map<string, { ordersCount: number; revenue: number }>();
  // Category mapping
  const categoryMap = new Map<string, number>();
  // Popular product aggregates
  const popularMap = new Map<string, { salesCount: number; revenue: number }>();

  // Monthly comparison
  const now = new Date();
  const currentYear = now.getFullYear();
  const currentMonth = now.getMonth(); // 0-indexed

  let prevYear = currentYear;
  let prevMonth = currentMonth - 1;
  if (prevMonth < 0) {
    prevMonth = 11;
    prevYear = currentYear - 1;
  }

  let currentMonthRevenue = 0;
  let previousMonthRevenue = 0;
  let currentMonthOrders = 0;
  let previousMonthOrders = 0;

  // Status mapping
  const ordersByStatus: Record<string, number> = {
    pending_confirmation: 0,
    awaiting_approval: 0,
    awaiting_payment: 0,
    payment_verification: 0,
    processing: 0,
    shipped: 0,
    completed: 0,
    cancelled: 0
  };

  // Daily orders (last 30 days)
  const dailyMap = new Map<string, { ordersCount: number; revenue: number }>();
  for (let i = 29; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const dateStr = `${yyyy}-${mm}-${dd}`;
    dailyMap.set(dateStr, { ordersCount: 0, revenue: 0 });
  }

  for (const order of orders) {
    const isPaid = order.payment_status === 'verified' || ['processing', 'shipped', 'completed'].includes(order.status);
    const recognizedRevenue = isPaid ? Number(order.final_total ?? order.total_price) || 0 : 0;
    totalRevenue += recognizedRevenue;

    const orderDate = new Date(order.created_at);
    const isValidDate = !Number.isNaN(orderDate.getTime());

    // Monthly comparisons
    if (isValidDate) {
      const oYear = orderDate.getFullYear();
      const oMonth = orderDate.getMonth();
      if (oYear === currentYear && oMonth === currentMonth) {
        currentMonthRevenue += recognizedRevenue;
        currentMonthOrders += 1;
      } else if (oYear === prevYear && oMonth === prevMonth) {
        previousMonthRevenue += recognizedRevenue;
        previousMonthOrders += 1;
      }
    }

    // Daily mapping
    if (isValidDate) {
      const yyyy = orderDate.getFullYear();
      const mm = String(orderDate.getMonth() + 1).padStart(2, '0');
      const dd = String(orderDate.getDate()).padStart(2, '0');
      const dateStr = `${yyyy}-${mm}-${dd}`;
      if (dailyMap.has(dateStr)) {
        const dayData = dailyMap.get(dateStr)!;
        dayData.ordersCount += 1;
        dayData.revenue += recognizedRevenue;
        dailyMap.set(dateStr, dayData);
      }
    }

    // Status aggregation
    const status = order.status;
    if (status) {
      if (ordersByStatus.hasOwnProperty(status)) {
        ordersByStatus[status] += 1;
      } else {
        ordersByStatus[status] = (ordersByStatus[status] || 0) + 1;
      }
    }

    // Group monthly for bar chart
    const monthStr = !isValidDate
      ? "Jun 2026"
      : orderDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });

    const monthData = monthsMap.get(monthStr) || { ordersCount: 0, revenue: 0 };
    monthData.ordersCount += 1;
    monthData.revenue += recognizedRevenue;
    monthsMap.set(monthStr, monthData);

    // Group by category based on mapped product category
    if (isPaid) {
      const matchedCategory = productMap.get(order.product) || 'Other';
      categoryMap.set(matchedCategory, (categoryMap.get(matchedCategory) || 0) + Number(order.quantity));

      // Sales metrics include only orders whose payment has been verified.
      const currentPop = popularMap.get(order.product) || { salesCount: 0, revenue: 0 };
      currentPop.salesCount += Number(order.quantity);
      currentPop.revenue += recognizedRevenue;
      popularMap.set(order.product, currentPop);
    }
  }

  // Parse structures
  const monthlyOrders = Array.from(monthsMap.entries()).map(([month, data]) => ({
    month,
    ordersCount: data.ordersCount,
    revenue: data.revenue
  })).reverse();

  const categoryDistribution = Array.from(categoryMap.entries()).map(([category, count]) => ({
    category,
    count
  }));

  const popularProducts = Array.from(popularMap.entries()).map(([name, data]) => ({
    name,
    salesCount: data.salesCount,
    revenue: data.revenue
  })).sort((a, b) => b.salesCount - a.salesCount).slice(0, 5);

  const dailyOrders30d = Array.from(dailyMap.entries()).map(([date, data]) => ({
    date,
    ordersCount: data.ordersCount,
    revenue: data.revenue
  }));

  return {
    totalOrders,
    totalRevenue,
    monthlyOrders,
    categoryDistribution,
    popularProducts,
    currentMonthRevenue,
    previousMonthRevenue,
    currentMonthOrders,
    previousMonthOrders,
    ordersByStatus,
    dailyOrders30d
  };
}

export async function addOrderNotificationLog(id: string, logMessage: string): Promise<string[]> {
  assertPersistentDatabase();
  const timestamp = new Date().toISOString();
  const formattedLog = `[${timestamp}] ${logMessage}`;

  if (isSupabaseEnabled && supabase) {
    const { data, error: fetchError } = await supabase
      .from('orders')
      .select('notifications_log')
      .eq('id', id)
      .maybeSingle();
    if (fetchError) throw new Error(`Supabase notification log lookup failed: ${fetchError.message}`);
    if (!data) throw new Error('Order not found while recording notification status.');

    const rawLogs = data.notifications_log;
    let logs: string[] = [];
    if (Array.isArray(rawLogs)) {
      logs = rawLogs;
    } else if (typeof rawLogs === 'string' && rawLogs) {
      try {
        const parsed = JSON.parse(rawLogs);
        logs = Array.isArray(parsed) ? parsed : rawLogs.split('\n').filter(Boolean);
      } catch {
        logs = rawLogs.split('\n').filter(Boolean);
      }
    }
    logs.push(formattedLog);
    const { error } = await supabase.from('orders').update({ notifications_log: logs }).eq('id', id);
    if (error) throw new Error(`Supabase notification log update failed: ${error.message}`);
    return logs;
  }



  throw new Error('No persistent database is configured for notification logging.');
}

