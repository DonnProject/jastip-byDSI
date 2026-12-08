/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response, NextFunction } from 'express';
import { createServer as createHttpServer } from 'node:http';
import { join } from 'path';
import { existsSync } from 'fs';
import crypto from 'crypto';
import cookieParser from 'cookie-parser';
import jwt from 'jsonwebtoken';
import bcrypt from 'bcryptjs';
import helmet from 'helmet';
import cors from 'cors';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { 
  getAdminByUsername, 
  updateAdminPasswordHash,
  getProducts, 
  getProductById, 
  createProduct, 
  updateProduct, 
  deleteProduct,
  createOrder,
  getAllOrders,
  getOrderByTrackingToken,
  getOrderById,
  getTrackingHistoryForOrder,
  updateOrderStatus,
  createOrderOffer,
  respondToOrderOffer,
  cancelCustomerOrder,
  submitOrderPayment,
  verifyOrderPayment,
  setOrderTrackingTokenHash,
  deleteOrder,
  restoreOrder,
  deleteOrderPermanently,
  getTestimonials,
  createTestimonial,
  deleteTestimonial,
  isSupabaseEnabled,
  supabase,
  getDbDiagnostics,
  autoSeedSupabase,
  getSalesStats
} from './server-lib/db.js';
import { triggerOrderNotifications } from './server-lib/notifications.js';
import { sendRateLimitUnavailable, SharedRateLimitStore } from './server-lib/shared-rate-limit-store.js';
import { createContentSecurityPolicyDirectives, parseHttpsOrigins } from './server-lib/security-policy.js';
import { createTrackingToken, hashTrackingToken, toPublicOrder, validateReceiptBuffer, verifyTrackingToken } from './server-lib/order-security.js';
import { PAYMENT_DETAILS } from './shared/payment.js';
import { calculateOfferTotal, canAdminTransition, ORDER_STATUSES, type OrderStatus } from './shared/order-workflow.js';

// Keep public routes available when the admin secret is missing, but fail closed on admin authentication.
const resolvedJwtSecret = (process.env.JWT_SECRET || '').trim();
const productionRuntime = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);
if (!resolvedJwtSecret && !productionRuntime) {
  console.warn('[DSI Server] JWT_SECRET not set; using an ephemeral random secret for development.');
}
if (!resolvedJwtSecret && productionRuntime) {
  console.error('[DSI Server] JWT_SECRET is required for admin authentication.');
}
const JWT_SECRET = resolvedJwtSecret || (productionRuntime ? '' : crypto.randomBytes(32).toString('hex'));

const app = express();

// Set trust proxy to true (critical for accurate express-rate-limit IP detection in containers/proxies)
app.set('trust proxy', 1);

// Register process-level protection to avoid crashing on slow database rejections
process.on('unhandledRejection', (reason, promise) => {
  console.warn('[DSI Server - Process Guard] Intercepted unhandled promise rejection to prevent server crash:', reason);
});

process.on('uncaughtException', (error) => {
  console.error('[DSI Server - Process Guard] Intercepted uncaught exception to prevent server crash:', error);
});

// 1. Helmet with restrictive defaults; preview framing is enabled only by explicit opt-in.
const aiStudioPreview = process.env.AI_STUDIO_PREVIEW === 'true';
let supabaseImageOrigin = '';
if (process.env.SUPABASE_URL) {
  try {
    const parsedSupabaseUrl = new URL(process.env.SUPABASE_URL.trim());
    if (parsedSupabaseUrl.protocol === 'https:') supabaseImageOrigin = parsedSupabaseUrl.origin;
    else console.error('[DSI Server] SUPABASE_URL must use HTTPS; omitting it from CSP image sources.');
  } catch (error) {
    console.error('[DSI Server] SUPABASE_URL is invalid; omitting it from CSP image sources.', error);
  }
}
app.use(helmet({
  frameguard: aiStudioPreview ? false : { action: 'sameorigin' },
  contentSecurityPolicy: {
    directives: createContentSecurityPolicyDirectives(
      aiStudioPreview,
      parseHttpsOrigins([
        process.env.CSP_IMAGE_ORIGINS || '',
        supabaseImageOrigin
      ].filter(Boolean).join(',')),
      !productionRuntime
    )
  },
  crossOriginEmbedderPolicy: false,
}));

// 2. CORS configurations with credentials for secure httpOnly cookie session synchronization
const allowedOrigins = [
  'http://localhost:3000',
  'https://ais-dev-r3h5aykua2zrvjftey2k64-88719598886.asia-southeast1.run.app',
  'https://ais-pre-r3h5aykua2zrvjftey2k64-88719598886.asia-southeast1.run.app',
  ...(process.env.APP_URL ? [process.env.APP_URL.trim().replace(/\/$/, '')] : []),
  ...(process.env.VERCEL_URL ? [`https://${process.env.VERCEL_URL.trim()}`] : []),
  ...(process.env.VERCEL_BRANCH_URL ? [`https://${process.env.VERCEL_BRANCH_URL.trim()}`] : []),
  ...(process.env.VERCEL_PROJECT_PRODUCTION_URL ? [`https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}`] : []),
];

app.use(cors((req, callback) => {
  const origin = req.header('Origin');
  const host = req.header('x-forwarded-host') || req.header('host');
  const isSameHost = Boolean(origin && host && (origin === `https://${host}` || origin === `http://${host}`));
  const isAllowed = !origin ||
    isSameHost ||
    allowedOrigins.includes(origin);

  callback(null, {
    origin: isAllowed,
    credentials: true,
  });
}));

