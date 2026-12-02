import type { IncomingMessage, ServerResponse } from 'http';

let cachedApp: ((req: IncomingMessage, res: ServerResponse) => unknown) | null = null;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  try {
    if (!cachedApp) {
      const mod = await import('../server.js');
      cachedApp = mod.app;
    }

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
        cachedApp!(req, res);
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
