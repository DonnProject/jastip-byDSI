import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import express from 'express';
import rateLimit from 'express-rate-limit';
import test from 'node:test';
import { sendRateLimitUnavailable, SharedRateLimitStore } from '../server-lib/shared-rate-limit-store.js';
import {
  createContentSecurityPolicyDirectives,
  parseHttpsOrigins
} from '../server-lib/security-policy.js';

test('Supabase is the sole runtime database', async () => {
  const [schema, database, server, app, adminPanel, readme, packageJson, packageLock] = await Promise.all([
    readFile(new URL('../supabase_schema.sql', import.meta.url), 'utf8'),
    readFile(new URL('../server-lib/db.ts', import.meta.url), 'utf8'),
    readFile(new URL('../server.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/App.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../src/components/AdminPanel.tsx', import.meta.url), 'utf8'),
    readFile(new URL('../README.md', import.meta.url), 'utf8'),
    readFile(new URL('../package.json', import.meta.url), 'utf8').then(JSON.parse),
    readFile(new URL('../package-lock.json', import.meta.url), 'utf8'),
  ]);

  assert.match(schema, /CREATE POLICY "Deny client access to payment receipts"[\s\S]*?AS RESTRICTIVE[\s\S]*?bucket_id <> 'payment-receipts'/);
  for (const runtimeSource of [database, server, app, adminPanel]) {
    assert.doesNotMatch(runtimeSource, /firebase|firestore/i);
  }
  assert.equal(packageJson.dependencies['firebase-admin'], undefined);
  assert.doesNotMatch(packageLock, /"node_modules\/firebase-admin"/);
  assert.match(readme, /Supabase is the sole runtime database/);
  await assert.rejects(readFile(new URL('../firebase-applet-config.json', import.meta.url)));
  await assert.rejects(readFile(new URL('../firebase-blueprint.json', import.meta.url)));
  await assert.rejects(readFile(new URL('../firestore.rules', import.meta.url)));
});

test('production CSP avoids wildcard sources and only opts into AI Studio framing', () => {
  const productionPolicy = createContentSecurityPolicyDirectives(false);
  const previewPolicy = createContentSecurityPolicyDirectives(true, ['https://cdn.example.test']);
  const developmentPolicy = createContentSecurityPolicyDirectives(false, [], true);

  for (const sources of Object.values(productionPolicy)) {
    assert.equal(sources.includes('*'), false);
  }
  assert.deepEqual(productionPolicy.scriptSrc, ["'self'", 'https://cdn.tailwindcss.com']);
  assert.equal(productionPolicy.connectSrc.includes('wss://*.app.github.dev:*'), false);
  assert.equal(productionPolicy.scriptSrc.includes("'unsafe-inline'"), false);
  assert.ok(productionPolicy.styleSrc.includes("'unsafe-inline'"));
  assert.deepEqual(productionPolicy.styleSrcAttr, ["'unsafe-inline'"]);
  assert.deepEqual(productionPolicy.frameAncestors, ["'self'"]);
  assert.deepEqual(previewPolicy.frameAncestors, ["'self'", 'https://aistudio.google.com']);
  assert.ok(previewPolicy.imgSrc.includes('https://cdn.example.test'));
  assert.ok(developmentPolicy.scriptSrc.includes("'unsafe-inline'"));
  assert.ok(developmentPolicy.connectSrc.includes('wss://*.app.github.dev:*'));
  assert.ok(developmentPolicy.connectSrc.includes('ws://localhost:*'));
  assert.throws(() => parseHttpsOrigins('http://insecure.example.test'), /HTTPS origins only/);
});

test('print receipt scripts use CSP-compatible external actions', async () => {
  const server = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
  const printScript = await readFile(new URL('../public/print.js', import.meta.url), 'utf8');

  assert.doesNotMatch(server, /on(?:click|load)=/i);
  assert.match(server, /<script src="https:\/\/cdn\.tailwindcss\.com"><\/script>/);
  assert.match(server, /data-print-action="print"/);
  assert.match(printScript, /data-print-action/);
});

test('receipt access requires a customer tracking token or authenticated admin', async () => {
  const server = await readFile(new URL('../server.ts', import.meta.url), 'utf8');
  const uploadRouteStart = server.indexOf("app.post(\n  '/api/orders/:id/receipt'");
  const adminReceiptRouteStart = server.indexOf("app.get('/api/orders/:id/receipt'");
  assert.ok(uploadRouteStart >= 0 && adminReceiptRouteStart > uploadRouteStart);
  const uploadRoute = server.slice(uploadRouteStart, adminReceiptRouteStart);

  assert.match(uploadRoute, /req\.header\('X-Tracking-Token'\)/);
  assert.match(uploadRoute, /getOrderById\(req\.params\.id\)/);
  assert.match(uploadRoute, /verifyTrackingToken\(tracking_token, existingOrder\.tracking_token_hash\)/);
  assert.ok(uploadRoute.indexOf('verifyTrackingToken(') < uploadRoute.indexOf('.upload(filePath'));
  assert.match(server.slice(adminReceiptRouteStart), /authenticateAdmin/);
});

