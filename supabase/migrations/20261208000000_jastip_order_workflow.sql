-- Additive migration for the customer request -> offer -> payment -> fulfillment flow.
-- Apply after supabase_schema.sql. Existing orders and tracking history are retained.

ALTER TABLE public.orders
  ADD COLUMN IF NOT EXISTS product_id TEXT,
  ADD COLUMN IF NOT EXISTS estimated_unit_price DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS final_total DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS current_offer_id TEXT,
  ADD COLUMN IF NOT EXISTS payment_status TEXT NOT NULL DEFAULT 'not_submitted',
  ADD COLUMN IF NOT EXISTS payment_rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS payment_verified_at TEXT,
  ADD COLUMN IF NOT EXISTS customer_response_at TEXT,
  ADD COLUMN IF NOT EXISTS cancel_reason TEXT,
  ADD COLUMN IF NOT EXISTS legacy_status TEXT;

CREATE TABLE IF NOT EXISTS public.order_items (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  product_id TEXT,
  product_name_snapshot TEXT NOT NULL,
  product_category_snapshot TEXT,
  product_image_snapshot TEXT,
  estimated_unit_price DOUBLE PRECISION NOT NULL CHECK (estimated_unit_price >= 0),
  requested_quantity INTEGER NOT NULL CHECK (requested_quantity > 0),
  created_at TEXT NOT NULL,
  UNIQUE (order_id)
);

CREATE TABLE IF NOT EXISTS public.order_offers (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version > 0),
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  actual_unit_price DOUBLE PRECISION NOT NULL CHECK (actual_unit_price >= 0),
  jastip_fee DOUBLE PRECISION NOT NULL CHECK (jastip_fee >= 0),
  additional_fee DOUBLE PRECISION NOT NULL CHECK (additional_fee >= 0),
  final_total DOUBLE PRECISION NOT NULL CHECK (final_total >= 0),
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'superseded')),
  created_at TEXT NOT NULL,
  responded_at TEXT,
  UNIQUE (order_id, version)
);

CREATE TABLE IF NOT EXISTS public.payment_records (
  id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE CASCADE,
  amount DOUBLE PRECISION NOT NULL CHECK (amount >= 0),
  status TEXT NOT NULL CHECK (status IN ('submitted', 'verified', 'rejected')),
  receipt_path TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL,
  verified_at TEXT
);

ALTER TABLE public.orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.order_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_records ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.order_items, public.order_offers, public.payment_records FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.order_items, public.order_offers, public.payment_records TO service_role;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_current_offer_id_fkey') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_current_offer_id_fkey
      FOREIGN KEY (current_offer_id) REFERENCES public.order_offers(id);
  END IF;
END $$;

-- Preserve legacy product names/prices from the order row instead of using today's catalog values.
INSERT INTO public.order_items (
  id, order_id, product_id, product_name_snapshot, estimated_unit_price, requested_quantity, created_at
)
SELECT
  'legacy-item-' || md5(o.id), o.id, o.product_id, o.product,
  CASE WHEN o.quantity > 0 THEN o.total_price / o.quantity ELSE o.total_price END,
  GREATEST(o.quantity, 1), o.created_at
FROM public.orders o
WHERE NOT EXISTS (SELECT 1 FROM public.order_items i WHERE i.order_id = o.id)
ON CONFLICT (order_id) DO NOTHING;

-- Old orders that had already reached payment were treated as accepted at the catalog price.
INSERT INTO public.order_offers (
  id, order_id, version, quantity, actual_unit_price, jastip_fee, additional_fee,
  final_total, notes, status, created_at, responded_at
)
SELECT
  'legacy-offer-' || md5(o.id), o.id, 1, GREATEST(o.quantity, 1),
  CASE WHEN o.quantity > 0 THEN o.total_price / o.quantity ELSE o.total_price END,
  0, 0, o.total_price, 'Penawaran lama dimigrasikan dari harga katalog sebelumnya.',
  'accepted', o.created_at, o.created_at
FROM public.orders o
WHERE o.status IN ('Waiting for Payment', 'Paid', 'Ordered', 'In Transit', 'Arrived in Indonesia', 'Shipped', 'Completed')
  AND o.current_offer_id IS NULL
ON CONFLICT (order_id, version) DO NOTHING;

