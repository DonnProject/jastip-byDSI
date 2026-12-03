/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { join } from 'path';
import { readFileSync, existsSync } from 'fs';
import crypto from 'crypto';
import dotenv from 'dotenv';
import { createClient } from '@supabase/supabase-js';
import { applicationDefault, cert, getApps, initializeApp } from 'firebase-admin/app';
import { getFirestore, type Firestore } from 'firebase-admin/firestore';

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

// Server-side Admin SDK access bypasses Firestore rules; never use the public client SDK here.
let db: Firestore | null = null;
export let isFirebaseEnabled = false;

try {
  let firebaseConfig: Record<string, any> | null = null;
  const configPath = join(process.cwd(), 'firebase-applet-config.json');

  if (existsSync(configPath)) {
    firebaseConfig = JSON.parse(readFileSync(configPath, 'utf8'));
  } else if (process.env.FIREBASE_CONFIG) {
    try {
      firebaseConfig = JSON.parse(process.env.FIREBASE_CONFIG);
    } catch (e: any) {
      console.error('[DSI Database] Failed to parse FIREBASE_CONFIG environment variable:', e.message || e);
    }
  } else {
    // Try individual environment variables
    const projectId = process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID;
    if (projectId) {
      firebaseConfig = {
        projectId,
        appId: process.env.FIREBASE_APP_ID || process.env.VITE_FIREBASE_APP_ID,
        apiKey: process.env.FIREBASE_API_KEY || process.env.VITE_FIREBASE_API_KEY,
        authDomain: process.env.FIREBASE_AUTH_DOMAIN || process.env.VITE_FIREBASE_AUTH_DOMAIN,
        firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID || process.env.VITE_FIREBASE_DATABASE_ID,
        storageBucket: process.env.FIREBASE_STORAGE_BUCKET || process.env.VITE_FIREBASE_STORAGE_BUCKET,
        messagingSenderId: process.env.FIREBASE_MESSAGING_SENDER_ID || process.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
      };
    }
  }

  const serviceAccountJson = process.env.FIREBASE_SERVICE_ACCOUNT;
  const serviceAccount = serviceAccountJson ? JSON.parse(serviceAccountJson) : null;
  const configuredProjectId = process.env.FIREBASE_PROJECT_ID || firebaseConfig?.projectId;
  if (serviceAccount?.project_id && configuredProjectId && serviceAccount.project_id !== configuredProjectId) {
    throw new Error('FIREBASE_PROJECT_ID does not match the Firebase service-account project_id.');
  }
  const projectId = configuredProjectId || serviceAccount?.project_id;
  if (!supabaseConfigured && projectId && !projectId.includes('placeholder')) {
    const existingApp = getApps().find((firebaseApp) => firebaseApp.name === 'jastip-server');
    const firebaseApp = existingApp || initializeApp({
      projectId: serviceAccount?.project_id || projectId,
      credential: serviceAccount ? cert(serviceAccount) : applicationDefault()
    }, 'jastip-server');
    const dbId = firebaseConfig?.firestoreDatabaseId || firebaseConfig?.databaseId || process.env.FIREBASE_DATABASE_ID;
    db = dbId && dbId !== '(default)' && dbId.trim() !== ''
      ? getFirestore(firebaseApp, dbId)
      : getFirestore(firebaseApp);
    db.settings({ ignoreUndefinedProperties: true });
    isFirebaseEnabled = true;
    console.log('[DSI Database] Firebase Admin Firestore activated. Database ID:', dbId || '(default)');
  } else if (supabaseConfigured) {
    console.log('[DSI Database] Firebase fallback disabled because Supabase is configured as the primary database.');
  } else {
    console.warn('[DSI Database] No valid Firebase configuration found (neither firebase-applet-config.json nor environment variables present).');
  }
} catch (err: any) {
  db = null;
  isFirebaseEnabled = false;
  console.error('[DSI Database] Firebase Admin initialization failed:', err.message || err);
}

