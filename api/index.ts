import { createRequire } from 'node:module';
import type { IncomingMessage, ServerResponse } from 'http';
import type { Application } from 'express';

const require = createRequire(import.meta.url);
const { app } = require('../build/server.cjs') as { app: Application };
const expressHandler = app as unknown as (req: IncomingMessage, res: ServerResponse) => unknown;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    await new Promise<void>((resolve, reject) => {
      const onDone = () => {
        res.removeListener('finish', onDone);
        res.removeListener('close', onDone);
        res.removeListener('error', onError);
        resolve();
      };
      const onError = (err: Error) => {
        res.removeListener('finish', onDone);
        res.removeListener('close', onDone);
        res.removeListener('error', onError);
        reject(err);
      };

      res.once('finish', onDone);
      res.once('close', onDone);
      res.once('error', onError);

      try {
        expressHandler(req, res);
      } catch (syncErr) {
        onError(syncErr as Error);
      }
    });
  } catch (err: any) {
    console.error('[Vercel API Handler Error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(JSON.stringify({
        error: err?.message || 'Server initialization failed',
        code: err?.code || 'FUNCTION_INIT_ERROR'
      }));
    }
  }
}