UPDATE public.orders o
SET current_offer_id = 'legacy-offer-' || md5(o.id),
    estimated_unit_price = COALESCE(o.estimated_unit_price,
      CASE WHEN o.quantity > 0 THEN o.total_price / o.quantity ELSE o.total_price END),
    final_total = COALESCE(o.final_total, o.total_price)
WHERE o.current_offer_id IS NULL
  AND EXISTS (SELECT 1 FROM public.order_offers f WHERE f.id = 'legacy-offer-' || md5(o.id));

-- Backfill legacy statuses without deleting their history rows or order data.
UPDATE public.orders
SET status = CASE
  WHEN status = 'Waiting for Payment' AND payment_receipt_path IS NOT NULL THEN 'payment_verification'
  WHEN status = 'Waiting for Payment' THEN 'awaiting_payment'
  WHEN status IN ('Paid', 'Ordered', 'In Transit', 'Arrived in Indonesia') THEN 'processing'
  WHEN status = 'Shipped' THEN 'shipped'
  WHEN status = 'Completed' THEN 'completed'
  WHEN lower(status) IN ('cancelled', 'canceled', 'dibatalkan') THEN 'cancelled'
  ELSE status
END
WHERE status IN ('Waiting for Payment', 'Paid', 'Ordered', 'In Transit', 'Arrived in Indonesia', 'Shipped', 'Completed')
   OR lower(status) IN ('cancelled', 'canceled', 'dibatalkan');

-- Keep any unrecognized historical label for audit, and place it in the safest
-- reviewable state so the workflow constraint does not block future updates.
UPDATE public.orders
SET legacy_status = COALESCE(legacy_status, status),
    status = 'pending_confirmation'
WHERE status NOT IN (
  'pending_confirmation', 'awaiting_approval', 'awaiting_payment',
  'payment_verification', 'processing', 'shipped', 'completed', 'cancelled'
);

UPDATE public.tracking_history
SET status = CASE
  WHEN status = 'Waiting for Payment' AND EXISTS (
    SELECT 1 FROM public.orders o
    WHERE o.id = tracking_history.order_id AND o.payment_receipt_path IS NOT NULL
  ) THEN 'payment_verification'
  WHEN status = 'Waiting for Payment' THEN 'awaiting_payment'
  WHEN status IN ('Paid', 'Ordered', 'In Transit', 'Arrived in Indonesia') THEN 'processing'
  WHEN status = 'Shipped' THEN 'shipped'
  WHEN status = 'Completed' THEN 'completed'
  WHEN lower(status) IN ('cancelled', 'canceled', 'dibatalkan') THEN 'cancelled'
  ELSE status
END
WHERE status IN ('Waiting for Payment', 'Paid', 'Ordered', 'In Transit', 'Arrived in Indonesia', 'Shipped', 'Completed')
   OR lower(status) IN ('cancelled', 'canceled', 'dibatalkan');

UPDATE public.tracking_history
SET status = 'pending_confirmation'
WHERE status NOT IN (
  'pending_confirmation', 'awaiting_approval', 'awaiting_payment',
  'payment_verification', 'processing', 'shipped', 'completed', 'cancelled'
);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'orders_workflow_status_check') THEN
    ALTER TABLE public.orders
      ADD CONSTRAINT orders_workflow_status_check CHECK (status IN (
        'pending_confirmation', 'awaiting_approval', 'awaiting_payment',
        'payment_verification', 'processing', 'shipped', 'completed', 'cancelled'
      )) NOT VALID;
  END IF;
END $$;

UPDATE public.orders
SET payment_status = CASE
  WHEN payment_receipt_path IS NOT NULL AND status = 'payment_verification' THEN 'submitted'
  WHEN status IN ('processing', 'shipped', 'completed') THEN 'verified'
  ELSE payment_status
END;

INSERT INTO public.payment_records (id, order_id, amount, status, receipt_path, created_at, verified_at)
SELECT 'legacy-payment-' || md5(o.id), o.id, COALESCE(o.final_total, o.total_price),
       CASE WHEN o.payment_status = 'verified' THEN 'verified' ELSE 'submitted' END,
       o.payment_receipt_path, o.created_at,
       CASE WHEN o.payment_status = 'verified' THEN o.created_at ELSE NULL END