app.use(cookieParser());
app.use(express.json({ limit: '8mb' }));
app.use(express.urlencoded({ limit: '8mb', extended: true }));

export { app };

/* ==========================================================================
   INPUT SANITIZATION AND VALIDATION SCHEMAS
   ========================================================================== */

const sanitizeWhatsApp = (val: string) => {
  let cleaned = val.replace(/[\s+\-()]/g, '');
  if (cleaned.startsWith('0')) {
    cleaned = '62' + cleaned.substring(1);
  }
  return cleaned;
};

const escapeHtml = (value: unknown): string => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const isSafeImageValue = (val: string): boolean => {
  const trimmed = val.trim();
  if (trimmed.startsWith('/')) return !trimmed.startsWith('//');
  if (/^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed)) return true;
  try {
    const parsedUrl = new URL(trimmed);
    return parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:';
  } catch {
    return false;
  }
};

const isSafeHttpUrl = (val: string): boolean => {
  try {
    const parsedUrl = new URL(val.trim());
    return parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:';
  } catch {
    return false;
  }
};

const OrderSchema = z.object({
  customer_name: z.string().trim().min(2, 'Nama pelanggan minimal 2 karakter').max(100),
  whatsapp: z.string().trim()
    .transform(sanitizeWhatsApp)
    .refine(val => /^[1-9]\d{9,16}$/.test(val), 'Nomor WhatsApp tidak valid. Format benar diawali 62 atau 08 (misal: 628123456789)'),
  customer_email: z.string().trim().email('Format email tidak valid').optional().or(z.literal('')),
  product_id: z.string().trim().min(1, 'Produk wajib dipilih'),
  quantity: z.number().int().positive('Jumlah pesanan harus angka positif').max(50, 'Maksimal 50 unit per pesanan'),
  notes: z.string().trim().max(1000).optional().default(''),
});

const trackingRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  store: new SharedRateLimitStore('order-tracking'),
  passOnStoreError: false,
  message: { error: 'Terlalu banyak permintaan pelacakan. Coba lagi beberapa saat.' }
});

const receiptUploadRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false,
  store: new SharedRateLimitStore('receipt-upload'),
  passOnStoreError: false,
  message: { error: 'Terlalu banyak unggahan bukti pembayaran. Coba lagi dalam 15 menit.' }
});

const TestimonialSchema = z.object({
  customer_name: z.string().trim().min(2, 'Nama minimal 2 karakter').max(100),
  review: z.string().trim().min(5, 'Ulasan minimal 5 karakter').max(1000),
  rating: z.number().int().min(1).max(5, 'Rating harus bernilai antara 1 sampai 5'),
  image: z.string().trim().refine(isSafeHttpUrl, 'URL gambar ulasan tidak valid').optional().or(z.literal('')),
});

const ProductSchema = z.object({
  name: z.string().trim().min(2, 'Nama produk minimal 2 karakter').max(150),
  category: z.enum(['Stanley', 'Gift Set', 'Limited Edition', 'Tumbler Accessories']),
  description: z.string().trim().max(2000).optional().default(''),
  price: z.number().int().positive('Harga produk harus angka positif'),
  stock: z.number().int().nonnegative('Stok produk tidak boleh bernilai negatif'),
  image: z.string().trim().min(1, 'Gambar produk wajib diunggah').refine(isSafeImageValue, 'Format atau URL gambar produk tidak valid'),
});

const OrderStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES, { message: 'Status pesanan tidak valid' }),
  resi_number: z.string().trim().max(100).optional(),
  admin_notes: z.string().trim().max(1000).optional(),
  cancel_reason: z.string().trim().max(500).optional(),
});

const OrderOfferSchema = z.object({
  actual_unit_price: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  available_quantity: z.number().int().positive().max(50),
  jastip_fee: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  additional_fee: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  notes: z.string().trim().max(1000).optional().default('')
});

const OfferResponseSchema = z.object({
  offer_id: z.string().trim().min(1).max(100),
  decision: z.enum(['accept', 'decline'])
});

const CancelOrderSchema = z.object({
  reason: z.string().trim().max(500).optional().default('')
});

const PaymentVerificationSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  note: z.string().trim().max(1000).optional().default('')
});

const ReceiptSchema = z.object({
  tracking_token: z.string().trim().regex(/^[A-Za-z0-9_-]{40,64}$/)
});

app.get('/api/db-status', (req: Request, res: Response) => {
  return res.json({ isSupabaseEnabled });
});

app.get('/api/db-diagnostics', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const diag = await getDbDiagnostics();
    return res.json(diag);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/db-seed', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const force = req.query.force === 'true' || req.body?.force === true;
    await autoSeedSupabase(force);
    const diag = await getDbDiagnostics();
    return res.json({ success: true, message: force ? 'Database forced sync completed' : 'Seeding completed successfully', diagnostics: diag });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});


// Middleware to audit admin credentials using JWT inside secure httpOnly cookie
function authenticateAdmin(req: Request, res: Response, next: NextFunction) {
  if (!JWT_SECRET) {
    return res.status(503).json({ error: 'Autentikasi admin belum dikonfigurasi pada server.' });
  }
  const token = req.cookies?.dsi_admin_token || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);
  
  if (!token) {
    return res.status(401).json({ error: 'Sesi masuk kedaluwarsa atau belum login. Akses ditolak.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET);
    (req as any).admin = decoded;
    next();
  } catch (err: any) {
    return res.status(401).json({ error: 'Sesi tidak sah. Silakan masuk kembali.' });
  }
}

// Rate limiter for admin login endpoint: maximum 5 attempts per 15 minutes per IP
const loginRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 5,
  message: { error: 'Terlalu banyak percobaan masuk dari alamat IP ini. Silakan coba lagi dalam 15 menit.' },
  standardHeaders: true,
  legacyHeaders: false,
  store: new SharedRateLimitStore('admin-login'),
  passOnStoreError: false,
  validate: { trustProxy: false, xForwardedForHeader: false }
});