test('rate-limit store counters are shared, concurrent, resettable, and expire', async () => {
  const counters = new Map<string, { hits: number; resetTime: Date }>();
  let now = Date.now();
  const backend = {
    async increment(keyHash: string, windowMs: number) {
      const current = counters.get(keyHash);
      const currentTime = new Date(now);
      const counter = current && current.resetTime > currentTime
        ? { hits: current.hits + 1, resetTime: current.resetTime }
        : { hits: 1, resetTime: new Date(now + windowMs) };
      counters.set(keyHash, counter);
      return { totalHits: counter.hits, resetTime: counter.resetTime };
    },
    async decrement(keyHash: string) {
      const current = counters.get(keyHash);
      if (current) current.hits = Math.max(0, current.hits - 1);
    },
    async reset(keyHash: string) {
      counters.delete(keyHash);
    }
  };
  const instanceA = new SharedRateLimitStore('tracking', backend);
  const instanceB = new SharedRateLimitStore('tracking', backend);

  assert.equal((await instanceA.increment('203.0.113.12')).totalHits, 1);
  assert.equal((await instanceB.increment('203.0.113.12')).totalHits, 2);
  assert.equal([...counters.keys()].some((key) => key.includes('203.0.113.12')), false);

  const concurrentHits = await Promise.all(
    Array.from({ length: 20 }, () => instanceA.increment('203.0.113.12'))
  );
  assert.deepEqual(concurrentHits.map(({ totalHits }) => totalHits).sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i + 3));

  now += 15 * 60 * 1000;
  assert.equal((await instanceA.increment('203.0.113.12')).totalHits, 1);
  await instanceB.resetKey('203.0.113.12');
  assert.equal((await instanceA.increment('203.0.113.12')).totalHits, 1);
});

test('rate-limit storage failures return HTTP 503 instead of passing through', async () => {
  const app = express();
  const store = new SharedRateLimitStore('unavailable', {
    async increment() { throw new Error('database unavailable'); },
    async decrement() {},
    async reset() {}
  });
  app.use(rateLimit({
    windowMs: 60_000,
    limit: 10,
    store,
    passOnStoreError: false
  }));
  app.get('/tracked-order', (_request, response) => response.json({ ok: true }));
  app.use((error: unknown, _request: express.Request, response: express.Response, next: express.NextFunction) => {
    if (!sendRateLimitUnavailable(error, response)) next(error);
  });

  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  try {
    const response = await fetch(`http://127.0.0.1:${address.port}/tracked-order`);
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'Layanan sementara tidak tersedia. Silakan coba kembali.' });
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    });
  }
});

test('Vercel app initializes without JWT or valid database configuration and fails closed by route', () => {
  const output = execFileSync(process.execPath, [
    '--import', 'tsx',
    '--input-type=module',
    '-e',
    `
      import { createServer } from 'node:http';
      import { app } from './server.ts';
      const server = createServer(app);
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const address = server.address();
      const products = await fetch('http://127.0.0.1:' + address.port + '/api/products');
      const databaseStatus = await fetch('http://127.0.0.1:' + address.port + '/api/db-status');
      const admin = await fetch('http://127.0.0.1:' + address.port + '/api/admin/me');
      console.log(JSON.stringify({
        productsStatus: products.status,
        products: await products.json(),
        databaseStatus: await databaseStatus.json(),
        adminStatus: admin.status,
        admin: await admin.json()
      }));
      await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    `
  ], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: 15_000,
    env: {
      ...process.env,
      VERCEL: '1',
      NODE_ENV: 'production',
      JWT_SECRET: '',
      SUPABASE_URL: 'not-a-valid-url',
      SUPABASE_SERVICE_ROLE_KEY: '',
      SUPABASE_SERVICE_KEY: '',
      FIREBASE_PROJECT_ID: 'legacy-project',
      FIREBASE_SERVICE_ACCOUNT: '{"project_id":"legacy-project"}',
      FIREBASE_CONFIG: '{"projectId":"legacy-project"}',
      VITE_FIREBASE_PROJECT_ID: 'legacy-project'
    }
  });

  const response = output.split('\n').find((line) => line.startsWith('{"productsStatus"'));
  assert.ok(response);
  assert.deepEqual(JSON.parse(response), {
    productsStatus: 503,
    products: { error: 'Katalog sementara tidak tersedia. Periksa konfigurasi dan koneksi database.' },
    databaseStatus: { isSupabaseEnabled: false },
    adminStatus: 503,
    admin: { error: 'Autentikasi admin belum dikonfigurasi pada server.' }
  });
});

test('Vercel deployment packages and imports the compiled server bundle', async () => {
  const vercel = JSON.parse(await readFile(new URL('../vercel.json', import.meta.url), 'utf8'));
  const apiHandler = await readFile(new URL('../api/index.ts', import.meta.url), 'utf8');

  assert.equal(vercel.buildCommand, 'npm run build');
  assert.equal(vercel.functions['api/index.ts'].includeFiles, 'build/server.cjs');
  assert.match(apiHandler, /require\('\.\.\/build\/server\.cjs'\)/);
  assert.doesNotMatch(apiHandler, /server\.ts/);
});