type FirestoreConstraint = (query: any) => any;
const collection = (firestore: Firestore, name: string) => firestore.collection(name);
const doc = (firestore: Firestore, collectionName: string, id: string) => firestore.collection(collectionName).doc(id);
const getDoc = (reference: any): Promise<any> => reference.get();
const getDocs = (reference: any): Promise<any> => reference.get();
const setDoc = (reference: any, data: any, options?: any): Promise<any> => reference.set(data, options);
const deleteDoc = (reference: any): Promise<any> => reference.delete();
const where = (field: string, operator: any, value: any): FirestoreConstraint =>
  (target) => target.where(field, operator, value);
const orderBy = (field: string, direction?: 'asc' | 'desc'): FirestoreConstraint =>
  (target) => target.orderBy(field, direction);
const limit = (count: number): FirestoreConstraint => (target) => target.limit(count);
const query = (reference: any, ...constraints: FirestoreConstraint[]) =>
  constraints.reduce((target, constraint) => constraint(target), reference);
const runTransaction = <T>(firestore: Firestore, action: (transaction: any) => Promise<T>) =>
  firestore.runTransaction(action);

// Supabase is authoritative whenever configured; Firebase is only used when Supabase is not configured.
export const fallbackToSqlite = false;

function assertPersistentDatabase(): void {
  if (supabaseConfigured) {
    if (!isSupabaseEnabled || !supabase) {
      throw new Error('Configured Supabase is unavailable; the application will not use a local fallback.');
    }
    return;
  }
  if (!db) {
    throw new Error('No persistent database is configured; the operation was not accepted.');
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
  if (db) {
    const ref = db.collection('rate_limit_buckets').doc(keyHash);
    return db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      const now = new Date();
      const existing = snapshot.data();
      const currentResetTime = existing?.reset_at?.toDate?.() || existing?.reset_at;
      const expired = !currentResetTime || new Date(currentResetTime).getTime() <= now.getTime();
      const totalHits = expired ? 1 : Number(existing.hits) + 1;
      const resetTime = expired ? new Date(now.getTime() + windowMs) : new Date(currentResetTime);
      transaction.set(ref, { hits: totalHits, reset_at: resetTime });
      return { totalHits, resetTime };
    });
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
  if (db) {
    const ref = db.collection('rate_limit_buckets').doc(keyHash);
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists) return;
      const nextHits = Math.max(0, Number(snapshot.data()?.hits || 0) - 1);
      if (nextHits === 0) transaction.delete(ref);
      else transaction.update(ref, { hits: nextHits });
    });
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
  if (db) {
    await db.collection('rate_limit_buckets').doc(keyHash).delete();
    return;
  }
  throw new Error('No persistent database is configured for shared rate limiting.');
}

// Legacy in-memory fixtures are not used when persistent storage is unavailable.
export const inMemoryAdmins: any[] = [];

export const inMemoryProducts: any[] = [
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

export const inMemoryOrders: any[] = [];

export const inMemoryTrackingHistory: any[] = [];

export const inMemoryTestimonials: any[] = [];

let isSeedingInProgress = false;
let isAlreadySeededChecked = false;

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

export async function checkAndLazySeed() {
  assertPersistentDatabase();
}

/**
 * ADMINS ENDPOINTS
 */
export async function getAdminByUsername(username: string): Promise<any> {
  await checkAndLazySeed();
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const q = query(collection(db, 'admins'));
      const snap = await withTimeout(getDocs(q), 2500);
      let found: any = null;
      snap.forEach((docSnap) => {
        const d = docSnap.data();
        if (d.username && d.username.toLowerCase() === username.toLowerCase()) {
          found = { id: docSnap.id, ...d };
        }
      });
      if (found) return found;
    } catch (err: any) {
      console.error('[DSI Database - Firebase] getAdminByUsername error:', err.message || err);
      throw new Error(`Firebase admin lookup failed: ${err.message || err}`);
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

  if (db) {
    try {
      const docRef = doc(db, 'admins', adminId);
      await setDoc(docRef, { password_hash: newHash }, { merge: true });
      console.log(`[DSI Database - Firebase] Updated password_hash for admin ${adminId} successfully.`);
    } catch (err: any) {
      throw new Error(`Firebase admin password update failed: ${err.message || err}`);
    }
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
  await checkAndLazySeed();
  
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const ref = collection(db, 'products');
      let snap;
      if (category && category !== 'All') {
        const q = query(ref, where('category', '==', category));
        snap = await withTimeout(getDocs(q), 2500);
      } else {
        snap = await withTimeout(getDocs(ref), 2500);
      }

      const rawProducts: any[] = [];
      snap.forEach((docSnap) => {
        rawProducts.push({ id: docSnap.id, ...docSnap.data() });
      });

      return applyProductsFiltersAndSorting(rawProducts, search, minPrice, maxPrice, inStockOnly, sortBy);
    } catch (err: any) {
      throw new Error(`Firebase product query failed: ${err.message || err}`);
    }
  }

  throw new Error('No persistent database is configured for product listing.');
}