/* ==========================================================================
   ADMIN AUTHENTICATION ENDPOINTS
   ========================================================================== */

app.post('/api/admin/login', loginRateLimiter, async (req: Request, res: Response) => {
  if (!JWT_SECRET) {
    return res.status(503).json({ error: 'Autentikasi admin belum dikonfigurasi pada server.' });
  }
  const { username, password } = req.body;
  
  if (!username || !password) {
    return res.status(400).json({ error: 'Nama pengguna dan kata sandi admin wajib diisi.' });
  }

  try {
    const user = await getAdminByUsername(username);
    if (!user) {
      return res.status(401).json({ error: 'Nama pengguna atau kata sandi admin salah.' });
    }

    // Compare bcrypt passwords
    let isPasswordValid = false;
    let isLegacyMatch = false;

    try {
      isPasswordValid = await bcrypt.compare(password, user.password_hash);
    } catch (bcryptErr) {
      console.warn('[DSI Server] Bcrypt verification error (user.password_hash might be in legacy format):', bcryptErr);
    }

    // 1. Legacy Fallback check 1: PBKDF2-SHA512
    // Parameters: salt='jastip_bydsi_salt_2026', iter=100000, keylen=64, digest='sha512'
    if (!isPasswordValid) {
      const legacyHash1 = crypto.pbkdf2Sync(password, 'jastip_bydsi_salt_2026', 100000, 64, 'sha512').toString('hex');
      if (user.password_hash === legacyHash1) {
        isPasswordValid = true;
        isLegacyMatch = true;
        console.log('[DSI Server] Legacy PBKDF2-SHA512 match detected.');
      }
    }

    if (!isPasswordValid) {
      return res.status(401).json({ error: 'Nama pengguna atau kata sandi admin salah.' });
    }

    // Securely and automatically upgrade legacy hash format to bcrypt
    if (isLegacyMatch) {
      try {
        console.log(`[DSI Server] Seamlessly upgrading admin "${user.username}" hash to secure bcrypt format...`);
        const newBcryptHash = bcrypt.hashSync(password, 10);
        await updateAdminPasswordHash(user.id, newBcryptHash);
      } catch (upgradeErr: any) {
        console.error('[DSI Server] Seamless password upgrade failed:', upgradeErr.message || upgradeErr);
      }
    }

    // Generate JWT token containing admin info
    const token = jwt.sign(
      { id: user.id, username: user.username },
      JWT_SECRET,
      { expiresIn: '8h' }
    );

    // Inject secure HttpOnly sameSite cookie
    res.cookie('dsi_admin_token', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'strict',
      maxAge: 8 * 60 * 60 * 1000 // 8 hours duration
    });

    return res.json({
      success: true,
      username: user.username
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Verification endpoint to check current active session on React mount
app.get('/api/admin/me', authenticateAdmin, (req: Request, res: Response) => {
  const admin = (req as any).admin;
  return res.json({
    success: true,
    username: admin.username
  });
});

// Logout endpoint to cleanly clear the secure cookie
app.post('/api/admin/logout', (req: Request, res: Response) => {
  res.clearCookie('dsi_admin_token', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'strict'
  });
  return res.json({ success: true, message: 'Berhasil keluar log sistem admin.' });
});

/* ==========================================================================
   PRODUCT CATALOG ENDPOINTS
   ========================================================================== */

app.get('/api/products', async (req: Request, res: Response) => {
  const category = req.query.category as string;
  const search = req.query.search as string;
  const minPrice = req.query.minPrice ? Number(req.query.minPrice) : undefined;
  const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : undefined;
  const inStockOnly = req.query.inStockOnly === 'true';
  const sortBy = req.query.sortBy as string;

  console.log(`[API /api/products] Request received - category: "${category}", search: "${search}", minPrice: ${minPrice}, maxPrice: ${maxPrice}, inStockOnly: ${inStockOnly}, sortBy: "${sortBy}"`);

  try {
    const products = await getProducts(category, search, minPrice, maxPrice, inStockOnly, sortBy);
    console.log(`[API /api/products] Success - returning ${products.length} products`);
    return res.json(products);
  } catch (err: any) {
    console.error(`[API /api/products] Error - ${err.message || err}`);
    return res.status(503).json({ error: 'Katalog sementara tidak tersedia. Periksa konfigurasi dan koneksi database.' });
  }
});

app.get('/api/products/:id', async (req: Request, res: Response) => {
  try {
    const product = await getProductById(req.params.id);
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }
    return res.json(product);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/products', authenticateAdmin, async (req: Request, res: Response) => {
  const parsed = ProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { name, category, description, price, stock, image } = parsed.data;

  try {
    const newProduct = await createProduct({ name, category, description, price, stock, image });
    return res.status(201).json(newProduct);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/products/:id', authenticateAdmin, async (req: Request, res: Response) => {
  const parsed = ProductSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { name, category, description, price, stock, image } = parsed.data;

  try {
    const updated = await updateProduct(req.params.id, { name, category, description, price, stock, image });
    if (!updated) {
      return res.status(404).json({ error: 'Produk tidak ditemukan.' });
    }
    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/products/:id', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const deleted = await deleteProduct(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Product not found' });
    }
    return res.json({ success: true, message: 'Product deleted successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

/* ==========================================================================
   ORDER SUBMISSION & TRACKING ENDPOINTS
   ========================================================================== */

app.post('/api/orders', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = OrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { customer_name, whatsapp, customer_email, product_id, quantity, notes } = parsed.data;

  try {
    const trackingToken = createTrackingToken();
    const timestamp = new Date().toISOString();
    const createdOrder = await createOrder({
      customer_name,
      whatsapp,
      customer_email,
      product_id,
      quantity,
      notes: notes || '',
      tracking_token_hash: hashTrackingToken(trackingToken),
      created_at: timestamp
    });
    // Trigger automated notifications in background
    triggerOrderNotifications({ ...createdOrder, tracking_token: trackingToken }, 'create');

    const safeCreatedOrder = {
      id: createdOrder.id,
      order_code: createdOrder.order_code,
      product: createdOrder.product,
      quantity: createdOrder.quantity,
      estimated_unit_price: createdOrder.estimated_unit_price,
      estimated_total: createdOrder.total_price,
      status: createdOrder.status,
      created_at: createdOrder.created_at
    };
    return res.status(201).json({ ...safeCreatedOrder, tracking_token: trackingToken });

  } catch (err: any) {
    if (/jumlah pesanan tidak valid/i.test(err.message || '')) {
      return res.status(400).json({ error: 'Jumlah pesanan tidak valid.' });
    }
    if (/produk tidak ditemukan/i.test(err.message || '')) {
      return res.status(404).json({ error: 'Produk yang dipilih tidak ditemukan.' });
    }
    console.error('[Order Creation] Persistent transaction failed:', err);
    return res.status(503).json({ error: 'Database tidak tersedia; pesanan tidak dibuat. Silakan coba kembali.' });
  }
});

// Admin confirms current availability and sends a final, versioned price offer.
app.post('/api/orders/:id/offer', authenticateAdmin, async (req: Request, res: Response) => {
  const parsed = OrderOfferSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const offer = parsed.data;
  try {
    const total = calculateOfferTotal({
      unitPrice: offer.actual_unit_price,
      quantity: offer.available_quantity,
      jastipFee: offer.jastip_fee,
      additionalFee: offer.additional_fee
    });
    if (!Number.isSafeInteger(total)) return res.status(400).json({ error: 'Total penawaran tidak valid.' });
    const result = await createOrderOffer({ order_id: req.params.id, ...offer });
    if (!result?.order || !result?.offer) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    triggerOrderNotifications(result.order, 'OFFER');
    return res.status(201).json(result);
  } catch (err: any) {
    const message = err.message || 'Gagal membuat penawaran harga.';
    return res.status(/tidak ditemukan/i.test(message) ? 404 : /hanya dapat|tidak valid|jumlah tersedia/i.test(message) ? 409 : 500)
      .json({ error: message });
  }
});

// Customer response is authorized by the one-time-issued tracking bearer token.
app.post('/api/orders/:id/respond-offer', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = OfferResponseSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const token = req.header('X-Tracking-Token')?.trim() || '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
  try {
    await respondToOrderOffer({
      order_id: req.params.id,
      tracking_token_hash: hashTrackingToken(token),
      offer_id: parsed.data.offer_id,
      accept: parsed.data.decision === 'accept'
    });
    const updated = await getOrderByTrackingToken(hashTrackingToken(token));
    if (!updated || updated.id !== req.params.id) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    return res.json({ order: toPublicOrder(updated) });
  } catch (err: any) {
    const message = err.message || 'Gagal menyimpan jawaban penawaran.';
    return res.status(/tidak ditemukan/i.test(message) ? 404 : 409).json({ error: message });
  }
});

app.post('/api/orders/:id/cancel', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = CancelOrderSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  const token = req.header('X-Tracking-Token')?.trim() || '';
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
  try {
    await cancelCustomerOrder({
      order_id: req.params.id,
      tracking_token_hash: hashTrackingToken(token),
      reason: parsed.data.reason
    });
    const updated = await getOrderByTrackingToken(hashTrackingToken(token));
    if (!updated || updated.id !== req.params.id) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    return res.json({ order: toPublicOrder(updated) });
  } catch (err: any) {
    const message = err.message || 'Pesanan tidak dapat dibatalkan.';
    return res.status(/tidak ditemukan/i.test(message) ? 404 : 409).json({ error: message });
  }
});

// Admin view all orders
app.get('/api/orders', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const orders = await getAllOrders();
    return res.json(orders.map((order) => {
      const { payment_receipt_path: _receiptPath, tracking_token_hash: _tokenHash, ...safeOrder } = order;
      return {
        ...safeOrder,
        payment_records: (order.payment_records || []).map(({ receipt_path: _paymentPath, ...payment }: any) => payment),
        payment_receipt: Boolean(order.payment_receipt_path || order.payment_receipt)
      };
    }));
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.get('/api/orders/:id/history', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const order = await getOrderById(req.params.id);
    if (!order || order.is_deleted) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    const history = await getTrackingHistoryForOrder(order.id);
    return res.json(history.map(({ status, updated_at }) => ({ status, updated_at })));
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Gagal memuat riwayat pesanan.' });
  }
});

// A one-time-issued random tracking token is the customer's bearer credential.
app.get('/api/orders/track/:code', trackingRateLimiter, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const token = req.header('X-Tracking-Token')?.trim() || req.params.code.trim();
    if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    const order = await getOrderByTrackingToken(hashTrackingToken(token));
    
    if (!order) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }

    const history = await getTrackingHistoryForOrder(order.id);
    return res.json({
      order: toPublicOrder(order),
      history: history.map(({ status, updated_at }) => ({ status, updated_at }))
    });
  } catch (err: any) {
    console.error('[Order Tracking] Database request failed:', err);
    return res.status(503).json({ error: 'Data pelacakan sementara tidak tersedia. Silakan coba kembali.' });
  }
});

