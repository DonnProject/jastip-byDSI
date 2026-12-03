import crypto from 'crypto';

const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;
const allowedReceiptTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

function hasValidPngStructure(buffer: Buffer): boolean {
  if (!buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return false;
  let offset = 8;
  let hasHeader = false;
  let hasImageData = false;

  while (offset + 12 <= buffer.length) {
    const chunkLength = buffer.readUInt32BE(offset);
    const chunkType = buffer.toString('ascii', offset + 4, offset + 8);
    const nextOffset = offset + 12 + chunkLength;
    if (nextOffset > buffer.length) return false;
    if (chunkType === 'IHDR') {
      if (hasHeader || chunkLength !== 13 || !buffer.readUInt32BE(offset + 8) || !buffer.readUInt32BE(offset + 12)) return false;
      hasHeader = true;
    } else if (chunkType === 'IDAT') {
      hasImageData = true;
    } else if (chunkType === 'IEND') {
      return chunkLength === 0 && nextOffset === buffer.length && hasHeader && hasImageData;
    }
    offset = nextOffset;
  }
  return false;
}

export function createTrackingToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function hashTrackingToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function verifyTrackingToken(token: string, expectedHash: string): boolean {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token) || !/^[a-f0-9]{64}$/i.test(expectedHash)) return false;
  const expected = Buffer.from(expectedHash, 'hex');
  const actual = Buffer.from(hashTrackingToken(token), 'hex');
  return crypto.timingSafeEqual(expected, actual);
}

export function toPublicOrder(order: Record<string, any>) {
  return {
    id: order.id,
    order_code: order.order_code,
    product: order.product,
    quantity: order.quantity,
    total_price: order.total_price,
    status: order.status,
    created_at: order.created_at,
    resi_number: order.resi_number || '',
    has_payment_receipt: Boolean(order.payment_receipt_path || order.payment_receipt),
  };
}

export function validateReceiptBuffer(
  buffer: Buffer,
  mimeType: string,
  maxBytes = MAX_RECEIPT_BYTES
): void {
  if (!allowedReceiptTypes.has(mimeType)) {
    throw new Error('Bukti pembayaran harus berupa gambar JPEG, PNG, atau WEBP.');
  }
  if (!buffer.length || buffer.length > maxBytes) {
    throw new Error(`Ukuran bukti pembayaran tidak valid (maksimal ${Math.floor(maxBytes / (1024 * 1024))} MB).`);
  }

  const isJpeg = mimeType === 'image/jpeg' &&
    buffer.length >= 5 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff &&
    buffer[buffer.length - 2] === 0xff && buffer[buffer.length - 1] === 0xd9;
  const isPng = mimeType === 'image/png' && buffer.length >= 45 && hasValidPngStructure(buffer);
  const isWebp = mimeType === 'image/webp' &&
    buffer.length >= 20 && buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.readUInt32LE(4) + 8 === buffer.length &&
    buffer.toString('ascii', 8, 12) === 'WEBP' &&
    ['VP8 ', 'VP8L', 'VP8X'].includes(buffer.toString('ascii', 12, 16));

  if (!allowedReceiptTypes.has(mimeType) || !(isJpeg || isPng || isWebp)) {
    throw new Error('Isi file tidak sesuai dengan MIME type gambar yang diizinkan.');
  }
}
