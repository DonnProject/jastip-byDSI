export function parseHttpsOrigins(value: string): string[] {
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'https:' || parsed.origin !== origin) {
        throw new Error(`CSP image origins must contain HTTPS origins only: ${origin}`);
      }
      return parsed.origin;
    });
}

export function createContentSecurityPolicyDirectives(
  aiStudioPreview: boolean,
  imageOrigins: string[] = [],
  development = false
) {
  return {
    defaultSrc: ["'self'"],
    // Vite's React Fast Refresh preamble is an inline module in development.
    // Keep this exception out of production, where the strict policy remains active.
    scriptSrc: ["'self'", 'https://cdn.tailwindcss.com', ...(development ? ["'unsafe-inline'"] : [])],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    styleSrcAttr: ["'unsafe-inline'"],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https://images.unsplash.com', ...imageOrigins],
    // Vite HMR uses WebSocket even when it shares the app's HTTP server.
    // Limit development sockets to local hosts and GitHub Codespaces forwarded hosts.
    connectSrc: [
      "'self'",
      ...(development
        ? ['ws://localhost:*', 'ws://127.0.0.1:*', 'wss://*.app.github.dev:*']
        : [])
    ],
    frameAncestors: ["'self'", ...(aiStudioPreview ? ['https://aistudio.google.com'] : [])],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"]
  };
}
