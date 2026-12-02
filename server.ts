/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import express, { Request, Response, NextFunction } from 'express';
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
  hashPassword, 
  getAdminByUsername, 
  updateAdminPasswordHash,
  getProducts, 
  getProductById, 
  createProduct, 
  updateProduct, 
  deleteProduct,
  getLatestOrderCode,
  createOrder,
  decrementProductStock,
  createTrackingHistory,
  getAllOrders,
  getOrderByCode,
  getOrderById,
  getTrackingHistoryForOrder,
  updateOrderStatus,
  countTrackingHistory,
  updateOrderPaymentReceipt,
  deleteOrder,
  restoreOrder,
  deleteOrderPermanently,
  getTestimonials,
  createTestimonial,
  deleteTestimonial,
  isSupabaseEnabled,
  supabase,
  isFirebaseEnabled,
  fallbackToSqlite,
  getDbDiagnostics,
  autoSeedSupabase,
  getSalesStats
} from './server-lib/db.js';
import { triggerOrderNotifications } from './server-lib/notifications.js';

// Fail-fast validation of JWT_SECRET in production/Vercel; generate ephemeral random secret in dev if unset
const resolvedJwtSecret = (process.env.JWT_SECRET || '').trim();
if (!resolvedJwtSecret) {
  if (process.env.NODE_ENV === 'production' || process.env.VERCEL) {
    throw new Error("JWT_SECRET environment variable is required but not set.");
  }
  console.warn('[DSI Server] JWT_SECRET not set; using an ephemeral random secret for development.');
}
const JWT_SECRET = resolvedJwtSecret || crypto.randomBytes(32).toString('hex');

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

// 1. Helmet for secure headers (CSP, frameAncestors enabled for iframe preview compatibility)
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'", "*"],
      scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.tailwindcss.com"],
      styleSrc: ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
      fontSrc: ["'self'", "https://fonts.gstatic.com"],
      imgSrc: ["'self'", "data:", "*"],
      connectSrc: ["'self'", "*"],
      frameAncestors: ["*"], // MUST permit embedding in AI Studio preview iframe!
    }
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
    allowedOrigins.includes(origin) ||
    origin.endsWith('.run.app') ||
    origin.endsWith('.vercel.app');

  callback(null, {
    origin: isAllowed,
    credentials: true,
  });
}));

app.use(cookieParser());
app.use(express.json({ limit: '50mb' }));
app.use(express.urlencoded({ limit: '50mb', extended: true }));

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
  status: z.enum([
    'Waiting for Payment',
    'Paid',
    'Ordered',
    'In Transit',
    'Arrived in Indonesia',
    'Shipped',
    'Completed'
  ], { message: 'Status pesanan tidak valid' }),
  resi_number: z.string().trim().max(100).optional(),
  admin_notes: z.string().trim().max(1000).optional(),
});

const ReceiptSchema = z.object({
  payment_receipt: z.string().trim().min(20, 'Format bukti transfer (Base64 atau link gambar) tidak valid atau kosong.')
});

app.get('/api/db-status', (req: Request, res: Response) => {
  return res.json({
    isSupabaseEnabled,
    isFirebaseEnabled,
    fallbackToSqlite
  });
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
  validate: { trustProxy: false, xForwardedForHeader: false }
});

/* ==========================================================================
   ADMIN AUTHENTICATION ENDPOINTS
   ========================================================================== */

