import crypto from 'node:crypto';
import type { Response } from 'express';
import type { Options, Store } from 'express-rate-limit';

interface SharedRateLimitBackend {
  increment(keyHash: string, windowMs: number): Promise<{ totalHits: number; resetTime: Date }>;
  decrement(keyHash: string): Promise<void>;
  reset(keyHash: string): Promise<void>;
}

export function sendRateLimitUnavailable(error: unknown, response: Response): boolean {
  if ((error as { code?: string } | null)?.code !== 'RATE_LIMIT_STORE_UNAVAILABLE') return false;
  response.status(503).json({ error: 'Layanan sementara tidak tersedia. Silakan coba kembali.' });
  return true;
}

const databaseBackend: SharedRateLimitBackend = {
  async increment(keyHash, windowMs) {
    const { incrementSharedRateLimit } = await import('./db.js');
    return incrementSharedRateLimit(keyHash, windowMs);
  },
  async decrement(keyHash) {
    const { decrementSharedRateLimit } = await import('./db.js');
    return decrementSharedRateLimit(keyHash);
  },
  async reset(keyHash) {
    const { resetSharedRateLimit } = await import('./db.js');
    return resetSharedRateLimit(keyHash);
  }
};

export class SharedRateLimitStore implements Store {
  readonly localKeys = false;
  readonly prefix: string;
  private windowMs = 15 * 60 * 1000;

  constructor(prefix: string, private readonly backend = databaseBackend) {
    this.prefix = prefix;
  }

  init(options: Options): void {
    this.windowMs = options.windowMs;
  }

  private hashKey(key: string): string {
    return crypto.createHash('sha256').update(`${this.prefix}:${key}`).digest('hex');
  }

  async increment(key: string) {
    try {
      const { totalHits, resetTime } = await this.backend.increment(this.hashKey(key), this.windowMs);
      return { totalHits, resetTime };
    } catch (error) {
      const unavailable = new Error('Shared rate-limit storage is unavailable.');
      (unavailable as Error & { code: string; cause: unknown }).code = 'RATE_LIMIT_STORE_UNAVAILABLE';
      (unavailable as Error & { code: string; cause: unknown }).cause = error;
      throw unavailable;
    }
  }

  async decrement(key: string): Promise<void> {
    await this.backend.decrement(this.hashKey(key));
  }

  async resetKey(key: string): Promise<void> {
    await this.backend.reset(this.hashKey(key));
  }
}