export async function getProductById(id: string): Promise<any> {
  await checkAndLazySeed();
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const docRef = doc(db, 'products', id);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        return { id: docSnap.id, ...docSnap.data() };
      }
    } catch (err) {
      throw new Error(`Firebase product lookup failed: ${(err as Error).message || err}`);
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const docRef = doc(db, 'products', id);
      await setDoc(docRef, pData);
      return pData;
    } catch (err) {
      throw new Error(`Firebase product creation failed: ${(err as Error).message || err}`);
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const docRef = doc(db, 'products', id);
      await setDoc(docRef, updateData, { merge: true });
      return { id, ...updateData };
    } catch (err) {
      throw new Error(`Firebase product update failed: ${(err as Error).message || err}`);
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const docRef = doc(db, 'products', id);
      await deleteDoc(docRef);
    } catch (err) {
      throw new Error(`Firebase product deletion failed: ${(err as Error).message || err}`);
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const q = query(
        collection(db, 'orders'),
        orderBy('created_at', 'desc'),
        limit(1)
      );
      const snap = await getDocs(q);
      if (!snap.empty) {
        const docSnap = snap.docs[0];
        return docSnap.data().order_code || null;
      }
    } catch (err) {
      console.warn('[DSI Database] getLatestOrderCode ordering failed, fetching all to sort in-memory:', err);
      try {
        const snap = await getDocs(collection(db, 'orders'));
        if (snap.empty) return null;
        const orders: any[] = [];
        snap.forEach(docSnap => {
          orders.push(docSnap.data());
        });
        orders.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
        return orders[0]?.order_code || null;
      } catch (innerErr) {
        throw new Error(`Firebase latest order-code lookup failed: ${(innerErr as Error).message || innerErr}`);
      }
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
  const initialStatus = 'Waiting for Payment';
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

  if (db) {
    try {
      const id = crypto.randomUUID();
      const orderRef = doc(db, 'orders', id);
      const productRef = doc(db, 'products', o.product_id);
      const historyRef = doc(db, 'tracking_history', crypto.randomUUID());
      for (let attempt = 0; attempt < 5; attempt++) {
        const orderCode = `BYDSI-${crypto.randomBytes(6).toString('hex').toUpperCase()}`;
        const orderCodeRef = doc(db, 'order_code_reservations', orderCode);
        let createdOrder: any;
        try {
          await runTransaction(db, async (transaction) => {
            const [productSnapshot, reservationSnapshot, matchingOrders] = await Promise.all([
              transaction.get(productRef),
              transaction.get(orderCodeRef),
              transaction.get(query(collection(db!, 'orders'), where('order_code', '==', orderCode)))
            ]);
            if (reservationSnapshot.exists || !matchingOrders.empty) {
              throw new Error('ORDER_CODE_COLLISION');
            }
            if (!productSnapshot.exists()) throw new Error('Produk tidak ditemukan.');
            const product = productSnapshot.data() as any;
            if (product.stock < o.quantity) throw new Error('Stok produk tidak mencukupi.');
            createdOrder = {
              id,
              order_code: orderCode,
              customer_name: o.customer_name,
              whatsapp: o.whatsapp,
              customer_email: o.customer_email || '',
              product: product.name,
              quantity: o.quantity,
              notes: o.notes,
              total_price: Number(product.price) * o.quantity,
              status: initialStatus,
              created_at: o.created_at,
              tracking_token_hash: o.tracking_token_hash,
              payment_receipt_path: null,
              is_deleted: false
            };
            transaction.update(productRef, { stock: product.stock - o.quantity });
            transaction.set(orderCodeRef, { order_id: id, order_code: orderCode, created_at: o.created_at });
            transaction.set(orderRef, createdOrder);
            transaction.set(historyRef, {
              id: historyRef.id,
              order_id: id,
              status: initialStatus,
              updated_at: o.created_at
            });
          });
          return createdOrder;
        } catch (err: any) {
          if (err?.message === 'ORDER_CODE_COLLISION') continue;
          throw err;
        }
      }
      throw new Error('Could not reserve a unique order code after several attempts.');
    } catch (err: any) {
      throw new Error(`Firebase could not save the order transaction: ${err.message || err}`);
    }
  }

  throw new Error('No persistent database is configured; the order was not accepted.');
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
      return data || [];
    } catch (err) {
      throw new Error(`Supabase order listing failed: ${(err as Error).message || err}`);
    }
  }

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const q = query(collection(db, 'orders'), orderBy('created_at', 'desc'));
      const snap = await getDocs(q);
      const orders: any[] = [];
      snap.forEach((docSnap) => {
        orders.push({ id: docSnap.id, ...docSnap.data() });
      });
      return orders;
    } catch (err) {
      console.warn('[DSI Database] getAllOrders sorting failed, trying direct scan:', err);
      try {
        const snap = await getDocs(collection(db, 'orders'));
        const orders: any[] = [];
        snap.forEach((docSnap) => {
          orders.push({ id: docSnap.id, ...docSnap.data() });
        });
        return orders.sort((a, b) => (b.created_at || '').localeCompare(a.created_at || ''));
      } catch (innerErr) {
        throw new Error(`Firebase order listing failed: ${(innerErr as Error).message || innerErr}`);
      }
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
      return order;
    } catch (err) {
      throw new Error(`Supabase order lookup failed: ${(err as Error).message || err}`);
    }
  }

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const q = query(collection(db, 'orders'), where('order_code', '==', cleanCode));
      const snap = await getDocs(q);
      if (!snap.empty) {
        const docSnap = snap.docs[0];
        const order: any = { id: docSnap.id, ...docSnap.data() };
        if (order.is_deleted) return null;
        return order;
      }
      
      // Case insensitive fallback over all docs
      const allSnap = await getDocs(collection(db, 'orders'));
      let found: any = null;
      allSnap.forEach((docSnap) => {
        const d = docSnap.data() as any;
        if (d.order_code && d.order_code.toUpperCase() === cleanCode) {
          if (!d.is_deleted) {
            found = { id: docSnap.id, ...d };
          }
        }
      });
      return found;
    } catch (err) {
      throw new Error(`Firebase order lookup failed: ${(err as Error).message || err}`);
    }
  }

  throw new Error('No persistent database is configured for order lookup.');
}