// Print-friendly independent checkout receipt bypassing iframe limitation
app.get('/api/orders/print/:code', trackingRateLimiter, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const token = req.header('X-Tracking-Token')?.trim() || req.params.code.trim();
    const order = /^[A-Za-z0-9_-]{40,64}$/.test(token)
      ? await getOrderByTrackingToken(hashTrackingToken(token))
      : null;
    
    if (!order) {
      return res.status(404).send(`
        <html>
          <head>
            <title>Struk Tidak Ditemukan</title>
            <script src="https://cdn.tailwindcss.com"></script>
          </head>
          <body class="bg-slate-50 flex items-center justify-center min-h-screen font-sans">
            <div class="bg-white p-8 rounded-3xl shadow-xl max-w-sm text-center border border-slate-100">
              <span class="text-4xl">⚠️</span>
              <h1 class="text-lg font-extrabold text-slate-800 mt-4">Struk Tidak Ditemukan</h1>
              <p class="text-sm text-slate-500 mt-2">Token pelacakan tidak valid atau pesanan tidak ditemukan.</p>
              <button type="button" data-print-action="close" class="mt-6 px-4 py-2 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer">Tutup Halaman</button>
            </div>
          </body>
        </html>
      `);
    }

    const formattedDate = new Date(order.created_at).toLocaleDateString('id-ID', {
      year: 'numeric', month: 'long', day: 'numeric'
    });
    const formattedTime = new Date(order.created_at).toLocaleTimeString('id-ID', {
      hour: '2-digit', minute: '2-digit'
    });

    const safeQty = Math.max(1, Number(order.quantity) || 1);
    const totalPriceNum = Number(order.final_total ?? order.total_price) || 0;
    const itemPrice = Number(order.current_offer?.actual_unit_price ?? order.estimated_unit_price ?? (totalPriceNum / safeQty));
    const canPay = order.status === 'awaiting_payment';
    const isVerified = order.payment_status === 'verified';
    const safeOrderCode = escapeHtml(order.order_code);
    const safeProduct = escapeHtml(order.product);

    // Send high-fidelity boutique styled printable page
    return res.send(`
      <!DOCTYPE html>
      <html lang="id">
      <head>
        <meta charset="UTF-8">
        <meta name="viewport" content="width=device-width, initial-scale=1.0">
        <title>Struk Belanja Jastip byDSI - ${safeOrderCode}</title>
        <script src="https://cdn.tailwindcss.com"></script>
        <link href="https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&family=JetBrains+Mono:wght@400;500;700&display=swap" rel="stylesheet">
        <style>
          body {
            font-family: 'Inter', sans-serif;
          }
          .font-mono-custom {
            font-family: 'JetBrains Mono', monospace;
          }
          @media print {
            body {
              background-color: white !important;
              color: black !important;
              padding: 0 !important;
              margin: 0 !important;
            }
            .no-print {
              display: none !important;
            }
            .print-padding-none {
              padding: 0 !important;
              margin: 0 !important;
              box-shadow: none !important;
              border: none !important;
              max-width: 100% !important;
              width: 100% !important;
            }
          }
        </style>
      </head>
      <body class="bg-slate-50 min-h-screen py-8 px-4 flex flex-col items-center font-sans">
        
        <div class="no-print w-full max-w-sm mb-6 flex gap-2">
          <button type="button" data-print-action="print" class="flex-1 py-3 px-4 bg-gradient-to-r from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700 text-white rounded-2xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 shadow-md hover:shadow-lg active:scale-95">
            🖨️ Cetak / Simpan PDF
          </button>
          <button type="button" data-print-action="close" class="py-3 px-4 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-2xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer">
            Kembali
          </button>
        </div>

        <!-- Receipt Engine container -->
        <div class="print-padding-none w-full max-w-sm bg-white rounded-3xl border border-slate-200/50 p-6 shadow-xl relative space-y-6">
          
          <!-- Receipt Paper Visual Jagged representation at the top -->
          <div class="absolute top-0 left-0 right-0 h-1.5 bg-gradient-radial from-slate-200 to-transparent bg-[length:10px_6px] bg-repeat-x print:hidden"></div>

          <!-- Header -->
          <div class="text-center pt-2">
            <img src="/assets/aistudio/image_f0a0d6f4.png" alt="Jastip byDSI Logo" class="w-14 h-14 rounded-2xl object-cover mx-auto mb-2.5 border border-pink-100 shadow-xs" />
            <span class="inline-block px-3 py-1 bg-rose-50 text-rose-600 font-extrabold uppercase tracking-widest rounded-full text-[8.5px] mb-2 font-mono-custom">
              AUTHENTIC SOURCE HUB
            </span>
            <h1 class="text-xl font-black text-rose-600 tracking-tight">byDSI Sourcing Hub</h1>
            <p class="text-[9.5px] text-slate-400 font-mono-custom mt-1 uppercase tracking-wider">Premium Personal Sourcing Service</p>
            <p class="text-[9.5px] text-slate-400 font-light">Jakarta - Malang, Indonesia</p>
          </div>

          <!-- Decorative Line -->
          <div class="border-t border-dashed border-slate-200 my-4"></div>

          <!-- Meta Data Info -->
          <div class="space-y-1.5 font-mono-custom text-[11px] text-slate-600 leading-normal">
            <div class="flex justify-between">
              <span class="font-bold">KODE STRUK:</span>
              <span class="font-bold text-rose-600">${safeOrderCode}</span>
            </div>
            <div class="flex justify-between">
              <span>TANGGAL:</span>
              <span>${escapeHtml(formattedDate)}</span>
            </div>
            <div class="flex justify-between">
              <span>WAKTU:</span>
              <span>${escapeHtml(formattedTime)} WIB</span>
            </div>
            <div class="flex justify-between">
              <span>KASIR/SENDER:</span>
              <span>AUTOMATED / ADMIN DONY</span>
            </div>
          </div>

          <!-- Decorative Line -->
          <div class="border-t border-slate-100 my-4"></div>

          <div class="text-[10px] text-slate-500">Informasi pelanggan disembunyikan pada salinan digital.</div>

          <!-- Decorative Line -->
          <div class="border-t border-dashed border-slate-200 my-4"></div>

          <!-- Items list -->
          <div class="space-y-3">
            <p class="text-[9px] font-extrabold tracking-wider font-mono-custom text-slate-400 uppercase">Rincian Belanja:</p>
            
            <div class="space-y-2">
              <div class="text-xs">
                <div class="flex justify-between font-semibold text-slate-800">
                  <span class="max-w-[70%]">${safeProduct}</span>
                  <span class="font-mono-custom text-right ml-2 shrink-0">Rp ${totalPriceNum.toLocaleString('id-ID')}</span>
                </div>
                <div class="text-[10px] text-slate-400 mt-0.5 font-mono-custom">
                  Spesifikasi: Jastip Premium • Qty: ${safeQty} x Rp ${itemPrice.toLocaleString('id-ID')}
                </div>
              </div>
            </div>
          </div>

          <!-- Decorative Line -->
          <div class="border-t border-slate-200 my-4"></div>

          <!-- Summary list -->
          <div class="space-y-1.5 font-mono-custom text-[11px] text-slate-600">
            <div class="flex justify-between">
              <span>SUBTOTAL:</span>
              <span>Rp ${totalPriceNum.toLocaleString('id-ID')}</span>
            </div>
            <div class="flex justify-between">
              <span>SENDER CHARGE / TAX:</span>
              <span>Rp 0</span>
            </div>
            <div class="flex justify-between text-xs font-bold text-slate-800 pt-1.5 border-t border-slate-100">
              <span>TOTAL INVOICE:</span>
              <span>Rp ${totalPriceNum.toLocaleString('id-ID')}</span>
            </div>
            <div class="flex justify-between text-xs font-black text-rose-600 pt-1 border-t border-double border-slate-300">
              <span>${isVerified ? 'TOTAL DIBAYAR:' : 'TOTAL PENAWARAN:'}</span>
              <span>Rp ${totalPriceNum.toLocaleString('id-ID')}</span>
            </div>
          </div>

          <!-- Decorative Line -->
          <div class="border-t border-dashed border-slate-200 my-4"></div>

          <!-- Payment Verification Shield -->
          ${canPay ? `
          <div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-center space-y-1">
            <div class="text-amber-600 font-extrabold tracking-widest text-[9.5px] font-mono-custom uppercase flex items-center justify-center gap-1">
              ⏳ PAYMENT STATUS: SIAP DIBAYAR
            </div>
            <p class="text-[9.5px] leading-relaxed text-amber-800 font-light font-sans">
              Silakan selesaikan pembayaran ke ${escapeHtml(PAYMENT_DETAILS.bankName)} ${escapeHtml(PAYMENT_DETAILS.accountNumber)} a/n ${escapeHtml(PAYMENT_DETAILS.accountName)} dan unggah bukti transfer pada halaman lacak pesanan.
            </p>
          </div>
          ` : `
          <div class="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-3 text-center space-y-1">
            <div class="text-emerald-700 font-extrabold tracking-widest text-[9.5px] font-mono-custom uppercase flex items-center justify-center gap-1">
              🌟 PAYMENT STATUS: LUNAS 🌟
            </div>
            <p class="text-[9.5px] leading-relaxed text-emerald-800 font-light font-sans">
              ${isVerified ? 'Pembayaran telah diverifikasi oleh admin.' : `Status order saat ini: ${escapeHtml(order.status)}. Total ini belum dinyatakan lunas.`}
            </p>
          </div>
          `}

          <!-- Footer Thank You block -->
          <div class="text-center pt-2 space-y-2">
            <p class="text-[10px] text-slate-500 font-light leading-relaxed">
              Terima kasih telah berbelanja jastip premium di <strong>byDSI Sourcing Hub</strong>! Kami berkomitmen menyajikan produk 100% autentik berkualitas tinggi langsung ke tangan Anda.
            </p>
            
            <!-- Quick fake barcode using simple repeated pipes style for premium receipt styling -->
            <div class="pt-2 font-mono-custom text-[11px] text-slate-300 tracking-[4px] select-none text-center leading-none">
              ||||| | ||||| || ||| |||| | || || | |||| |||
            </div>
            <p class="text-[8px] text-slate-400 font-mono-custom tracking-widest uppercase">DSIPAY-AUTHPASS-${safeOrderCode}</p>
          </div>

        </div>

        <p class="no-print text-center text-slate-400 text-[10.5px] mt-6 font-light">
          Gunakan pintasan browser <kbd class="px-1.5 py-0.5 bg-slate-200 rounded text-[9px] font-bold">Ctrl + P</kbd> atau tombol di atas untuk mencetak langsung.
        </p>

        <script src="/print.js"></script>
      </body>
      </html>
    `);
  } catch (err: any) {
    return res.status(500).send(`Error generating print path: ${escapeHtml(err?.message || 'Unknown error')}`);
  }
});

