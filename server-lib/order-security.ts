import crypto from 'crypto';

const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;
const allowedReceiptTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);

function crc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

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
    if (buffer.readUInt32BE(offset + 8 + chunkLength) !== crc32(buffer.subarray(offset + 4, offset + 8 + chunkLength))) return false;
    if (chunkType === 'IHDR') {
      if (hasHeader || offset !== 8 || chunkLength !== 13 || !buffer.readUInt32BE(offset + 8) || !buffer.readUInt32BE(offset + 12)) return false;
      const bitDepth = buffer[offset + 16];
      const colorType = buffer[offset + 17];
      const validDepths: Record<number, number[]> = {
        0: [1, 2, 4, 8, 16],
        2: [8, 16],
        3: [1, 2, 4, 8],
        4: [8, 16],
        6: [8, 16]
      };
      if (!validDepths[colorType]?.includes(bitDepth) || buffer[offset + 18] !== 0 || buffer[offset + 19] !== 0 || buffer[offset + 20] > 1) return false;
      hasHeader = true;
    } else if (chunkType === 'IDAT') {
      if (!hasHeader) return false;
      hasImageData = true;
    } else if (chunkType === 'IEND') {
      return chunkLength === 0 && nextOffset === buffer.length && hasHeader && hasImageData;
    } else if (!hasHeader) {
      return false;
    }
    offset = nextOffset;
  }
  return false;
}

function hasValidJpegStructure(buffer: Buffer): boolean {
  if (buffer.length < 12 || buffer[0] !== 0xff || buffer[1] !== 0xd8) return false;
  const frameMarkers = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);
  let hasFrame = false;
  let hasScan = false;
  let offset = 2;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) return false;
    while (buffer[offset] === 0xff) offset++;
    if (offset >= buffer.length) return false;
    const marker = buffer[offset++];
    if (marker === 0xd9) return hasFrame && hasScan && offset === buffer.length;
    if (marker === 0xd8 || marker === 0x00 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) return false;
    if (offset + 2 > buffer.length) return false;
    const segmentLength = buffer.readUInt16BE(offset);
    if (segmentLength < 2 || offset + segmentLength > buffer.length) return false;

    if (frameMarkers.has(marker)) {
      if (segmentLength < 11) return false;
      const height = buffer.readUInt16BE(offset + 3);
      const width = buffer.readUInt16BE(offset + 5);
      const components = buffer[offset + 7];
      if (!height || !width || !components || segmentLength !== 8 + 3 * components) return false;
      hasFrame = true;
    }

    if (marker === 0xda) {
      const components = buffer[offset + 2];
      if (!hasFrame || !components || segmentLength !== 6 + 2 * components) return false;
      hasScan = true;
      offset += segmentLength;
      let scanBytes = 0;
      while (offset < buffer.length) {
        if (buffer[offset] !== 0xff) {
          offset++;
          scanBytes++;
          continue;
        }
        const markerOffset = offset;
        let nextMarkerOffset = offset + 1;
        while (buffer[nextMarkerOffset] === 0xff) nextMarkerOffset++;
        if (nextMarkerOffset >= buffer.length) return false;
        const nextMarker = buffer[nextMarkerOffset];
        if (nextMarker === 0x00 || (nextMarker >= 0xd0 && nextMarker <= 0xd7)) {
          offset = nextMarkerOffset + 1;
          scanBytes++;
          continue;
        }
        if (!scanBytes) return false;
        offset = markerOffset;
        break;
      }
      if (offset >= buffer.length) return false;
      continue;
    }
    offset += segmentLength;
  }
  return false;
}

function hasValidWebpStructure(buffer: Buffer): boolean {
  if (buffer.length < 30 || buffer.toString('ascii', 0, 4) !== 'RIFF' ||
      buffer.readUInt32LE(4) + 8 !== buffer.length || buffer.toString('ascii', 8, 12) !== 'WEBP') return false;
  let offset = 12;
  let hasImage = false;
  while (offset + 8 <= buffer.length) {
    const chunkType = buffer.toString('ascii', offset, offset + 4);
    const chunkLength = buffer.readUInt32LE(offset + 4);
    const dataOffset = offset + 8;
    const nextOffset = dataOffset + chunkLength + (chunkLength % 2);
    if (nextOffset > buffer.length) return false;
    if (chunkType === 'VP8 ') {
      if (chunkLength < 10 || buffer[dataOffset + 3] !== 0x9d || buffer[dataOffset + 4] !== 0x01 ||
          buffer[dataOffset + 5] !== 0x2a || !((buffer.readUInt16LE(dataOffset + 6) & 0x3fff) > 0) ||
          !((buffer.readUInt16LE(dataOffset + 8) & 0x3fff) > 0)) return false;
      hasImage = true;
    } else if (chunkType === 'VP8L') {
      if (chunkLength < 5 || buffer[dataOffset] !== 0x2f) return false;
      hasImage = true;
    } else if (chunkType === 'VP8X' && chunkLength !== 10) {
      return false;
    }
    offset = nextOffset;
  }
  return offset === buffer.length && hasImage;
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
  const requestedQuantity = Number(order.quantity) || 0;
  const estimatedUnitPrice = Number(order.estimated_unit_price) || 0;
  return {
    id: order.id,
    order_code: order.order_code,
    product: order.product,
    quantity: requestedQuantity,
    estimated_unit_price: estimatedUnitPrice,
    estimated_total: estimatedUnitPrice * requestedQuantity,
    total_price: order.total_price,
    final_total: order.final_total ?? null,
    status: order.status,
    created_at: order.created_at,
    resi_number: order.resi_number || '',
    cancel_reason: order.cancel_reason || '',
    current_offer: order.current_offer ? {
      id: order.current_offer.id,
      version: order.current_offer.version,
      quantity: order.current_offer.quantity,
      actual_unit_price: order.current_offer.actual_unit_price,
      jastip_fee: order.current_offer.jastip_fee,
      additional_fee: order.current_offer.additional_fee,
      final_total: order.current_offer.final_total,
      notes: order.current_offer.notes,
      status: order.current_offer.status,
      created_at: order.current_offer.created_at,
      responded_at: order.current_offer.responded_at
    } : null,
    order_items: (order.order_items || []).map((item: Record<string, any>) => ({
      product_name_snapshot: item.product_name_snapshot,
      product_category_snapshot: item.product_category_snapshot,
      product_image_snapshot: item.product_image_snapshot,
      estimated_unit_price: item.estimated_unit_price,
      requested_quantity: item.requested_quantity
    })),
    payment_status: order.payment_status || 'not_submitted',
    payment_rejection_reason: order.payment_rejection_reason || null,
    payment_records: (order.payment_records || []).map((payment: Record<string, any>) => ({
      id: payment.id,
      amount: payment.amount,
      status: payment.status,
      rejection_reason: payment.rejection_reason,
      created_at: payment.created_at,
      verified_at: payment.verified_at
    })),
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

  const isJpeg = mimeType === 'image/jpeg' && hasValidJpegStructure(buffer);
  const isPng = mimeType === 'image/png' && buffer.length >= 45 && hasValidPngStructure(buffer);
  const isWebp = mimeType === 'image/webp' && hasValidWebpStructure(buffer);

  if (!allowedReceiptTypes.has(mimeType) || !(isJpeg || isPng || isWebp)) {
    throw new Error('Isi file tidak sesuai dengan MIME type gambar yang diizinkan.');
  }
}