export async function getOrderByTrackingToken(trackingTokenHash: string): Promise<any> {
  await checkAndLazySeed();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase
      .from('orders')
      .select('*')
      .eq('tracking_token_hash', trackingTokenHash)
      .eq('is_deleted', false)
      .maybeSingle();
    if (error) throw new Error(`Supabase tracking lookup failed: ${error.message}`);
    return data || null;
  }
  if (db) {
    const result = await getDocs(query(
      collection(db, 'orders'),
      where('tracking_token_hash', '==', trackingTokenHash),
      limit(1)
    ));
    if (result.empty) return null;
    const order = { id: result.docs[0].id, ...result.docs[0].data() } as any;
    return order.is_deleted ? null : order;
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
  if (db) {
    const orderRef = doc(db, 'orders', id);
    const orderSnapshot = await getDoc(orderRef);
    if (!orderSnapshot.exists() || orderSnapshot.data().is_deleted) return false;
    await setDoc(orderRef, { tracking_token_hash: trackingTokenHash }, { merge: true });
    return true;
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
      return (data && data.length > 0) ? data[0] : null;
    } catch (err) {
      throw new Error(`Supabase order lookup failed: ${(err as Error).message || err}`);
    }
  }

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const docRef = doc(db, 'orders', id);
      const docSnap = await getDoc(docRef);
      if (docSnap.exists()) {
        return { id: docSnap.id, ...docSnap.data() };
      }
    } catch (err) {
      throw new Error(`Firebase order lookup failed: ${(err as Error).message || err}`);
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const q = query(
        collection(db, 'tracking_history'), 
        where('order_id', '==', orderId), 
        orderBy('updated_at', 'asc')
      );
      const snap = await getDocs(q);
      const history: any[] = [];
      snap.forEach((docSnap) => {
        history.push({ id: docSnap.id, ...docSnap.data() });
      });
      return history;
    } catch (err) {
      console.warn('[DSI Database] getTrackingHistoryForOrder sorting failed, falling back to memory sort:', err);
      try {
        const q = query(collection(db, 'tracking_history'), where('order_id', '==', orderId));
        const snap = await getDocs(q);
        const history: any[] = [];
        snap.forEach((docSnap) => {
          history.push({ id: docSnap.id, ...docSnap.data() });
        });
        return history.sort((a, b) => (a.updated_at || '').localeCompare(b.updated_at || ''));
      } catch (innerErr) {
        throw new Error(`Firebase tracking history query failed: ${(innerErr as Error).message || innerErr}`);
      }
    }
  }

  throw new Error('No persistent database is configured for tracking history.');
}

