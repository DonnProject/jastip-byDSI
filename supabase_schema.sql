-- =========================================================================
-- DATABASE SETUP & COMPLETE SEED SCRIPT FOR SUPABASE SQL EDITOR
-- =========================================================================
-- How to Use:
-- 1. Open your Supabase Dashboard (https://supabase.com).
-- 2. Select your Project -> Go to "SQL Editor" on the left sidebar.
-- 3. Click "New Query" -> Paste this entire script.
-- 4. Click "Run" (button in bottom-right/top-right).
--
-- Safe, additive schema setup. Back up the project before applying schema changes.
-- Server API access requires SUPABASE_SERVICE_ROLE_KEY; never expose it to the browser.
-- =========================================================================

-- =========================================================================
-- [DO NOT RUN] Destructive reset examples. Keep disabled; this script never drops customer data.
-- =========================================================================
-- If you want to wipe any old, corrupted tables and start fresh, remove the dashes (--)
-- from the lines below before running:

-- DROP TABLE IF EXISTS public.tracking_history CASCADE;
-- DROP TABLE IF EXISTS public.orders CASCADE;
-- DROP TABLE IF EXISTS public.products CASCADE;
-- DROP TABLE IF EXISTS public.admins CASCADE;
-- DROP TABLE IF EXISTS public.testimonials CASCADE;


-- =========================================================================
-- [PART A] CREATE SCHEMAS (IF NOT EXIST)
-- =========================================================================

-- 1. Create 'admins' table
CREATE TABLE IF NOT EXISTS public.admins (
  id TEXT PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL
);

-- 2. Create 'products' table
CREATE TABLE IF NOT EXISTS public.products (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT,
  price DOUBLE PRECISION NOT NULL,
  stock INTEGER NOT NULL,
  image TEXT NOT NULL
);

-- 3. Create 'orders' table
CREATE TABLE IF NOT EXISTS public.orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  whatsapp TEXT NOT NULL,
  customer_email TEXT,
  product TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  notes TEXT,
  total_price DOUBLE PRECISION NOT NULL,
  status TEXT NOT NULL,
  created_at TEXT NOT NULL,
  payment_receipt TEXT,
  payment_receipt_path TEXT,
  tracking_token_hash TEXT UNIQUE,
  resi_number TEXT,
  admin_notes TEXT,
  notifications_log JSONB DEFAULT '[]'::jsonb,
  is_deleted BOOLEAN DEFAULT FALSE
);

-- Ensure optional notification columns exist on pre-existing deployments
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS customer_email TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS notifications_log JSONB DEFAULT '[]'::jsonb;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS payment_receipt_path TEXT;
ALTER TABLE public.orders ADD COLUMN IF NOT EXISTS tracking_token_hash TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS orders_tracking_token_hash_key
  ON public.orders (tracking_token_hash) WHERE tracking_token_hash IS NOT NULL;
UPDATE public.orders
SET payment_receipt_path = substring(payment_receipt FROM '/storage/v1/object/public/payment-receipts/([^?]+)')
WHERE payment_receipt_path IS NULL
  AND payment_receipt ~ '/storage/v1/object/public/payment-receipts/';