app.post('/api/admin/login', loginRateLimiter, async (req: Request, res: Response) => {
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

    // 2. Legacy Fallback check 2: Static SHA-256 legacy check for '0d5c0702df8f9f83659cf719ca3382711693dfbf15e12ec6800d11059f33bf4e'
    if (!isPasswordValid) {
      if (
        user.password_hash === '0d5c0702df8f9f83659cf719ca3382711693dfbf15e12ec6800d11059f33bf4e' &&
        password === 'JastipDesiRistanti123'
      ) {
        isPasswordValid = true;
        isLegacyMatch = true;
        console.log('[DSI Server] Legacy SHA256 match detected.');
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
    return res.status(500).json({ error: err.message });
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
  const parsed = OrderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { customer_name, whatsapp, customer_email, product_id, quantity, notes } = parsed.data;

  try {
    // Check product exists and has stock
    const product = await getProductById(product_id);
    if (!product) {
      return res.status(404).json({ error: 'Produk yang dipilih tidak ditemukan.' });
    }

    if (product.stock < quantity) {
      return res.status(400).json({ error: `Stok produk tidak mencukupi. Hanya tersisa ${product.stock} unit.` });
    }

    // Begin state changes
    const total_price = product.price * quantity;
    const order_id = 'order-' + Date.now();
    
    // Gen Order Code (e.g. BYDSI-0002)
    const lastOrderCode = await getLatestOrderCode();
    let nextNum = 1;
    if (lastOrderCode) {
      const match = lastOrderCode.match(/BYDSI-(\d+)/);
      if (match) {
        nextNum = parseInt(match[1], 10) + 1;
      }
    }
    const order_code = `BYDSI-${String(nextNum).padStart(4, '0')}`;
    const timestamp = new Date().toISOString();
    const initialStatus = 'Waiting for Payment';

    // Insert Order
    await createOrder({
      id: order_id,
      order_code,
      customer_name,
      whatsapp,
      customer_email,
      product: product.name,
      quantity,
      notes: notes || '',
      total_price,
      status: initialStatus,
      created_at: timestamp
    });

    // Decrement stock
    await decrementProductStock(product_id, quantity);

    // Create Initial Tracking History
    const history_id = 'track-' + Date.now();
    await createTrackingHistory({
      id: history_id,
      order_id,
      status: initialStatus,
      updated_at: timestamp
    });

    const createdOrder = await getOrderById(order_id);
    // Trigger automated notifications in background
    triggerOrderNotifications(createdOrder, 'create');

    return res.status(201).json(createdOrder);

  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Admin view all orders
app.get('/api/orders', authenticateAdmin, async (req: Request, res: Response) => {
  try {
    const orders = await getAllOrders();
    return res.json(orders);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Track order by order_code
app.get('/api/orders/track/:code', async (req: Request, res: Response) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const order = await getOrderByCode(code);
    
    if (!order) {
      return res.status(404).json({ error: `Order with tracking code "${code}" not found.` });
    }

    const history = await getTrackingHistoryForOrder(order.id);
    return res.json({ order, history });
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Print-friendly independent checkout receipt bypassing iframe limitation
app.get('/api/orders/print/:code', async (req: Request, res: Response) => {
  try {
    const code = req.params.code.trim().toUpperCase();
    const order = await getOrderByCode(code);
    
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
              <p class="text-sm text-slate-500 mt-2">Kode pesanan <strong>${escapeHtml(code)}</strong> tidak terdaftar dalam sistem basis data kami.</p>
              <button onclick="window.close()" class="mt-6 px-4 py-2 bg-pink-500 hover:bg-pink-600 text-white rounded-xl text-xs font-bold uppercase tracking-wider transition-all cursor-pointer">Tutup Halaman</button>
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
    const totalPriceNum = Number(order.total_price) || 0;
    const itemPrice = totalPriceNum / safeQty;
    const isUnpaid = order.status === 'Waiting for Payment';
    const safeOrderCode = escapeHtml(order.order_code);
    const safeCustomerName = escapeHtml(order.customer_name);
    const safeWhatsapp = escapeHtml(order.whatsapp);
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
          <button onclick="window.print()" class="flex-1 py-3 px-4 bg-gradient-to-r from-pink-500 to-rose-600 hover:from-pink-600 hover:to-rose-700 text-white rounded-2xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer flex items-center justify-center gap-2 shadow-md hover:shadow-lg active:scale-95">
            🖨️ Cetak / Simpan PDF
          </button>
          <button onclick="window.close()" class="py-3 px-4 bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 rounded-2xl font-bold text-xs uppercase tracking-wider transition-all cursor-pointer">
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

          <!-- Customer Data block -->
          <div class="space-y-1 text-slate-700">
            <p class="text-[9px] font-extrabold tracking-wider font-mono-custom text-slate-400 uppercase">Detil Klien:</p>
            <div class="text-xs space-y-0.5">
              <p class="font-bold uppercase">${safeCustomerName}</p>
              <p class="text-slate-500 font-mono-custom text-[11px]">+${safeWhatsapp}</p>
            </div>
          </div>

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
              <span>${isUnpaid ? 'TOTAL TAGIHAN:' : 'TOTAL DIBAYAR:'}</span>
              <span>Rp ${totalPriceNum.toLocaleString('id-ID')}</span>
            </div>
          </div>

          <!-- Decorative Line -->
          <div class="border-t border-dashed border-slate-200 my-4"></div>

          <!-- Payment Verification Shield -->
          ${isUnpaid ? `
          <div class="rounded-2xl border border-amber-200 bg-amber-50/70 p-3 text-center space-y-1">
            <div class="text-amber-600 font-extrabold tracking-widest text-[9.5px] font-mono-custom uppercase flex items-center justify-center gap-1">
              ⏳ PAYMENT STATUS: MENUNGGU PEMBAYARAN
            </div>
            <p class="text-[9.5px] leading-relaxed text-amber-800 font-light font-sans">
              Silakan selesaikan pembayaran ke Bank BCA 3221064061 a/n Dony Dwi Ristanto dan unggah bukti transfer pada halaman lacak pesanan.
            </p>
          </div>
          ` : `
          <div class="rounded-2xl border border-emerald-100 bg-emerald-50/50 p-3 text-center space-y-1">
            <div class="text-emerald-700 font-extrabold tracking-widest text-[9.5px] font-mono-custom uppercase flex items-center justify-center gap-1">
              🌟 PAYMENT STATUS: LUNAS 🌟
            </div>
            <p class="text-[9.5px] leading-relaxed text-emerald-800 font-light font-sans">
              Transaksi Anda aman. Bukti transfer telah tervalidasi dan diarsipkan secara permanen oleh tim verified DSI.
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

        <!-- Auto invocation script -->
        <script>
          window.onload = function() {
            // Wait slightly for fonts and rendering to build beautifully
            setTimeout(function() {
              window.print();
            }, 600);
          }
        </script>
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
    const timestamp = new Date().toISOString();
    
    // Fetch existing order details for potential tracking updates
    const existing = await getOrderById(req.params.id);
    if (!existing) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const nextResi = resi_number !== undefined ? resi_number : (existing.resi_number || '');
    const nextAdminNotes = admin_notes !== undefined ? admin_notes : (existing.admin_notes || '');

    await updateOrderStatus(req.params.id, status, nextResi, nextAdminNotes);
    
    // Add to tracking history only if status actually changed or history is empty
    const historyCount = await countTrackingHistory(req.params.id, status);
    if (existing.status !== status || historyCount === 0) {
      const history_id = 'track-' + Date.now() + '-' + Math.floor(Math.random() * 100);
      await createTrackingHistory({
        id: history_id,
        order_id: req.params.id,
        status,
        updated_at: timestamp
      });
    }

    const finalOrder = await getOrderById(req.params.id);

    // Trigger automated notifications if status transitioned to target status
    if (existing.status !== status) {
      if (status === 'Paid') {
        triggerOrderNotifications(finalOrder, 'PAID');
      } else if (status === 'Shipped') {
        triggerOrderNotifications(finalOrder, 'SHIPPED');
      } else if (status === 'Completed') {
        triggerOrderNotifications(finalOrder, 'COMPLETED');
      }
    }

    return res.json(finalOrder);
  } catch (err: any) {
    return res.status(500).json({ error: err.message });
  }
});

// Upload/Submit Payment Receipt (Public for clients to upload their transfer screenshot)
app.post('/api/orders/:id/receipt', async (req: Request, res: Response) => {
  const parsed = ReceiptSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { payment_receipt } = parsed.data;

  // Verify the target order exists and is not deleted before processing or uploading storage files
  try {
    const existingOrder = await getOrderById(req.params.id);
    if (!existingOrder || existingOrder.is_deleted) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
    }
  } catch (lookupErr: any) {
    return res.status(500).json({ error: lookupErr.message || 'Gagal memeriksa pesanan' });
  }

  // 1. Validate that the input is a valid base64 data URL
  const base64DataPattern = /^data:([^;]+);base64,(.+)$/;
  const match = payment_receipt.match(base64DataPattern);

  if (!match) {
    // If it's already an HTTPS URL, store directly
    let parsedUrl: URL | null = null;
    try {
      parsedUrl = new URL(payment_receipt);
    } catch {
      parsedUrl = null;
    }

    if (parsedUrl && parsedUrl.protocol === 'https:') {
      try {
        const updatedOrder = await updateOrderPaymentReceipt(req.params.id, payment_receipt);
        if (!updatedOrder) {
          return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
        }
        return res.json({ success: true, order: updatedOrder });
      } catch (err: any) {
        return res.status(500).json({ error: err.message });
      }
    }
    return res.status(400).json({ error: 'Format bukti transfer tidak valid. Harus berupa file gambar valid atau URL HTTPS.' });
  }

  const mimeType = match[1];
  const base64Data = match[2];

  // 2. Validate MIME type: jpeg, png, webp
  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp'];
  if (!allowedMimeTypes.includes(mimeType)) {
    return res.status(400).json({ error: 'Format gambar tidak didukung. Hanya menerima JPEG, PNG, dan WEBP.' });
  }

  // 3. Validate size: max 5MB
  const buffer = Buffer.from(base64Data, 'base64');
  const sizeInBytes = buffer.length;
  const maxSizeBytes = 5 * 1024 * 1024; // 5MB

  if (sizeInBytes === 0 || sizeInBytes > maxSizeBytes) {
    return res.status(400).json({ error: 'Ukuran file bukti transfer tidak valid atau melebihi batas maksimal 5MB.' });
  }

  try {
    let fileUrl = payment_receipt; // fallback to storing base64

    if (isSupabaseEnabled && supabase) {
      const fileExtension = mimeType.split('/')[1] || 'jpg';
      const safeOrderId = req.params.id.replace(/[^a-zA-Z0-9_-]/g, '');
      const fileName = `${safeOrderId}_${Date.now()}.${fileExtension}`;
      const filePath = `receipts/${fileName}`;

      // Upload to Supabase Storage bucket 'payment-receipts'
      const { error: uploadError } = await supabase.storage
        .from('payment-receipts')
        .upload(filePath, buffer, {
          contentType: mimeType,
          upsert: true
        });

      if (uploadError) {
        console.error('[Supabase Storage] Upload error details:', uploadError);
        throw new Error(`Gagal mengunggah berkas ke storage: ${uploadError.message}`);
      }

      // Get public URL
      const { data: { publicUrl } } = supabase.storage
        .from('payment-receipts')
        .getPublicUrl(filePath);

      fileUrl = publicUrl;
    }

    const updatedOrder = await updateOrderPaymentReceipt(req.params.id, fileUrl);
    if (!updatedOrder) {
      return res.status(404).json({ error: 'Pesanan tidak ditemukan' });
    }

    return res.json({ success: true, order: updatedOrder });
  } catch (err: any) {
    console.error('[Upload Receipt] Error:', err);
    return res.status(500).json({ error: err.message || 'Gagal memproses unggahan bukti transfer' });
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
  const status = err?.status || err?.statusCode || 500;
  return res.status(status).json({ error: err?.message || 'Terjadi kesalahan pada server.' });
});

/* ==========================================================================
   VITE DEV ENVIRONMENT MIDDLEWARE OR STATIC SERVING
   ========================================================================== */

async function bootstrap() {
  const isDev = process.env.NODE_ENV !== 'production';

  if (isDev) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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

  const PORT = 3000;
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[DSI Server] Premium Shopping active at http://0.0.0.0:${PORT}`);
  });
}

if (!process.env.VERCEL) {
  bootstrap().catch((err) => {
    console.error('Failed to bootstrap express server:', err);
  });
}