export async function updateOrderStatus(id: string, status: string, resi: string, notes: string): Promise<any> {
  assertPersistentDatabase();
  if (isSupabaseEnabled && supabase) {
    const { data, error } = await supabase.rpc('admin_update_order_status', {
      p_order_id: id,
      p_status: status,
      p_resi_number: resi,
      p_admin_notes: notes,
      p_updated_at: new Date().toISOString()
    });
    if (error) throw new Error(`Supabase status update failed: ${error.message}`);
    return data;
  }
  if (db) {
    const orderRef = doc(db, 'orders', id);
    let result: any;
    await runTransaction(db, async (transaction) => {
      const orderSnapshot = await transaction.get(orderRef);
      if (!orderSnapshot.exists()) throw new Error('Order not found.');
      const order = orderSnapshot.data() as any;
      const updateData = { status, resi_number: resi, admin_notes: notes };
      if (order.status !== status) {
        const historyRef = doc(db, 'tracking_history', crypto.randomUUID());
        transaction.set(historyRef, {
          id: historyRef.id,
          order_id: id,
          status,
          updated_at: new Date().toISOString()
        });
      }
      transaction.update(orderRef, updateData);
      result = { order: { id, ...order, ...updateData }, previous_status: order.status };
    });
    return result;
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const q = query(
        collection(db, 'tracking_history'),
        where('order_id', '==', orderId),
        where('status', '==', status)
      );
      const snap = await getDocs(q);
      return snap.size;
    } catch (err) {
      throw new Error(`Firebase tracking history count failed: ${(err as Error).message || err}`);
    }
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
  if (db) {
    const docRef = doc(db, 'orders', id);
    return runTransaction(db, async (transaction) => {
      const orderSnapshot = await transaction.get(docRef);
      if (
        !orderSnapshot.exists() ||
        orderSnapshot.data().is_deleted ||
        orderSnapshot.data().status !== 'Waiting for Payment' ||
        orderSnapshot.data().payment_receipt_path
      ) return null;
      transaction.update(docRef, { payment_receipt_path: paymentReceiptPath });
      return { id };
    });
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

  if (db) {
    try {
      const docRef = doc(db, 'orders', id);
      if (!(await getDoc(docRef)).exists()) return false;
      await setDoc(docRef, { is_deleted: true }, { merge: true });
    } catch (err) {
      throw new Error(`Firebase order deletion failed: ${(err as Error).message || err}`);
    }
    return true;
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

  if (db) {
    try {
      const docRef = doc(db, 'orders', id);
      if (!(await getDoc(docRef)).exists()) return false;
      await setDoc(docRef, { is_deleted: false }, { merge: true });
    } catch (err) {
      throw new Error(`Firebase order restoration failed: ${(err as Error).message || err}`);
    }
    return true;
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

  if (db) {
    try {
      const docRef = doc(db, 'orders', id);
      if (!(await getDoc(docRef)).exists()) return false;
      await deleteDoc(docRef);
    } catch (err) {
      throw new Error(`Firebase permanent order deletion failed: ${(err as Error).message || err}`);
    }
    return true;
  }

  throw new Error('No persistent database is configured for permanent order deletion.');
}

/**
 * TESTIMONIALS ENDPOINTS
 */
export async function getTestimonials(): Promise<any[]> {
  await checkAndLazySeed();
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const q = query(collection(db, 'testimonials'), orderBy('customer_name', 'asc'));
      const snap = await withTimeout(getDocs(q), 2500);
      const testimonials: any[] = [];
      snap.forEach((docSnap) => {
        testimonials.push({ id: docSnap.id, ...docSnap.data() });
      });
      return testimonials;
    } catch (err: any) {
      console.warn('[DSI Database] getTestimonials sorting failed, trying direct scan:', err.message || err);
      try {
        const snap = await withTimeout(getDocs(collection(db, 'testimonials')), 2500);
        const testimonials: any[] = [];
        snap.forEach((docSnap) => {
          testimonials.push({ id: docSnap.id, ...docSnap.data() });
        });
        return testimonials.sort((a, b) => (a.customer_name || '').localeCompare(b.customer_name || ''));
      } catch (innerErr: any) {
        throw new Error(`Firebase testimonials query failed: ${innerErr.message || innerErr}`);
      }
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const docRef = doc(db, 'testimonials', id);
      await setDoc(docRef, tData);
      return tData;
    } catch (err) {
      throw new Error(`Firebase testimonial creation failed: ${(err as Error).message || err}`);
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

  // Fallback to Firebase Firestore
  if (db) {
    try {
      const docRef = doc(db, 'testimonials', id);
      await deleteDoc(docRef);
    } catch (err) {
      throw new Error(`Firebase testimonial deletion failed: ${(err as Error).message || err}`);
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

  // 2. Seed Firebase Firestore if active & empty
  if (db && !supabaseConfigured) {
    try {
      if (force) {
        console.warn('[DSI Database] Destructive force seeding is disabled; existing database records will be preserved.');
      }

      // Seed catalog only when the configured catalog is empty.
      const productRef = collection(db, 'products');
      const productSnap = await getDocs(query(productRef, limit(1)));
      const isFreshProducts = productSnap.empty;

      if (isFreshProducts) {
        console.log('[DSI Database] Melakukan seed data katalog jastip awal di Firebase Firestore...');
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
        for (const p of seedProducts) {
          await setDoc(doc(db, 'products', p.id), p);
        }
      }

      console.log('[DSI Database] Proses pengecekan & seeding Firebase selesai dengan aman! Cloud NoSQL database siap pakai penuh.');
    } catch (err: any) {
      throw new Error(`Firebase seeding failed: ${err.message || err}`);
    }
  }
}

/**
 * DATABASE DIAGNOSTICS FOR SUPPORT PANEL
 */
export async function getDbDiagnostics() {
  const result = {
    isSupabaseEnabled,
    isFirebaseEnabled,
    supabaseUrlConfigured: !!supabaseUrl,
    supabaseServiceRoleKeyConfigured: !!supabaseKey,
    fallbackToSqlite: false,
    isVercel: !!process.env.VERCEL,
    supabaseConnectionStatus: 'connected_and_healthy',
    supabaseError: null as string | null,
    sqliteType: 'none',
    catalogCount: 0
  };

  const hasConfig = !!(supabaseUrl && supabaseKey && supabase);
  if (supabaseConfigured && hasConfig) {
    try {
      const { data, error } = await supabase.from('products').select('id').limit(1);
      if (error) throw error;
      result.supabaseConnectionStatus = 'connected_and_healthy';
      result.catalogCount = data ? data.length : 0;
      isSupabaseEnabled = true; // Auto self-heal: enable Supabase if tables / connection restored!
    } catch (err: any) {
      result.supabaseConnectionStatus = 'error';
      result.supabaseError = err?.message || String(err);
      if (!hasSupabaseConfig) isSupabaseEnabled = false;
    }
    // Update the returned state to reflect verified health
    result.isSupabaseEnabled = isSupabaseEnabled;
  } else if (!supabaseConfigured && db) {
    try {
      const snap = await getDocs(collection(db, 'products'));
      result.supabaseConnectionStatus = 'connected_and_healthy';
      result.catalogCount = snap.size;
    } catch (err: any) {
      result.supabaseConnectionStatus = 'error';
      result.supabaseError = err?.message || String(err);
    }
  } else if (supabaseConfigured) {
    result.supabaseConnectionStatus = 'error';
    result.supabaseError = 'Configured Supabase is unavailable.';
  } else {
    result.supabaseConnectionStatus = 'disabled';
  }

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
    'Waiting for Payment': 0,
    'Paid': 0,
    'Ordered': 0,
    'In Transit': 0,
    'Arrived in Indonesia': 0,
    'Shipped': 0,
    'Completed': 0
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
    totalRevenue += order.total_price;

    const orderDate = new Date(order.created_at);
    const isValidDate = !Number.isNaN(orderDate.getTime());

    // Monthly comparisons
    if (isValidDate) {
      const oYear = orderDate.getFullYear();
      const oMonth = orderDate.getMonth();
      if (oYear === currentYear && oMonth === currentMonth) {
        currentMonthRevenue += order.total_price;
        currentMonthOrders += 1;
      } else if (oYear === prevYear && oMonth === prevMonth) {
        previousMonthRevenue += order.total_price;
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
        dayData.revenue += order.total_price;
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
    monthData.revenue += order.total_price;
    monthsMap.set(monthStr, monthData);

    // Group by category based on mapped product category
    const matchedCategory = productMap.get(order.product) || 'Other';
    categoryMap.set(matchedCategory, (categoryMap.get(matchedCategory) || 0) + Number(order.quantity));

    // Group by popular products
    const currentPop = popularMap.get(order.product) || { salesCount: 0, revenue: 0 };
    currentPop.salesCount += Number(order.quantity);
    currentPop.revenue += order.total_price;
    popularMap.set(order.product, currentPop);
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

  if (db) {
    try {
      const docRef = doc(db, 'orders', id);
      const snap = await getDoc(docRef);
      if (!snap.exists()) throw new Error('Order not found while recording notification status.');
      let firestoreLogs: string[] = [];
      const d = snap.data();
      if (d && Array.isArray(d.notifications_log)) {
        firestoreLogs = d.notifications_log;
      }
      firestoreLogs.push(formattedLog);
      await setDoc(docRef, { notifications_log: firestoreLogs }, { merge: true });
      return firestoreLogs;
    } catch (err) {
      throw new Error(`Firebase notification log update failed: ${(err as Error).message || err}`);
    }
  }

  throw new Error('No persistent database is configured for notification logging.');
}

// Database is lazily seeded during the first checkAndLazySeed call

