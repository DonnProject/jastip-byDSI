/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Resend } from 'resend';
import { addOrderNotificationLog } from './db.js';
import { PAYMENT_DETAILS } from '../shared/payment.js';

// Setup explanation comments for the user as requested:
/**
 * =========================================================================
 * 🌸 SETUP INSTRUCTIONS FOR THIRD-PARTY NOTIFICATION SERVICES 🌸
 * =========================================================================
 * 
 * 1. RESEND (Transactional Email)
 * ------------------------------
 * - Register a free account at https://resend.com
 * - Create an API Key in the Resend dashboard.
 * - Add the API Key to your `.env` file as `RESEND_API_KEY="re_yourKey..."`
 * - (Optional) Add your custom sender domain in Resend to send from `hello@yourdomain.com`.
 *   By default, Resend will send from `onboarding@resend.dev` to your registered email in Sandbox mode.
 * 
 * 2. WHATSAPP CLOUD API (Meta Business Developer Platform)
 * --------------------------------------------------------
 * - Create a Meta Developer Account at https://developers.facebook.com
 * - Set up a "WhatsApp" product in your App Dashboard.
 * - Retrieve your "Phone Number ID" and "Permanent Access Token" (or temporary token for testing).
 * - Add them to your `.env` file as:
 *     `WHATSAPP_TOKEN="EAAG..."`
 *     `WHATSAPP_PHONE_NUMBER_ID="1234567890..."`
 * - Meta requires pre-approved Templates to initiate chat notifications to customers. 
 *   Create a template (e.g. named `jastip_status_update`) with variables in your Meta Business Suite,
 *   then set `WHATSAPP_TEMPLATE_NAME="jastip_status_update"` in your `.env`.
 * =========================================================================
 */

let resendClient: Resend | null = null;

/**
 * Lazy-initializer for Resend to prevent startup crash if variables are not yet populated.
 */
function getResendClient(): Resend | null {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) return null;
  if (!resendClient) {
    resendClient = new Resend(apiKey);
  }
  return resendClient;
}

