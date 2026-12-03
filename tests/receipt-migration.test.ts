import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchLegacyReceiptPage, migrateLegacyReceipts } from '../scripts/migrate-payment-receipts.js';

const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR4nGNgAAAAAgABSK+kcQAAAABJRU5ErkJggg==';

function createMigrationClient(options: { uploadError?: string; updateErrorAfterCommit?: string } = {}) {
  const order = {
    id: 'order-001',
    payment_receipt: tinyPngDataUrl,
    payment_receipt_path: null as string | null
  };
  const objects = new Map<string, Buffer>();
  const client = {
    from(table: string) {
      assert.equal(table, 'orders');
      let columns = '';
      let afterId: string | null = null;
      let orderId: string | null = null;
      let update: Record<string, string> | null = null;
      let queryPathNull = false;
      const query: any = {
        select(value: string) { columns = value; return query; },
        is(field: string, value: null) {
          if (field === 'payment_receipt_path' && value === null) queryPathNull = true;
          return query;
        },
        not() { return query; },
        gt(_field: string, value: string) { afterId = value; return query; },
        eq(_field: string, value: string) { orderId = value; return query; },
        order() { return query; },
        update(value: Record<string, string>) { update = value; return query; },
        async limit(count: number) {
          const eligible = order.payment_receipt_path === null && (!afterId || order.id > afterId);
          return { data: eligible ? [{ id: order.id }].slice(0, count) : [], error: null };
        },
        async maybeSingle() {
          if (update) {
            if (order.payment_receipt_path !== null) return { data: null, error: null };
            order.payment_receipt_path = update.payment_receipt_path;
            if (options.updateErrorAfterCommit) {
              return { data: null, error: { message: options.updateErrorAfterCommit } };
            }
            return { data: { id: order.id }, error: null };
          }
          if (orderId !== order.id || queryPathNull && order.payment_receipt_path !== null) {
            return { data: null, error: null };
          }
          return {
            data: columns === 'payment_receipt_path'
              ? { payment_receipt_path: order.payment_receipt_path }
              : { id: order.id, payment_receipt: order.payment_receipt },
            error: null
          };
        }
      };
      return query;
    },
    storage: {
      from(bucket: string) {
        assert.equal(bucket, 'payment-receipts');
        return {
          async upload(path: string, buffer: Buffer) {
            objects.set(path, buffer);
            return options.uploadError
              ? { error: { message: options.uploadError } }
              : { error: null };
          },
          async remove(paths: string[]) {
            paths.forEach((path) => objects.delete(path));
            return { error: null };
          }
        };
      }
    }
  };
  return { client, order, objects };
}

test('receipt migration uses a stable cursor while prior rows leave the pending filter', async () => {
  const rows = Array.from({ length: 205 }, (_, index) => ({
    id: `order-${String(index + 1).padStart(3, '0')}`,
    payment_receipt: 'legacy',
    payment_receipt_path: null as string | null
  }));
  const client = {
    from(table: string) {
      assert.equal(table, 'orders');
      let afterId: string | null = null;
      return {
        select() { return this; },
        is(field: string) { assert.equal(field, 'payment_receipt_path'); return this; },
        not(field: string) { assert.equal(field, 'payment_receipt'); return this; },
        gt(field: string, value: string) { assert.equal(field, 'id'); afterId = value; return this; },
        order(field: string) { assert.equal(field, 'id'); return this; },
        async limit(count: number) {
          const data = rows
            .filter((row) => row.payment_receipt_path === null && (!afterId || row.id > afterId))
            .slice(0, count)
            .map(({ id, payment_receipt }) => ({ id, payment_receipt }));
          return { data, error: null };
        }
      };
    }
  };

  const visited: string[] = [];
  let afterId: string | null = null;
  while (true) {
    const page = await fetchLegacyReceiptPage(client, afterId);
    if (!page.length) break;
    for (const { id } of page) {
      visited.push(id);
      const row = rows.find((candidate) => candidate.id === id);
      assert.ok(row);
      row.payment_receipt_path = `receipts/${id}.jpg`;
    }
    afterId = page[page.length - 1].id;
    if (page.length < 100) break;
  }

  assert.equal(visited.length, rows.length);
  assert.equal(new Set(visited).size, rows.length);
});

test('receipt migration preserves source values and keeps objects linked after ambiguous writes', async () => {
  const { client, order, objects } = createMigrationClient({ updateErrorAfterCommit: 'connection dropped after commit' });
  const migrationResult = await migrateLegacyReceipts(client, {
    log() {},
    warn() {},
    error() {}
  });

  assert.deepEqual(migrationResult, { migrated: 1, skipped: 0 });
  assert.equal(order.payment_receipt, tinyPngDataUrl);
  assert.match(order.payment_receipt_path || '', /^receipts\/legacy-/);
  assert.equal(objects.size, 1);
});

test('receipt migration removes a partial object after failed uploads', async () => {
  const { client, order, objects } = createMigrationClient({ uploadError: 'upload response failed' });

  await assert.rejects(
    migrateLegacyReceipts(client, { log() {}, warn() {}, error() {} }),
    /Failed to store legacy receipt/
  );
  assert.equal(order.payment_receipt_path, null);
  assert.equal(order.payment_receipt, tinyPngDataUrl);
  assert.equal(objects.size, 0);
});