-- 4. Create 'tracking_history' table
CREATE TABLE IF NOT EXISTS public.tracking_history (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  status TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- 5. Create 'testimonials' table
CREATE TABLE IF NOT EXISTS public.testimonials (
  id TEXT PRIMARY KEY,
  customer_name TEXT NOT NULL,
  review TEXT NOT NULL,
  rating INTEGER NOT NULL,
  image TEXT NOT NULL
);


-- API access is server-side only. RLS stays enabled with no anon/authenticated policies.
-- The server uses the service-role key and enforces admin/customer authorization.
ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tracking_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.testimonials ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
  table_policy RECORD;
BEGIN
  FOR table_policy IN
    SELECT tablename, policyname
    FROM pg_policies
    WHERE schemaname = 'public'
      AND tablename IN ('admins', 'products', 'orders', 'tracking_history', 'testimonials')
  LOOP
    EXECUTE format('DROP POLICY %I ON public.%I', table_policy.policyname, table_policy.tablename);
  END LOOP;
END $$;


-- =========================================================================
-- [PART C] INITIAL DATA SEEDING (ON CONFLICT DO NOTHING TO PREVENT DUPLICATES)
-- =========================================================================

-- Seed catalog only. Administrator accounts must be created with unique credentials.
INSERT INTO public.products (id, name, category, description, price, stock, image)
VALUES
  ('prod-001', 'Stanley Quencher H2.0 FlowState (40oz) - Pastel Pink', 'Stanley', 'The iconic Stanley Quencher in a stunning, bright pastel matte pink finish. Your perfect companion for premium all-day hydration. Comes with the modern FlowState™ 3-way lid.', 1150000, 12, '/pastel_pink_tumbler.png'),
  ('prod-002', 'Stanley Quencher H2.0 (40oz) - Limited Edition Floral Watercolor', 'Limited Edition', 'An elegant limited-edition Stanley tumbler adorned with exquisite blush pink watercolor florals. Features an insulated double-wall vacuum stainless steel design. Intricately numbered.', 1450000, 4, '/floral_watercolor_tumbler.png'),
  ('prod-003', 'Sakura Blossom Curated Gift Set Box', 'Gift Set', 'A beautifully-curated luxury boutique gift box. Includes a pastel pink tumbler, custom satin sleeping mask, vanilla orchid lavender aromatherapy candle, and a gold-stamped greeting card.', 1950000, 6, '/sakura_gift_box.png'),
  ('prod-004', 'Handcrafted Blush Pink Leather Crossbody Strap', 'Tumbler Accessories', 'Carry your luxury tumbler in ultimate hands-free style. Lovingly hand-cut from premium full-grain Italian leather in a soft rose blush color, featuring beautiful, heavy brass clips.', 380000, 20, '/pink_leather_strap.png'),
  ('prod-005', 'Stanley IceFlow Flip Straw Tumbler (30oz) - Soft Rose', 'Stanley', 'Designed for on-the-go luxury life. This beautiful soft rose tumbler features leakproof flip straw technology and an integrated folding carrying handle.', 1050000, 8, '/soft_rose_tumbler.png'),
  ('prod-006', 'Rose Gold Metallic Stanley Accessory Charm Set', 'Tumbler Accessories', 'Dazzle up your Stanley Quencher. Premium metallic rose-gold personalized name tag and matching silicon straw cover shaped like a beautiful pink cherry blossom blossom.', 180000, 15, '/rose_gold_charms.png')
ON CONFLICT (id) DO NOTHING;

-- =========================================================================
-- [PART D] PRIVATE PAYMENT RECEIPTS STORAGE
-- =========================================================================
INSERT INTO storage.buckets (id, name, public)
VALUES ('payment-receipts', 'payment-receipts', false)
ON CONFLICT (id) DO UPDATE SET public = false;

DROP POLICY IF EXISTS "Allow public read access" ON storage.objects;
DROP POLICY IF EXISTS "Allow public upload access" ON storage.objects;
DROP POLICY IF EXISTS "Public read payment receipts" ON storage.objects;
DROP POLICY IF EXISTS "Public upload payment receipts" ON storage.objects;

DO $$
DECLARE
  receipt_policy RECORD;
BEGIN
  FOR receipt_policy IN
    SELECT policyname
    FROM pg_policies
    WHERE schemaname = 'storage'
      AND tablename = 'objects'
      AND (COALESCE(qual, '') || COALESCE(with_check, '')) ILIKE '%payment-receipts%'
  LOOP
    EXECUTE format('DROP POLICY %I ON storage.objects', receipt_policy.policyname);
  END LOOP;
END $$;

DROP POLICY IF EXISTS "Deny client access to payment receipts" ON storage.objects;
CREATE POLICY "Deny client access to payment receipts"
ON storage.objects AS RESTRICTIVE
FOR ALL TO anon, authenticated
USING (bucket_id <> 'payment-receipts')
WITH CHECK (bucket_id <> 'payment-receipts');

-- Safe migration for existing order codes and atomic stock/order creation.
CREATE SEQUENCE IF NOT EXISTS public.orders_order_code_seq;
SELECT setval(
  'public.orders_order_code_seq',
  GREATEST(COALESCE((
    SELECT MAX((regexp_match(order_code, '^BYDSI-([0-9]+)$'))[1]::BIGINT)
    FROM public.orders
  ), 0) + 1, 1),
  false
);

CREATE OR REPLACE FUNCTION public.create_order_atomic(
  p_customer_name TEXT,
  p_whatsapp TEXT,
  p_customer_email TEXT,
  p_product_id TEXT,
  p_quantity INTEGER,
  p_notes TEXT,
  p_tracking_token_hash TEXT,
  p_created_at TEXT
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  selected_product public.products%ROWTYPE;
  created_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO selected_product
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produk tidak ditemukan.';
  END IF;
  IF p_quantity <= 0 OR selected_product.stock < p_quantity THEN
    RAISE EXCEPTION 'Stok produk tidak mencukupi.';
  END IF;

  UPDATE public.products
  SET stock = stock - p_quantity
  WHERE id = p_product_id;

  INSERT INTO public.orders (
    id, order_code, customer_name, whatsapp, customer_email, product,
    quantity, notes, total_price, status, created_at, is_deleted,
    payment_receipt_path, tracking_token_hash
  ) VALUES (
    gen_random_uuid()::TEXT,
    'BYDSI-' || lpad(nextval('public.orders_order_code_seq')::TEXT, 4, '0'),
    p_customer_name, p_whatsapp, NULLIF(p_customer_email, ''),
    selected_product.name, p_quantity, COALESCE(p_notes, ''),
    selected_product.price * p_quantity, 'Waiting for Payment',
    COALESCE(p_created_at, now()::TEXT), false, NULL, p_tracking_token_hash
  )
  RETURNING * INTO created_order;

  INSERT INTO public.tracking_history (id, order_id, status, updated_at)
  VALUES (
    gen_random_uuid()::TEXT,
    created_order.id,
    created_order.status,
    created_order.created_at
  );
  RETURN created_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_order_status(
  p_order_id TEXT,
  p_status TEXT,
  p_resi_number TEXT,
  p_admin_notes TEXT,
  p_updated_at TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  updated_order public.orders%ROWTYPE;
  previous_status TEXT;
BEGIN
  SELECT * INTO updated_order
  FROM public.orders
  WHERE id = p_order_id AND COALESCE(is_deleted, false) = false
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  previous_status := updated_order.status;
  UPDATE public.orders
  SET status = p_status,
      resi_number = COALESCE(p_resi_number, ''),
      admin_notes = COALESCE(p_admin_notes, '')
  WHERE id = p_order_id
  RETURNING * INTO updated_order;

  IF previous_status IS DISTINCT FROM p_status THEN
    INSERT INTO public.tracking_history (id, order_id, status, updated_at)
    VALUES (gen_random_uuid()::TEXT, p_order_id, p_status, p_updated_at);
  END IF;

  RETURN jsonb_build_object(
    'order', to_jsonb(updated_order),
    'previous_status', previous_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_update_order_status(TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_order_status(TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;

CREATE TABLE IF NOT EXISTS public.rate_limit_buckets (
  key_hash TEXT PRIMARY KEY,
  hits BIGINT NOT NULL CHECK (hits >= 0),
  reset_at TIMESTAMPTZ NOT NULL
);
ALTER TABLE public.rate_limit_buckets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.rate_limit_buckets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.rate_limit_buckets TO service_role;

CREATE OR REPLACE FUNCTION public.increment_rate_limit(p_key_hash TEXT, p_window_ms INTEGER)
RETURNS TABLE(total_hits BIGINT, reset_at TIMESTAMPTZ)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  now_at TIMESTAMPTZ := clock_timestamp();
BEGIN
  IF p_window_ms < 1 OR p_window_ms > 86400000 OR p_key_hash !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'Invalid rate-limit key or window.';
  END IF;

  INSERT INTO public.rate_limit_buckets AS bucket (key_hash, hits, reset_at)
  VALUES (p_key_hash, 1, now_at + (p_window_ms * interval '1 millisecond'))
  ON CONFLICT (key_hash) DO UPDATE
  SET hits = CASE WHEN bucket.reset_at <= now_at THEN 1 ELSE bucket.hits + 1 END,
      reset_at = CASE
        WHEN bucket.reset_at <= now_at THEN now_at + (p_window_ms * interval '1 millisecond')
        ELSE bucket.reset_at
      END
  RETURNING bucket.hits, bucket.reset_at INTO total_hits, reset_at;

  RETURN NEXT;
END;
$$;

CREATE OR REPLACE FUNCTION public.decrement_rate_limit(p_key_hash TEXT)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  DELETE FROM public.rate_limit_buckets
  WHERE key_hash = p_key_hash AND hits <= 1;
  UPDATE public.rate_limit_buckets
  SET hits = hits - 1
  WHERE key_hash = p_key_hash AND hits > 1;
END;
$$;

CREATE OR REPLACE FUNCTION public.reset_rate_limit(p_key_hash TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  DELETE FROM public.rate_limit_buckets WHERE key_hash = p_key_hash;
$$;

REVOKE ALL ON FUNCTION public.increment_rate_limit(TEXT, INTEGER) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.decrement_rate_limit(TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.reset_rate_limit(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.increment_rate_limit(TEXT, INTEGER) TO service_role;
GRANT EXECUTE ON FUNCTION public.decrement_rate_limit(TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.reset_rate_limit(TEXT) TO service_role;