const escapeHtml = (value: unknown): string => {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

/**
 * Generate highly responsive, polished Pink & Slate brand HTML Email template
 */
export type OrderNotificationType = 'create' | 'OFFER' | 'PAID' | 'SHIPPED' | 'COMPLETED';

export function getEmailHtmlTemplate(order: any, type: OrderNotificationType): string {
  const formattedPrice = Number(order.final_total ?? order.total_price).toLocaleString('id-ID');
  const safeCustomerName = escapeHtml(order.customer_name);
  const safeProduct = escapeHtml(order.product);
  const safeOrderCode = escapeHtml(order.order_code);
  const safeQuantity = escapeHtml(order.quantity);
  const safeResi = escapeHtml(order.resi_number);
  
  let title = '';
  let heading = '';
  let message = '';
  let icon = '🌸';
  let badgeColor = '#db2777'; // pink-600
  let badgeText = '';

  if (type === 'create') {
    title = 'Permintaan Jastip byDSI Diterima';
    heading = `Terima kasih, ${safeCustomerName}!`;
    badgeText = 'Menunggu Konfirmasi Admin';
    badgeColor = '#d97706'; // amber-600
    message = `Kami telah menerima permintaan jastip Anda untuk <strong>${safeProduct}</strong>. Admin akan memeriksa ketersediaan dan mengirimkan penawaran harga final.`;
  } else if (type === 'OFFER') {
    title = 'Penawaran Harga Jastip byDSI';
    heading = `Penawaran untuk ${safeCustomerName}`;
    badgeText = 'Menunggu Persetujuan';
    badgeColor = '#2563eb';
    message = `Admin telah membuat penawaran final sebesar <strong>Rp ${formattedPrice}</strong> untuk <strong>${safeProduct}</strong>. Silakan buka halaman tracking untuk menyetujui atau menolak penawaran.`;
  } else if (type === 'PAID') {
    title = 'Pembayaran Pesanan Terverifikasi - Jastip byDSI';
    heading = 'Pembayaran Berhasil Diverifikasi! 🎉';
    badgeText = 'Pembayaran Diterima';
    badgeColor = '#16a34a'; // green-600
    message = `Bukti transfer Anda telah diverifikasi oleh tim keuangan kami. Slot pesanan Anda untuk <strong>${safeProduct}</strong> telah resmi kami amankan dan sedang diproses belanja oleh Personal Shopper kami.`;
  } else if (type === 'SHIPPED') {
    title = 'Paket Pesanan Anda Sedang Dikirim!';
    heading = 'Pesanan Anda Telah Dikirim! 📦';
    badgeText = 'Sedang Dikirim';
    badgeColor = '#2563eb'; // blue-600
    const resiSection = order.resi_number 
      ? `<div style="margin-top: 15px; font-size: 13px; background-color: #f1f5f9; padding: 12px; border-radius: 12px; font-family: monospace; color: #334155; border: 1px solid #e2e8f0; text-align: center;">
          <strong>Nomor Resi Kurir Lokal:</strong> <br/>
          <span style="font-size: 16px; font-weight: bold; color: #db2777; letter-spacing: 0.05em;">${safeResi}</span>
         </div>` 
      : '';
    message = `Kabar gembira! Paket kurasi <strong>${safeProduct}</strong> telah kami serahkan ke kurir ekspedisi dan sedang meluncur ke alamat Anda.${resiSection}`;
  } else if (type === 'COMPLETED') {
    title = 'Pre-Order Selesai & Diterima - Jastip byDSI';
    heading = 'Pesanan Selesai / Diterima! 💕';
    badgeText = 'Pesanan Selesai';
    badgeColor = '#db2777'; // pink-600
    message = `Terima kasih banyak telah mempercayakan tumbler premium Anda kepada layanan kurasi personal shopping <strong>Jastip byDSI</strong>. Kami harap Anda menyukai keanggunan tumbler pilihan Anda!`;
  }

  // Base URL for app tracking
  const appUrl = process.env.APP_URL || 'https://jastipbydsi.com';
  const trackingLink = order.tracking_token
    ? `${appUrl}/#track=${encodeURIComponent(order.tracking_token)}`
    : '';

  return `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f8fafc; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #1e293b; -webkit-font-smoothing: antialiased;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f8fafc; padding: 30px 15px;">
    <tr>
      <td align="center">
        <table width="100%" cellspacing="0" cellpadding="0" style="max-width: 600px; width: 100%; background-color: #ffffff; border: 1px solid #fce7f3; border-radius: 24px; overflow: hidden; box-shadow: 0 4px 12px rgba(244, 63, 94, 0.03);">
          <!-- Logo & Header Banner -->
          <tr>
            <td style="background-color: #fdf2f8; padding: 35px 20px; text-align: center; border-bottom: 1px solid #fbcfe8;">
              <span style="font-size: 36px; display: block; margin-bottom: 8px;">${icon}</span>
              <h1 style="margin: 0; font-size: 22px; font-weight: 300; letter-spacing: 3px; color: #db2777; text-transform: uppercase;">Jastip byDSI</h1>
              <p style="margin: 5px 0 0 0; font-size: 10px; font-weight: bold; letter-spacing: 0.15em; text-transform: uppercase; color: #94a3b8;">Premium Curated Personal Shopping</p>
            </td>
          </tr>
          
          <!-- Email Content Block -->
          <tr>
            <td style="padding: 40px 30px;">
              <h2 style="margin: 0 0 15px 0; font-size: 20px; font-weight: 400; color: #0f172a; tracking: -0.010em;">${heading}</h2>
              <div style="margin-bottom: 25px; font-size: 14px; line-height: 1.6; color: #475569;">
                ${message}
              </div>

              <!-- Order Summary Card -->
              <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #fafafa; border: 1px solid #e2e8f0; border-radius: 16px; padding: 20px; margin-bottom: 25px;">
                <tr>
                  <td colspan="2" style="border-bottom: 1px solid #f1f5f9; padding-bottom: 12px; margin-bottom: 12px;">
                    <span style="font-size: 9px; text-transform: uppercase; font-weight: bold; color: #94a3b8; letter-spacing: 0.1em; display: block;">Referensi Pesanan</span>
                    <span style="font-size: 18px; font-weight: bold; color: #db2777; letter-spacing: 0.05em; margin-top: 3px; display: block;">${safeOrderCode}</span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 0 6px 0; font-size: 13px; color: #64748b;">Produk:</td>
                  <td align="right" style="padding: 12px 0 6px 0; font-size: 13px; font-weight: 600; color: #1e293b;">${safeProduct}</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #64748b;">Jumlah Kuantitas:</td>
                  <td align="right" style="padding: 6px 0; font-size: 13px; font-weight: 600; color: #1e293b;">${safeQuantity} unit</td>
                </tr>
                <tr>
                  <td style="padding: 6px 0; font-size: 13px; color: #64748b;">Status Terkini:</td>
                  <td align="right" style="padding: 6px 0;">
                    <span style="background-color: ${badgeColor}12; color: ${badgeColor}; border: 1px solid ${badgeColor}25; padding: 4px 10px; border-radius: 6px; font-size: 10px; font-weight: bold; text-transform: uppercase; letter-spacing: 0.02em;">
                      ${badgeText}
                    </span>
                  </td>
                </tr>
                <tr>
                  <td style="padding: 12px 0 0 0; border-top: 1px solid #f1f5f9; font-size: 13px; font-weight: bold; color: #1e293b;">Total Biaya Pre-Order:</td>
                  <td align="right" style="padding: 12px 0 0 0; border-top: 1px solid #f1f5f9; font-size: 15px; font-weight: bold; color: #e11d48;">Rp ${formattedPrice}</td>
                </tr>
              </table>

              <!-- Payment Instructions Block (Only shown during order registration) -->
              ${type === 'create' ? `
              <div style="border: 1px solid #fbcfe8; background-color: #fffafc; border-radius: 16px; padding: 20px; margin-bottom: 25px;">
                <h3 style="margin: 0 0 10px 0; font-size: 12px; font-weight: bold; color: #db2777; text-transform: uppercase; letter-spacing: 0.05em;">🏦 Informasi Transfer Bank</h3>
                <table width="100%" border="0" cellspacing="0" cellpadding="0" style="font-size: 12px; line-height: 1.6; color: #475569;">
                  <tr>
                    <td style="padding: 2px 0;"><strong>Bank Penerima:</strong></td>
                    <td align="right">${escapeHtml(PAYMENT_DETAILS.bankName)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 2px 0;"><strong>Nomor Rekening:</strong></td>
                    <td align="right" style="font-weight: bold; color: #1e293b; font-size: 13px;">${escapeHtml(PAYMENT_DETAILS.accountNumber)}</td>
                  </tr>
                  <tr>
                    <td style="padding: 2px 0;"><strong>Atas Nama:</strong></td>
                    <td align="right">${escapeHtml(PAYMENT_DETAILS.accountName)}</td>
                  </tr>
                </table>
                <p style="margin: 12px 0 0 0; font-size: 11px; color: #94a3b8; line-height: 1.5; font-style: italic;">
                  Harap selesaikan pembayaran sesuai total tagihan di atas. Anda bisa mengunggah bukti transfer langsung via web pelacakan atau mengirimkannya ke WhatsApp Admin kami.
                </p>
              </div>
              ` : ''}

              <!-- Main Button CTA -->
              ${trackingLink ? `<div style="text-align: center; margin-top: 25px;">
                <a href="${trackingLink}" target="_blank" style="background-color: #db2777; color: #ffffff; text-decoration: none; padding: 14px 28px; border-radius: 12px; font-size: 13px; font-weight: bold; letter-spacing: 1px; text-transform: uppercase; display: inline-block; box-shadow: 0 4px 12px rgba(219, 72, 153, 0.25);">
                  Lacak Pesanan Saya 🌸
                </a>
              </div>` : `<p style="font-size: 12px; color: #64748b;">Gunakan token pelacakan privat yang diberikan saat pemesanan untuk melihat status pesanan.</p>`}
            </td>
          </tr>

          <!-- Footer Block -->
          <tr>
            <td style="background-color: #f8fafc; padding: 25px 30px; text-align: center; border-top: 1px solid #f1f5f9; font-size: 11px; color: #94a3b8; line-height: 1.6;">
              <p style="margin: 0 0 8px 0;">E-mail notifikasi otomatis ini dikirim sehubungan dengan aktivitas pre-order Anda di Jastip byDSI.</p>
              <p style="margin: 0;">&copy; 2026 Jastip byDSI. All Rights Reserved. Delivered with care from Singapore & Indonesia.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
  `;
}

/**
 * Sends transactional email notification using Resend (Vercel Serverless optimized).
 * Safe from crashing with graceful error/warning fallback if key is unconfigured.
 */
export async function sendEmailNotification(
  order: any, 
  type: OrderNotificationType
): Promise<boolean> {
  const emailTo = order.customer_email;
  if (!emailTo || !emailTo.trim()) {
    await addOrderNotificationLog(order.id, `Email skipped: Customer did not provide email address.`);
    return false;
  }

  const client = getResendClient();
  if (!client) {
    const warnMsg = `Email skipped: RESEND_API_KEY environment variable is not configured. (To: ${emailTo})`;
    console.warn(`[Notifications] ${warnMsg}`);
    await addOrderNotificationLog(order.id, warnMsg);
    return false;
  }

  try {
    const htmlContent = getEmailHtmlTemplate(order, type);
    
    let subject = 'Jastip byDSI - Notifikasi Pre-Order';
    if (type === 'create') subject = `🌸 Konfirmasi Pre-Order Jastip byDSI - ${order.order_code}`;
    else if (type === 'PAID') subject = `✅ Pembayaran Terverifikasi Jastip byDSI - ${order.order_code}`;
    else if (type === 'SHIPPED') subject = `📦 Pesanan Anda Telah Dikirim! - ${order.order_code}`;
    else if (type === 'COMPLETED') subject = `💕 Pesanan Selesai & Diterima - Terima Kasih! - ${order.order_code}`;

    // Sender default Resend onboarding email or verified sender domain
    const sender = process.env.RESEND_SENDER || 'onboarding@resend.dev';

    const { data, error } = await client.emails.send({
      from: `Jastip byDSI <${sender}>`,
      to: [emailTo.trim()],
      subject: subject,
      html: htmlContent,
    });

    if (error) {
      const errLog = `Email failed to send to ${emailTo}: ${error.message}`;
      console.error(`[Notifications] ${errLog}`);
      await addOrderNotificationLog(order.id, errLog);
      return false;
    }

    const successLog = `Email sent successfully to ${emailTo} (Status: ${type}, ID: ${data?.id})`;
    console.log(`[Notifications] ${successLog}`);
    await addOrderNotificationLog(order.id, successLog);
    return true;
  } catch (err: any) {
    const catchLog = `Email crashed: ${err.message || err}`;
    console.error(`[Notifications] ${catchLog}`);
    await addOrderNotificationLog(order.id, catchLog);
    return false;
  }
}

/**
 * Sends a notification using Meta's WhatsApp Cloud API.
 * Completely safe with graceful fallback if environment credentials are not present.
 */
export async function sendWhatsAppNotification(
  order: any, 
  type: OrderNotificationType
): Promise<boolean> {
  const token = process.env.WHATSAPP_TOKEN;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;

  if (!order.whatsapp || !order.whatsapp.trim()) {
    await addOrderNotificationLog(order.id, `WhatsApp skipped: Customer did not provide WhatsApp number.`);
    return false;
  }

  const cleanRecipient = order.whatsapp.trim().replace(/[\s+\-()]/g, '');

  if (!token || !phoneId) {
    const skipMsg = `WhatsApp skipped: WHATSAPP_TOKEN or WHATSAPP_PHONE_NUMBER_ID is not configured in .env.`;
    console.log(`[Notifications] ${skipMsg}`);
    await addOrderNotificationLog(order.id, skipMsg);
    return false;
  }

  try {
    const formattedPrice = Number(order.total_price).toLocaleString('id-ID');
    const appUrl = process.env.APP_URL || 'https://jastipbydsi.com';
    const trackingLink = order.tracking_token
      ? `${appUrl}/#track=${encodeURIComponent(order.tracking_token)}`
      : '';

    // Build the request body
    let requestBody: any;

    if (templateName) {
      // 1. Template-based notification (Required by Meta for initiating messages)
      // Variables: 1: Customer Name, 2: Order Code, 3: Product, 4: Status/Detail, 5: Price
      let statusText = '';
      if (type === 'create') statusText = 'Menunggu Konfirmasi Admin';
      else if (type === 'OFFER') statusText = 'Penawaran Harga Menunggu Persetujuan';
      else if (type === 'PAID') statusText = 'Pembayaran Terverifikasi & Sedang Diproses';
      else if (type === 'SHIPPED') statusText = `Telah Dikirim (Resi: ${order.resi_number || '-'})`;
      else if (type === 'COMPLETED') statusText = 'Selesai & Diterima';

      requestBody = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanRecipient,
        type: 'template',
        template: {
          name: templateName,
          language: { code: 'id' },
          components: [
            {
              type: 'body',
              parameters: [
                { type: 'text', text: order.customer_name },
                { type: 'text', text: order.order_code },
                { type: 'text', text: order.product },
                { type: 'text', text: statusText },
                { type: 'text', text: `Rp ${formattedPrice}` }
              ]
            }
          ]
        }
      };
    } else {
      // 2. Fallback text-based notification (Used for developer sandbox or quick testing)
      let bodyText = '';
      if (type === 'create') {
        bodyText = `Halo *${order.customer_name}*! 🌸\n\nPermintaan jastip Anda diterima dengan referensi: *${order.order_code}*.\n\n• Produk: ${order.product}\n• Jumlah: ${order.quantity} pcs\n• Harga katalog hanya estimasi. Admin akan memeriksa ketersediaan dan mengirim penawaran final.\n\n${trackingLink ? `Lacak pesanan: ${trackingLink}` : 'Gunakan tautan pelacakan privat yang diberikan saat pemesanan.'}`;
      } else if (type === 'OFFER') {
        bodyText = `Halo *${order.customer_name}*! Penawaran final untuk pesanan *${order.order_code}* sudah tersedia sebesar Rp ${formattedPrice}. Silakan buka halaman tracking untuk menyetujui atau menolak penawaran. ${trackingLink}`;
      } else if (type === 'PAID') {
        bodyText = `Halo *${order.customer_name}*! 🎉\n\nPembayaran untuk pesanan *${order.order_code}* telah berhasil diverifikasi oleh Admin. Slot Anda sudah diamankan dan sedang diproses belanja. Terima kasih banyak!\n\n${trackingLink ? `Lacak: ${trackingLink}` : 'Gunakan token pelacakan privat yang diberikan saat pemesanan.'}`;
      } else if (type === 'SHIPPED') {
        bodyText = `Halo *${order.customer_name}*! 📦\n\nKabar baik! Paket pesanan *${order.order_code}* Anda (${order.product}) telah diserahkan ke pihak kurir ekspedisi.\n\n• Nomor Resi: *${order.resi_number || '-'}*\n\nPaket sedang dalam perjalanan menuju ke alamat Anda.\n\n${trackingLink ? `Lacak: ${trackingLink}` : 'Gunakan token pelacakan privat yang diberikan saat pemesanan.'}`;
      } else if (type === 'COMPLETED') {
        bodyText = `Halo *${order.customer_name}*! 💕\n\nPre-Order Anda dengan referensi: *${order.order_code}* telah dinyatakan Selesai & Diterima. Terima kasih banyak atas kepercayaan Anda berbelanja dengan Jastip byDSI!\n\n${trackingLink ? `Lacak: ${trackingLink}` : 'Gunakan token pelacakan privat yang diberikan saat pemesanan.'}`;
      }

      requestBody = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to: cleanRecipient,
        type: 'text',
        text: {
          preview_url: false,
          body: bodyText
        }
      };
    }

    const res = await fetch(`https://graph.facebook.com/v18.0/${phoneId}/messages`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${token}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify(requestBody)
    });

    const data: any = await res.json();

    if (!res.ok) {
      const errMsg = `WhatsApp API Error: ${data.error?.message || JSON.stringify(data)}`;
      console.error(`[Notifications] ${errMsg}`);
      await addOrderNotificationLog(order.id, errMsg);
      return false;
    }

    const successLog = `WhatsApp sent successfully to ${cleanRecipient} (${templateName ? 'Template' : 'Text'}, ID: ${data.messages?.[0]?.id})`;
    console.log(`[Notifications] ${successLog}`);
    await addOrderNotificationLog(order.id, successLog);
    return true;
  } catch (err: any) {
    const catchLog = `WhatsApp crashed: ${err.message || err}`;
    console.error(`[Notifications] ${catchLog}`);
    await addOrderNotificationLog(order.id, catchLog);
    return false;
  }
}

/**
 * Triggers both Email & WhatsApp Cloud API notifications for an order status transition.
 */
export async function triggerOrderNotifications(
  order: any,
  type: OrderNotificationType
): Promise<void> {
  // Run notification sends in background so they do not block the API response
  Promise.allSettled([
    sendEmailNotification(order, type),
    sendWhatsAppNotification(order, type)
  ]).then((results) => {
    console.log(`[Notifications] Notifications completed for order ${order.order_code} status ${type}`);
  }).catch((err) => {
    console.error(`[Notifications] Background notifications crashed for order ${order.order_code}:`, err);
  });
}
