import 'dotenv/config';
import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { validateReceiptBuffer } from '../server-lib/order-security.js';

const maxLegacyBytes = 40 * 1024 * 1024;
const pageSize = 100;

interface LegacyReceiptOrder {
  id: string;
  payment_receipt: string;
}

interface LegacyReceiptOrderId {
  id: string;
}

export async function fetchLegacyReceiptPage(
  client: any,
  afterId: string | null,
  pageLimit = pageSize
): Promise<LegacyReceiptOrderId[]> {
  let query = client
    .from('orders')
    .select('id')
    .is('payment_receipt_path', null)
    .not('payment_receipt', 'is', null);
  if (afterId !== null) query = query.gt('id', afterId);

  const { data, error } = await query
    .order('id', { ascending: true })
    .limit(pageLimit);
  if (error) throw new Error(`Failed to query legacy receipts after ${afterId || 'start'}: ${error.message}`);
  return data || [];
}

export async function fetchLegacyReceipt(client: any, id: string): Promise<LegacyReceiptOrder | null> {
  const { data, error } = await client
    .from('orders')
    .select('id,payment_receipt')
    .eq('id', id)
    .is('payment_receipt_path', null)
    .not('payment_receipt', 'is', null)
    .maybeSingle();
  if (error) throw new Error(`Failed to load legacy receipt for order ${id}: ${error.message}`);
  return data || null;
}

export async function migrateLegacyReceipts(
  client: any,
  logger: Pick<Console, 'log' | 'warn' | 'error'> = console
) {
  let afterId: string | null = null;
  let migrated = 0;
  let skipped = 0;

  while (true) {
    const legacyOrders = await fetchLegacyReceiptPage(client, afterId);
    if (legacyOrders.length === 0) break;

    for (const order of legacyOrders) {
      const receiptOrder = await fetchLegacyReceipt(client, order.id);
      if (!receiptOrder) {
        skipped += 1;
        logger.warn(`Skipped legacy receipt for order ${order.id}: the receipt changed during migration.`);
        continue;
      }

      const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(receiptOrder.payment_receipt);
      if (!match) {
        skipped += 1;
        logger.warn(`Skipped legacy receipt for order ${order.id}: unsupported value format.`);
        continue;
      }

      const [, mimeType, encoded] = match;
      const buffer = Buffer.from(encoded, 'base64');
      if (!buffer.length || buffer.toString('base64') !== encoded) {
        skipped += 1;
        logger.warn(`Skipped legacy receipt for order ${order.id}: invalid base64 data.`);
        continue;
      }
      try {
        validateReceiptBuffer(buffer, mimeType, maxLegacyBytes);
      } catch (error) {
        skipped += 1;
        logger.warn(`Skipped legacy receipt for order ${order.id}: ${error instanceof Error ? error.message : error}`);
        continue;
      }

      const extension = mimeType === 'image/jpeg' ? 'jpg' : mimeType.split('/')[1];
      const path = `receipts/legacy-${crypto.randomUUID()}.${extension}`;
      const { error: uploadError } = await client.storage
        .from('payment-receipts')
        .upload(path, buffer, { contentType: mimeType, upsert: false });
      if (uploadError) {
        const { error: cleanupError } = await client.storage.from('payment-receipts').remove([path]);
        if (cleanupError) {
          logger.error(`Receipt upload cleanup failed for ${path}: ${cleanupError.message}`);
        }
        throw new Error(`Failed to store legacy receipt for order ${order.id}: ${uploadError.message}`);
      }

      const { data, error: updateError } = await client
        .from('orders')
        .update({ payment_receipt_path: path })
        .eq('id', order.id)
        .is('payment_receipt_path', null)
        .select('id')
        .maybeSingle();
      if (updateError || !data) {
        const { data: currentOrder, error: verifyError } = await client
          .from('orders')
          .select('payment_receipt_path')
          .eq('id', order.id)
          .maybeSingle();
        if (verifyError) {
          throw new Error(
            `Could not verify receipt link for order ${order.id}; object ${path} was retained to avoid deleting a linked receipt: ${verifyError.message}`
          );
        }
        if (currentOrder?.payment_receipt_path === path) {
          migrated += 1;
          logger.warn(`Receipt link for order ${order.id} committed despite an ambiguous update response.`);
          continue;
        }

        const { error: cleanupError } = await client.storage.from('payment-receipts').remove([path]);
        if (cleanupError) {
          throw new Error(
            `Failed to link legacy receipt for order ${order.id} and failed to remove orphan ${path}: ${cleanupError.message}`
          );
        }
        throw new Error(`Failed to link legacy receipt for order ${order.id}: ${updateError?.message || 'order was changed concurrently'}`);
      }
      migrated += 1;
    }

    afterId = legacyOrders[legacyOrders.length - 1].id;
    if (legacyOrders.length < pageSize) break;
  }

  logger.log(`Legacy receipt migration complete. Migrated: ${migrated}; skipped: ${skipped}.`);
  logger.log('Original payment_receipt values were preserved; remove them only after a verified backup and review.');
  return { migrated, skipped };
}

async function runMigration() {
  const supabaseUrl = process.env.SUPABASE_URL?.trim();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required.');
  }
  const client = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false }
  });
  await migrateLegacyReceipts(client);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  runMigration().catch((error: unknown) => {
    console.error('[Receipt migration failed]', error);
    process.exitCode = 1;
  });
}