// Update order status (Admin)
app.put('/api/orders/:id/status', authenticateAdmin, async (req: Request, res: Response) => {
  const parsed = OrderStatusSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { status, resi_number, admin_notes } = parsed.data;

  try {
    const existing = await getOrderById(req.params.id);
    if (!existing || existing.is_deleted) return res.status(404).json({ error: 'Order not found' });
    if (!canAdminTransition(existing.status as OrderStatus, status as OrderStatus)) {
      return res.status(409).json({ error: 'Transisi status pesanan tidak diizinkan.' });
    }
    const result = await updateOrderStatus(
      req.params.id,
      status,
      resi_number !== undefined ? resi_number : (existing.resi_number || ''),
      admin_notes !== undefined ? admin_notes : (existing.admin_notes || ''),
      parsed.data.cancel_reason || ''
    );
    const finalOrder = result?.order || result;
    if (!finalOrder) return res.status(404).json({ error: 'Order not found' });
    const previousStatus = result?.previous_status ?? existing.status;

    // Trigger automated notifications if status transitioned to target status
    if (previousStatus !== status) {
      if (status === 'processing') {
        triggerOrderNotifications(finalOrder, 'PAID');
      } else if (status === 'shipped') {
        triggerOrderNotifications(finalOrder, 'SHIPPED');
      } else if (status === 'completed') {
        triggerOrderNotifications(finalOrder, 'COMPLETED');
      }
    }

    return res.json(finalOrder);
  } catch (err: any) {
    const message = err.message || 'Gagal memperbarui status pesanan.';
    return res.status(/tidak ditemukan/i.test(message) ? 404 : /transisi|dibatalkan|alasan/i.test(message) ? 409 : 500)
      .json({ error: message });
  }
});

