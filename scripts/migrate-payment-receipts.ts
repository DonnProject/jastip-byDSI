import 'dotenv/config';
import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { validateReceiptBuffer } from '../server-lib/order-security.js';

const supabaseUrl = process.env.SUPABASE_URL?.trim();
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false }
});
const maxLegacyBytes = 40 * 1024 * 1024;
const pageSize = 100;

async function migrateLegacyReceipts() {
  const legacyOrders: Array<{ id: string; payment_receipt: string }> = [];
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase
      .from('orders')
      .select('id,payment_receipt')
      .is('payment_receipt_path', null)
      .not('payment_receipt', 'is', null)
      .range(offset, offset + pageSize - 1);
    if (error) throw new Error(`Failed to query legacy receipts: ${error.message}`);
    legacyOrders.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }

  let migrated = 0;
  let skipped = 0;
  for (const order of legacyOrders) {
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(order.payment_receipt);
    if (!match) {
      skipped += 1;
      console.warn(`Skipped legacy receipt for order ${order.id}: unsupported value format.`);
      continue;
    }

    const [, mimeType, encoded] = match;
    const buffer = Buffer.from(encoded, 'base64');
    if (!buffer.length || buffer.toString('base64') !== encoded) {
      skipped += 1;
      console.warn(`Skipped legacy receipt for order ${order.id}: invalid base64 data.`);
      continue;
    }
    validateReceiptBuffer(buffer, mimeType, maxLegacyBytes);

    const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
    const path = `receipts/legacy-${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await supabase.storage
      .from('payment-receipts')
      .upload(path, buffer, { contentType: mimeType, upsert: false });
    if (uploadError) throw new Error(`Failed to store legacy receipt for order ${order.id}: ${uploadError.message}`);

    const { data, error: updateError } = await supabase
      .from('orders')
      .update({ payment_receipt_path: path })
      .eq('id', order.id)
      .is('payment_receipt_path', null)
      .select('id')
      .maybeSingle();
    if (updateError || !data) {
      await supabase.storage.from('payment-receipts').remove([path]);
      throw new Error(`Failed to link legacy receipt for order ${order.id}: ${updateError?.message || 'order was changed concurrently'}`);
    }
    migrated += 1;
  }

  console.log(`Legacy receipt migration complete. Migrated: ${migrated}; skipped: ${skipped}.`);
  console.log('Original payment_receipt values were preserved; remove them only after a verified backup and review.');
}

migrateLegacyReceipts().catch((error: unknown) => {
  console.error('[Receipt migration failed]', error);
  process.exitCode = 1;
});
