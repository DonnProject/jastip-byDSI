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
  imageOrigins: string[] = []
) {
  return {
    defaultSrc: ["'self'"],
    scriptSrc: ["'self'", 'https://cdn.tailwindcss.com'],
    styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
    styleSrcAttr: ["'unsafe-inline'"],
    fontSrc: ["'self'", 'https://fonts.gstatic.com'],
    imgSrc: ["'self'", 'data:', 'blob:', 'https://images.unsplash.com', ...imageOrigins],
    connectSrc: ["'self'"],
    frameAncestors: ["'self'", ...(aiStudioPreview ? ['https://aistudio.google.com'] : [])],
    objectSrc: ["'none'"],
    baseUri: ["'self'"],
    formAction: ["'self'"]
  };
}