app.post('/api/orders/:id/payment-verification', authenticateAdmin, async (req: Request, res: Response) => {
  const parsed = PaymentVerificationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
  if (parsed.data.decision === 'reject' && !parsed.data.note) {
    return res.status(400).json({ error: 'Alasan penolakan bukti pembayaran wajib diisi.' });
  }
  try {
    const result = await verifyOrderPayment({
      order_id: req.params.id,
      approve: parsed.data.decision === 'approve',
      note: parsed.data.note
    });
    if (!result?.order) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    if (result.order.status === 'processing') triggerOrderNotifications(result.order, 'PAID');
    return res.json(result);
  } catch (err: any) {
    const message = err.message || 'Gagal memverifikasi pembayaran.';
    return res.status(/tidak ditemukan/i.test(message) ? 404 : /menunggu verifikasi|tidak ditemukan/i.test(message) ? 409 : 500)
      .json({ error: message });
  }
});

// Upload/Submit Payment Receipt (Public for clients to upload their transfer screenshot)
app.post(
  '/api/orders/:id/receipt',
  receiptUploadRateLimiter,
  express.raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '4mb' }),
  async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const parsed = ReceiptSchema.safeParse({ tracking_token: req.header('X-Tracking-Token') || '' });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const tracking_token = parsed.data.tracking_token;
  if (!Buffer.isBuffer(req.body)) {
    return res.status(400).json({ error: 'Bukti pembayaran harus dikirim sebagai file gambar.' });
  }
  const buffer = req.body as Buffer;
  const mimeType = req.header('Content-Type') || '';
  try {
    validateReceiptBuffer(buffer, mimeType);
  } catch (error) {
    return res.status(400).json({ error: error instanceof Error ? error.message : 'Bukti pembayaran tidak valid.' });
  }
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(tracking_token)) {
    return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
  }
  if (!isSupabaseEnabled || !supabase) {
    return res.status(503).json({ error: 'Penyimpanan bukti pembayaran privat belum dikonfigurasi.' });
  }

  try {
    const existingOrder = await getOrderById(req.params.id);
    if (!existingOrder || existingOrder.is_deleted) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    if (typeof existingOrder.tracking_token_hash !== 'string') {
      return res.status(403).json({ error: 'Kredensial kepemilikan pesanan tidak valid.' });
    }
    if (!verifyTrackingToken(tracking_token, existingOrder.tracking_token_hash)) {
      return res.status(403).json({ error: 'Token pelacakan tidak memiliki akses ke pesanan ini.' });
    }
    if (existingOrder.status !== 'awaiting_payment' || existingOrder.current_offer?.status !== 'accepted') {
      return res.status(409).json({ error: 'Bukti pembayaran hanya dapat diunggah untuk pesanan yang menunggu pembayaran.' });
    }
    if (existingOrder.payment_receipt_path) {
      return res.status(409).json({ error: 'Bukti pembayaran untuk pesanan ini sudah diterima dan sedang menunggu verifikasi.' });
    }

    const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
    const filePath = `receipts/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from('payment-receipts')
      .upload(filePath, buffer, { contentType: mimeType, upsert: false });
    if (uploadError) {
      const { error: cleanupError } = await supabase.storage.from('payment-receipts').remove([filePath]);
      if (cleanupError) {
        console.error(`[Upload Receipt] Failed to clean up possibly partial upload ${filePath}:`, cleanupError);
      }
      throw new Error(`Gagal mengunggah bukti pembayaran: ${uploadError.message}`);
    }
    const removeUnlinkedReceipt = async () => {
      const { error } = await supabase.storage.from('payment-receipts').remove([filePath]);
      if (error) throw new Error(`Gagal membersihkan bukti pembayaran yang tidak tertaut: ${error.message}`);
    };
    try {
      await submitOrderPayment({
        order_id: req.params.id,
        tracking_token_hash: hashTrackingToken(tracking_token),
        receipt_path: filePath
      });
    } catch (error) {
      let latestOrder;
      try {
        latestOrder = await getOrderById(req.params.id);
      } catch (verificationError) {
        console.error(`[Upload Receipt] Could not verify whether ${filePath} was linked; retaining the object:`, verificationError);
        throw error;
      }
      const paymentWasRecorded = latestOrder?.payment_records?.some((payment: any) =>
        payment.receipt_path === filePath && payment.status === 'submitted'
      );
      if (latestOrder?.payment_receipt_path === filePath && paymentWasRecorded) {
        return res.json({ success: true, payment_status: 'Menunggu verifikasi admin', status: 'payment_verification' });
      }
      await removeUnlinkedReceipt();
      throw error;
    }

    return res.json({ success: true, payment_status: 'Menunggu verifikasi admin', status: 'payment_verification' });
  } catch (err: any) {
    console.error('[Upload Receipt] Error:', err);
    const status = /token pelacakan|kepemilikan/i.test(err.message || '') ? 403 : 500;
    return res.status(status).json({ error: err.message || 'Gagal memproses unggahan bukti transfer.' });
  }
  }
);

app.get('/api/orders/:id/receipt', authenticateAdmin, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (!isSupabaseEnabled || !supabase) {
      return res.status(503).json({ error: 'Penyimpanan bukti pembayaran privat belum dikonfigurasi.' });
    }
    const order = await getOrderById(req.params.id);
    const receiptPath = order?.payment_receipt_path;
    if (!order || order.is_deleted || typeof receiptPath !== 'string' || !receiptPath.startsWith('receipts/')) {
      return res.status(404).json({ error: 'Bukti pembayaran privat tidak ditemukan atau belum dimigrasikan.' });
    }
    const { data, error } = await supabase.storage
      .from('payment-receipts')
      .createSignedUrl(receiptPath, 60);
    if (error) throw new Error(`Gagal membuat tautan aman: ${error.message}`);
    return res.json({ signed_url: data.signedUrl, expires_in: 60 });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Gagal mengambil bukti pembayaran.' });
  }
});

app.post('/api/orders/:id/tracking-token', authenticateAdmin, async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const order = await getOrderById(req.params.id);
    if (!order || order.is_deleted) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    const trackingToken = createTrackingToken();
    const updated = await setOrderTrackingTokenHash(req.params.id, hashTrackingToken(trackingToken));
    if (!updated) return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    return res.json({ tracking_token: trackingToken });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Gagal menerbitkan token pelacakan.' });
  }
});

// Delete Order (Admin restricted)
app.delete('/api/orders/:id', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const deleted = await deleteOrder(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    return res.json({ success: true, message: 'Pesanan berhasil dihapus.' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Restore Order (Admin restricted)
app.post('/api/orders/:id/restore', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const restored = await restoreOrder(req.params.id);
    if (!restored) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    return res.json({ success: true, message: 'Pesanan berhasil dikembalikan.' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Permanent Delete Order (Admin restricted - from trash bin)
app.delete('/api/orders/:id/permanent', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const deleted = await deleteOrderPermanently(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan.' });
    }
    return res.json({ success: true, message: 'Pesanan berhasil dihapus secara permanen.' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

/* ==========================================================================
   TESTIMONIALS ENDPOINTS
   ========================================================================== */

app.get('/api/testimonials', async (req: Request, res: Response) => {
  try {
    const testimonials = await getTestimonials();
    return res.json(testimonials);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.post('/api/testimonials', async (req: Request, res: Response) => {
  const parsed = TestimonialSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { customer_name, review, rating, image } = parsed.data;

  const defaultAvatar = 'https://images.unsplash.com/photo-1535713875002-d1d0cf377fde?auto=format&fit=crop&q=80&w=150';
  try {
    const created = await createTestimonial({
      customer_name,
      review,
      rating,
      image: image || defaultAvatar
    });
    return res.status(201).json(created);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

app.delete('/api/testimonials/:id', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const deleted = await deleteTestimonial(req.params.id);
    if (!deleted) {
      return res.status(404).json({ error: 'Testimonial not found' });
    }
    return res.json({ success: true, message: 'Testimonial deleted successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

/* ==========================================================================
   SALES ANALYTICS ENDPOINTS
   ========================================================================== */

app.get('/api/stats', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const stats = await getSalesStats();
    return res.json(stats);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});


app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  console.error('[DSI Server - Express Error]', err?.message || err);
  if (res.headersSent) {
    return next(err);
  }
  if (sendRateLimitUnavailable(err, res)) return;
  const status = err?.status || err?.statusCode || 500;
  return res.status(status).json({ error: err?.message || 'Terjadi kesalahan pada server.' });
});

/* ==========================================================================
   VITE DEV ENVIRONMENT MIDDLEWARE OR STATIC SERVING
   ========================================================================== */

async function bootstrap() {
  const isDev = process.env.NODE_ENV !== 'production';
  const httpServer = createHttpServer(app);

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        // Share the Express listener so Codespaces only needs to forward port 3000.
        // Vite otherwise opens a separate HMR socket on port 24678 in middleware mode.
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer }
      },
      appType: 'spa'
    });
    app.use(vite.middlewares);
    console.log('[DSI Server] Loaded Vite middleware for smooth development hot reloading.');
  } else {
    const distPath = join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req: Request, res: Response) => {
      res.sendFile(join(distPath, 'index.html'));
    });
    console.log('[DSI Server] Loaded Production assets from built static directory.');
  }

  const PORT = Number(process.env.PORT || 3000);
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[DSI Server] Premium Shopping active at http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  bootstrap().catch((err) => {
    console.error('Failed to bootstrap express server:', err);
  });
}