FROM public.orders o
WHERE (o.payment_receipt_path IS NOT NULL OR o.payment_status = 'verified')
  AND NOT EXISTS (SELECT 1 FROM public.payment_records p WHERE p.order_id = o.id);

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
  request_time TEXT := COALESCE(p_created_at, now()::TEXT);
BEGIN
  SELECT * INTO selected_product FROM public.products WHERE id = p_product_id FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Produk tidak ditemukan.'; END IF;
  IF p_quantity <= 0 OR p_quantity > 50 THEN RAISE EXCEPTION 'Jumlah pesanan tidak valid.'; END IF;

  INSERT INTO public.orders (
    id, order_code, customer_name, whatsapp, customer_email, product, product_id,
    quantity, notes, total_price, estimated_unit_price, status, created_at,
    is_deleted, payment_receipt_path, tracking_token_hash, payment_status
  ) VALUES (
    gen_random_uuid()::TEXT,
    'BYDSI-' || lpad(nextval('public.orders_order_code_seq')::TEXT, 4, '0'),
    p_customer_name, p_whatsapp, NULLIF(p_customer_email, ''), selected_product.name,
    selected_product.id, p_quantity, COALESCE(p_notes, ''), selected_product.price * p_quantity,
    selected_product.price, 'pending_confirmation', request_time, false, NULL,
    p_tracking_token_hash, 'not_submitted'
  ) RETURNING * INTO created_order;

  INSERT INTO public.order_items (
    id, order_id, product_id, product_name_snapshot, product_category_snapshot,
    product_image_snapshot, estimated_unit_price, requested_quantity, created_at
  ) VALUES (
    gen_random_uuid()::TEXT, created_order.id, selected_product.id, selected_product.name,
    selected_product.category, selected_product.image, selected_product.price, p_quantity, request_time
  );

  INSERT INTO public.tracking_history (id, order_id, status, updated_at)
  VALUES (gen_random_uuid()::TEXT, created_order.id, created_order.status, request_time);
  RETURN created_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_create_order_offer(
  p_order_id TEXT,
  p_actual_unit_price DOUBLE PRECISION,
  p_available_quantity INTEGER,
  p_jastip_fee DOUBLE PRECISION,
  p_additional_fee DOUBLE PRECISION,
  p_notes TEXT,
  p_updated_at TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_order public.orders%ROWTYPE;
  created_offer public.order_offers%ROWTYPE;
  previous_status TEXT;
  next_version INTEGER;
  total_amount DOUBLE PRECISION;
BEGIN
  SELECT * INTO target_order FROM public.orders
  WHERE id = p_order_id AND COALESCE(is_deleted, false) = false FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan tidak ditemukan.'; END IF;
  IF target_order.status NOT IN ('pending_confirmation', 'awaiting_approval') THEN
    RAISE EXCEPTION 'Penawaran hanya dapat dibuat untuk pesanan yang menunggu konfirmasi atau persetujuan.';
  END IF;
  IF p_actual_unit_price < 0 OR p_jastip_fee < 0 OR p_additional_fee < 0 OR
     p_available_quantity < 1 OR p_available_quantity > target_order.quantity THEN
    RAISE EXCEPTION 'Harga, biaya, atau jumlah tersedia tidak valid.';
  END IF;
  total_amount := p_actual_unit_price * p_available_quantity + p_jastip_fee + p_additional_fee;
  IF total_amount > 9007199254740991 THEN RAISE EXCEPTION 'Total penawaran melebihi batas yang didukung.'; END IF;

  previous_status := target_order.status;
  UPDATE public.order_offers SET status = 'superseded'
  WHERE order_id = p_order_id AND status = 'pending';
  SELECT COALESCE(MAX(version), 0) + 1 INTO next_version
  FROM public.order_offers WHERE order_id = p_order_id;

  INSERT INTO public.order_offers (
    id, order_id, version, quantity, actual_unit_price, jastip_fee,
    additional_fee, final_total, notes, status, created_at
  ) VALUES (
    gen_random_uuid()::TEXT, p_order_id, next_version, p_available_quantity,
    p_actual_unit_price, p_jastip_fee, p_additional_fee, total_amount,
    COALESCE(p_notes, ''), 'pending', COALESCE(p_updated_at, now()::TEXT)
  ) RETURNING * INTO created_offer;

  UPDATE public.orders SET
    current_offer_id = created_offer.id,
    final_total = total_amount,
    total_price = total_amount,
    status = 'awaiting_approval',
    payment_status = 'not_submitted'
  WHERE id = p_order_id;

  IF previous_status IS DISTINCT FROM 'awaiting_approval' THEN
    INSERT INTO public.tracking_history (id, order_id, status, updated_at)
    VALUES (gen_random_uuid()::TEXT, p_order_id, 'awaiting_approval', COALESCE(p_updated_at, now()::TEXT));
  END IF;

  RETURN jsonb_build_object('order', (SELECT to_jsonb(o) FROM public.orders o WHERE o.id = p_order_id), 'offer', to_jsonb(created_offer));
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_respond_to_order_offer(
  p_order_id TEXT,
  p_tracking_token_hash TEXT,
  p_offer_id TEXT,
  p_accept BOOLEAN,
  p_updated_at TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_order public.orders%ROWTYPE;
  target_offer public.order_offers%ROWTYPE;
  next_status TEXT;
BEGIN
  SELECT * INTO target_order FROM public.orders
  WHERE id = p_order_id AND tracking_token_hash = p_tracking_token_hash
    AND COALESCE(is_deleted, false) = false FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan tidak ditemukan.'; END IF;
  IF target_order.status <> 'awaiting_approval' OR target_order.current_offer_id <> p_offer_id THEN
    RAISE EXCEPTION 'Penawaran sudah berubah atau tidak lagi menunggu persetujuan.';
  END IF;
  SELECT * INTO target_offer FROM public.order_offers
  WHERE id = p_offer_id AND order_id = p_order_id AND status = 'pending' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Penawaran tidak tersedia.'; END IF;

  next_status := CASE WHEN p_accept THEN 'awaiting_payment' ELSE 'cancelled' END;
  UPDATE public.order_offers SET
    status = CASE WHEN p_accept THEN 'accepted' ELSE 'declined' END,
    responded_at = COALESCE(p_updated_at, now()::TEXT)
  WHERE id = p_offer_id;
  UPDATE public.orders SET
    status = next_status,
    customer_response_at = COALESCE(p_updated_at, now()::TEXT),
    cancel_reason = CASE WHEN p_accept THEN cancel_reason ELSE 'Customer declined the price offer.' END
  WHERE id = p_order_id;
  INSERT INTO public.tracking_history (id, order_id, status, updated_at)
  VALUES (gen_random_uuid()::TEXT, p_order_id, next_status, COALESCE(p_updated_at, now()::TEXT));
  RETURN jsonb_build_object('order', (SELECT to_jsonb(o) FROM public.orders o WHERE o.id = p_order_id), 'offer', (SELECT to_jsonb(f) FROM public.order_offers f WHERE f.id = p_offer_id));
END;
$$;

CREATE OR REPLACE FUNCTION public.customer_cancel_order(
  p_order_id TEXT,
  p_tracking_token_hash TEXT,
  p_reason TEXT,
  p_updated_at TEXT
)
RETURNS public.orders
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_order public.orders%ROWTYPE;
BEGIN
  SELECT * INTO target_order FROM public.orders
  WHERE id = p_order_id AND tracking_token_hash = p_tracking_token_hash
    AND COALESCE(is_deleted, false) = false FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan tidak ditemukan.'; END IF;
  IF target_order.status NOT IN ('pending_confirmation', 'awaiting_approval', 'awaiting_payment') OR
     target_order.payment_status IN ('submitted', 'verified') THEN
    RAISE EXCEPTION 'Pesanan tidak dapat dibatalkan pada tahap ini.';
  END IF;
  UPDATE public.order_offers SET status = 'declined', responded_at = COALESCE(p_updated_at, now()::TEXT)
  WHERE id = target_order.current_offer_id AND status = 'pending';
  UPDATE public.orders SET status = 'cancelled', cancel_reason = COALESCE(NULLIF(p_reason, ''), 'Customer requested cancellation.')
  WHERE id = p_order_id RETURNING * INTO target_order;
  INSERT INTO public.tracking_history (id, order_id, status, updated_at)
  VALUES (gen_random_uuid()::TEXT, p_order_id, 'cancelled', COALESCE(p_updated_at, now()::TEXT));
  RETURN target_order;
END;
$$;

CREATE OR REPLACE FUNCTION public.submit_order_payment(
  p_order_id TEXT,
  p_tracking_token_hash TEXT,
  p_receipt_path TEXT,
  p_updated_at TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_order public.orders%ROWTYPE;
  payment public.payment_records%ROWTYPE;
BEGIN
  SELECT * INTO target_order FROM public.orders
  WHERE id = p_order_id AND tracking_token_hash = p_tracking_token_hash
    AND COALESCE(is_deleted, false) = false FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan tidak ditemukan.'; END IF;
  IF target_order.status <> 'awaiting_payment' OR target_order.payment_status NOT IN ('not_submitted', 'rejected') OR
     target_order.current_offer_id IS NULL OR target_order.final_total IS NULL THEN
    RAISE EXCEPTION 'Pembayaran hanya dapat dikirim setelah penawaran disetujui.';
  END IF;
  IF p_receipt_path IS NULL OR p_receipt_path !~ '^receipts/[A-Za-z0-9._-]+$' THEN
    RAISE EXCEPTION 'Referensi bukti pembayaran tidak valid.';
  END IF;

  INSERT INTO public.payment_records (id, order_id, amount, status, receipt_path, created_at)
  VALUES (gen_random_uuid()::TEXT, p_order_id, target_order.final_total, 'submitted', p_receipt_path, COALESCE(p_updated_at, now()::TEXT))
  RETURNING * INTO payment;
  UPDATE public.orders SET
    status = 'payment_verification', payment_status = 'submitted',
    payment_receipt_path = p_receipt_path, payment_rejection_reason = NULL
  WHERE id = p_order_id;
  INSERT INTO public.tracking_history (id, order_id, status, updated_at)
  VALUES (gen_random_uuid()::TEXT, p_order_id, 'payment_verification', COALESCE(p_updated_at, now()::TEXT));
  RETURN jsonb_build_object('payment', to_jsonb(payment), 'status', 'payment_verification');
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_verify_order_payment(
  p_order_id TEXT,
  p_approve BOOLEAN,
  p_note TEXT,
  p_updated_at TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_order public.orders%ROWTYPE;
  target_payment public.payment_records%ROWTYPE;
  next_status TEXT;
BEGIN
  SELECT * INTO target_order FROM public.orders
  WHERE id = p_order_id AND COALESCE(is_deleted, false) = false FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Pesanan tidak ditemukan.'; END IF;
  IF target_order.status <> 'payment_verification' OR target_order.payment_status <> 'submitted' THEN
    RAISE EXCEPTION 'Tidak ada pembayaran yang menunggu verifikasi.';
  END IF;
  SELECT * INTO target_payment FROM public.payment_records
  WHERE order_id = p_order_id AND status = 'submitted'
  ORDER BY created_at DESC LIMIT 1 FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Catatan pembayaran tidak ditemukan.'; END IF;

  next_status := CASE WHEN p_approve THEN 'processing' ELSE 'awaiting_payment' END;
  UPDATE public.payment_records SET
    status = CASE WHEN p_approve THEN 'verified' ELSE 'rejected' END,
    rejection_reason = CASE WHEN p_approve THEN NULL ELSE COALESCE(NULLIF(p_note, ''), 'Bukti pembayaran perlu diperbaiki.') END,
    verified_at = CASE WHEN p_approve THEN COALESCE(p_updated_at, now()::TEXT) ELSE NULL END
  WHERE id = target_payment.id RETURNING * INTO target_payment;
  UPDATE public.orders SET
    status = next_status,
    payment_status = CASE WHEN p_approve THEN 'verified' ELSE 'rejected' END,
    payment_rejection_reason = CASE WHEN p_approve THEN NULL ELSE COALESCE(NULLIF(p_note, ''), 'Bukti pembayaran perlu diperbaiki.') END,
    payment_verified_at = CASE WHEN p_approve THEN COALESCE(p_updated_at, now()::TEXT) ELSE NULL END,
    payment_receipt_path = CASE WHEN p_approve THEN payment_receipt_path ELSE NULL END,
    admin_notes = CASE WHEN p_note IS NULL OR p_note = '' THEN admin_notes ELSE p_note END
  WHERE id = p_order_id;
  INSERT INTO public.tracking_history (id, order_id, status, updated_at)
  VALUES (gen_random_uuid()::TEXT, p_order_id, next_status, COALESCE(p_updated_at, now()::TEXT));
  RETURN jsonb_build_object('order', (SELECT to_jsonb(o) FROM public.orders o WHERE o.id = p_order_id), 'payment', to_jsonb(target_payment), 'previous_status', 'payment_verification');
END;
$$;

DROP FUNCTION IF EXISTS public.admin_update_order_status(TEXT, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.admin_update_order_status(
  p_order_id TEXT,
  p_status TEXT,
  p_resi_number TEXT,
  p_admin_notes TEXT,
  p_cancel_reason TEXT,
  p_updated_at TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  target_order public.orders%ROWTYPE;
  previous_status TEXT;
  valid_transition BOOLEAN;
BEGIN
  SELECT * INTO target_order FROM public.orders
  WHERE id = p_order_id AND COALESCE(is_deleted, false) = false FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  previous_status := target_order.status;

  valid_transition := CASE previous_status
    WHEN 'pending_confirmation' THEN p_status IN ('pending_confirmation', 'cancelled')
    WHEN 'awaiting_approval' THEN p_status IN ('awaiting_approval', 'cancelled')
    WHEN 'awaiting_payment' THEN p_status IN ('awaiting_payment', 'cancelled')
    WHEN 'processing' THEN p_status IN ('processing', 'shipped')
    WHEN 'shipped' THEN p_status IN ('shipped', 'completed')
    WHEN 'completed' THEN p_status = 'completed'
    WHEN 'cancelled' THEN p_status = 'cancelled'
    ELSE false
  END;
  IF NOT valid_transition THEN RAISE EXCEPTION 'Transisi status pesanan tidak diizinkan.'; END IF;
  IF p_status = 'cancelled' AND previous_status <> 'cancelled' THEN
    IF previous_status NOT IN ('pending_confirmation', 'awaiting_approval', 'awaiting_payment') OR
       target_order.payment_status IN ('submitted', 'verified') THEN
      RAISE EXCEPTION 'Pesanan tidak dapat dibatalkan setelah pembayaran dikirim atau diverifikasi.';
    END IF;
    IF NULLIF(trim(p_cancel_reason), '') IS NULL THEN RAISE EXCEPTION 'Alasan pembatalan wajib diisi.'; END IF;
  END IF;

  UPDATE public.orders SET
    status = p_status,
    resi_number = COALESCE(p_resi_number, resi_number, ''),
    admin_notes = COALESCE(p_admin_notes, admin_notes, ''),
    cancel_reason = CASE WHEN p_status = 'cancelled' AND previous_status <> 'cancelled' THEN trim(p_cancel_reason) ELSE cancel_reason END
  WHERE id = p_order_id RETURNING * INTO target_order;
  IF previous_status IS DISTINCT FROM p_status THEN
    INSERT INTO public.tracking_history (id, order_id, status, updated_at)
    VALUES (gen_random_uuid()::TEXT, p_order_id, p_status, COALESCE(p_updated_at, now()::TEXT));
  END IF;
  RETURN jsonb_build_object('order', to_jsonb(target_order), 'previous_status', previous_status);
END;
$$;

REVOKE ALL ON FUNCTION public.create_order_atomic(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_create_order_offer(TEXT, DOUBLE PRECISION, INTEGER, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_respond_to_order_offer(TEXT, TEXT, TEXT, BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.customer_cancel_order(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.submit_order_payment(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_verify_order_payment(TEXT, BOOLEAN, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_update_order_status(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.create_order_atomic(TEXT, TEXT, TEXT, TEXT, INTEGER, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_create_order_offer(TEXT, DOUBLE PRECISION, INTEGER, DOUBLE PRECISION, DOUBLE PRECISION, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_respond_to_order_offer(TEXT, TEXT, TEXT, BOOLEAN, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.customer_cancel_order(TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.submit_order_payment(TEXT, TEXT, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_verify_order_payment(TEXT, BOOLEAN, TEXT, TEXT) TO service_role;
GRANT EXECUTE ON FUNCTION public.admin_update_order_status(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT) TO service_role;
