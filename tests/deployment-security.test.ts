import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { SharedRateLimitStore } from '../server-lib/shared-rate-limit-store.js';
import {
  createContentSecurityPolicyDirectives,
  parseHttpsOrigins
} from '../server-lib/security-policy.js';

test('Firestore rules deny all direct client access', async () => {
  const rules = await readFile(new URL('../firestore.rules', import.meta.url), 'utf8');
  const schema = await readFile(new URL('../supabase_schema.sql', import.meta.url), 'utf8');

  assert.match(rules, /allow\s+read,\s*write:\s*if\s+false\s*;/);
  assert.doesNotMatch(rules, /allow\s+read,\s*write:\s*if\s+true\s*;/);
  assert.match(schema, /CREATE POLICY "Deny client access to payment receipts"[\s\S]*?AS RESTRICTIVE[\s\S]*?bucket_id <> 'payment-receipts'/);
});

test('production CSP avoids wildcard sources and only opts into AI Studio framing', () => {
  const productionPolicy = createContentSecurityPolicyDirectives(false);
  const previewPolicy = createContentSecurityPolicyDirectives(true, ['https://cdn.example.test']);

  for (const sources of Object.values(productionPolicy)) {
    assert.equal(sources.includes('*'), false);
  }
  assert.deepEqual(productionPolicy.scriptSrc, ["'self'"]);
  assert.deepEqual(productionPolicy.frameAncestors, ["'self'"]);
  assert.deepEqual(previewPolicy.frameAncestors, ["'self'", 'https://aistudio.google.com']);
  assert.ok(previewPolicy.imgSrc.includes('https://cdn.example.test'));
  assert.throws(() => parseHttpsOrigins('http://insecure.example.test'), /HTTPS origins only/);
});

test('rate-limit store instances share counters without storing raw client keys', async () => {
  const counters = new Map<string, { hits: number; resetTime: Date }>();
  const backend = {
    async increment(keyHash: string, windowMs: number) {
      const current = counters.get(keyHash);
      const counter = current && current.resetTime > new Date()
        ? { hits: current.hits + 1, resetTime: current.resetTime }
        : { hits: 1, resetTime: new Date(Date.now() + windowMs) };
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
});
