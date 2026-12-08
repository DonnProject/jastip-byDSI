# Jastip by DSI

**Aplikasi web untuk mempermudah pengelolaan layanan jasa titip (jastip), mulai dari katalog produk, pemesanan, konfirmasi ketersediaan, pembayaran, hingga pengiriman.**

## Tentang Project

Jastip by DSI merupakan aplikasi web yang dirancang untuk membantu admin mengelola layanan jasa titip dan mempermudah pelanggan melakukan pemesanan.

Sistem ini menggunakan mekanisme konfirmasi pesanan oleh admin sebelum pelanggan melakukan pembayaran. Dengan demikian, pelanggan tidak langsung membayar berdasarkan informasi katalog yang belum tentu mencerminkan ketersediaan barang terkini.

**Prerequisites:** Node.js 22 or newer (declared in `package.json` for deployment platforms).
## Fitur Utama

### Pelanggan
- Melihat katalog produk.
- Melihat informasi ketersediaan produk.
- Memilih produk dan mengajukan pesanan.
- Menerima penawaran harga dari admin.
- Menyetujui atau menolak penawaran.
- Mengunggah bukti pembayaran.
- Memantau status pesanan.

### Admin
- Dashboard ringkasan pesanan.
- Mengelola katalog produk.
- Mengelola dan memeriksa pesanan.
- Mengonfirmasi ketersediaan produk.
- Menentukan harga akhir dan biaya tambahan.
- Memverifikasi pembayaran.
- Memperbarui status pesanan.
- Mengelola informasi pengiriman.

1. Install dependencies:
   `npm install`
2. Set `GEMINI_API_KEY`, `SUPABASE_URL`, and `SUPABASE_SERVICE_ROLE_KEY` in [.env.local](.env.local). Supabase is the only runtime database; keep the service-role key server-only and never prefix it with `VITE_`. If Supabase is missing or unavailable, database-backed routes fail closed with HTTP 503.
3. Run the app:
   `npm run dev`
## Alur Pemesanan

1. Pelanggan melihat katalog produk.
2. Pelanggan memilih produk dan mengirim permintaan pesanan.
3. Admin memeriksa ketersediaan produk.
4. Admin mengirim penawaran harga kepada pelanggan.
5. Pelanggan menyetujui atau menolak penawaran.
6. Jika disetujui, pelanggan melakukan pembayaran.
7. Admin memverifikasi pembayaran.
8. Admin memproses pembelian dan pengemasan.
9. Admin memperbarui informasi pengiriman.
10. Pelanggan memantau pesanan hingga selesai.

### Informasi Ketersediaan Produk

1. Take and verify a database backup and a Storage export. Do not remove the legacy `payment_receipt` column or its values during this migration.
2. Set `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` in the server/Vercel environment. The service-role key bypasses RLS; keep it server-only and never prefix it with `VITE_`. Rotate any previously exposed/default admin passwords. Legacy admin rows using the deprecated static SHA-256 password must be rehashed by an operator before deployment; run `npm run admin:password -- <username>` locally to set a new password through a hidden terminal prompt. The account rows are retained.
3. Run `supabase_schema.sql` in the Supabase SQL Editor during a maintenance window. It enables RLS without public table policies, makes `payment-receipts` private, removes policies targeting that bucket, adds a restrictive policy that denies client access to that bucket even if a generic storage policy exists, maps existing public Storage URLs to private object paths, and creates the atomic shared rate-limit functions/table. The order-code sequence is initialized from existing data; pause order creation while applying the script.
4. Apply `supabase/migrations/20261208000000_jastip_order_workflow.sql` after the schema script. It is additive: it snapshots existing order items/statuses, adds offer and payment history, and replaces order creation/status RPCs with the request → offer → payment workflow. Review the backfill against a verified backup first. This repository does not apply this migration to production automatically.
5. With the same server-only credentials available locally, run `npm run migrate:receipts`. This pages in stable, ascending order-ID batches and copies legacy image data URLs into the private bucket. Unsupported values are reported and left untouched. Original `payment_receipt` values remain in the database; existing URL-based receipts remain in Storage and the SQL migration records their object paths. The script rechecks ambiguous updates before removing an uploaded object and reports cleanup failures.
6. In Supabase, verify the bucket is private, public/anonymous reads fail, and authenticated admin endpoints return only short-lived signed URLs. Purge any CDN/cache copies of previously public receipt URLs. Keep the backup and old database values until the migrated receipts have been reviewed.
6. Existing order codes are no longer credentials. An admin must issue a new tracking token for each existing order and deliver its tracking link privately to that customer. Do not send tokens through public channels.

Supabase is the sole runtime database. Existing data from any retired database must be migrated into Supabase before deployment; the application does not read or synchronize legacy databases. The retained receipt migration script is a one-time Supabase Storage migration tool and is not imported by the production runtime.

Tracking, receipt-upload, and admin-login limits use atomic shared counters in Supabase, keyed by a SHA-256 digest of the limiter key. No separate paid rate-limit service is required. If Supabase is unavailable, the protected routes fail closed with HTTP 503. Expired counter records are reset when next used, but old unused keys are not automatically purged; arrange periodic cleanup of expired rate-limit rows for long-lived deployments.
| Status | Keterangan |
|---|---|
| Tersedia di Store | Produk tercatat tersedia di toko |
| Perlu Konfirmasi | Ketersediaan perlu diperiksa admin |
| Tidak Tersedia | Produk tidak dapat dipilih |

Informasi katalog merupakan referensi awal, bukan jaminan ketersediaan barang.

## Status Pesanan

Alur status pesanan:

`Pending Confirmation` → `Awaiting Approval` → `Awaiting Payment` → `Payment Verification` → `Paid` → `Ordered` → `Packing` → `Shipped` → `Completed`

Pesanan juga dapat dibatalkan sesuai kondisi dan kebijakan sistem.

## Tech Stack

- **Frontend:** React, TypeScript, Vite
- **Backend:** Node.js, Express
- **Database:** Supabase PostgreSQL
- **Storage:** Supabase Storage
- **Deployment:** Vercel

## Persyaratan

Sebelum menjalankan project, pastikan sudah tersedia:

- Node.js
- npm
- Git
- Akun Supabase untuk konfigurasi database dan storage

## Instalasi Lokal

Clone repository:

```bash
git clone https://github.com/DonnProject/jastip-byDSI.git
```

Masuk ke direktori project:

```bash
cd jastip-byDSI
```

Install dependencies:

```bash
npm install
```

Konfigurasikan environment variables berdasarkan `.env.example`.

Jangan memasukkan nilai secret ke repository.

Jalankan aplikasi menggunakan script development yang tersedia di `package.json`.

## Environment Variables

Aplikasi membutuhkan konfigurasi backend dan autentikasi admin.

Variabel utama:

| Variabel | Keterangan |
|---|---|
| `SUPABASE_URL` | URL project Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | Kredensial server untuk akses Supabase |
| `JWT_SECRET` | Secret untuk autentikasi admin |

**Penting:** `SUPABASE_SERVICE_ROLE_KEY` dan `JWT_SECRET` hanya boleh disimpan di environment server. Jangan pernah mengeksposnya melalui frontend atau repository publik.

Gunakan `.env.example` sebagai referensi nama variabel dan format konfigurasi.

## Database

Project menggunakan Supabase PostgreSQL sebagai database utama.

Supabase Storage digunakan untuk menyimpan file bukti pembayaran secara privat.

Pastikan schema database, tabel, fungsi, dan kebijakan akses sudah sesuai dengan versi aplikasi sebelum menjalankan deployment.

Jangan menganggap database sudah siap hanya dengan membuat project Supabase. Konfigurasi dan pengujian koneksi tetap diperlukan.

## Testing dan Build

Periksa kualitas TypeScript:

```bash
npm run lint
```

Jalankan automated tests:

```bash
npm test
```

Buat production build:

```bash
npm run build
```

Pastikan seluruh pemeriksaan berhasil sebelum melakukan deployment.

## Deployment

Project disiapkan untuk deployment melalui Vercel.

Sebelum deployment:

1. Hubungkan repository GitHub ke Vercel.
2. Atur environment variables di pengaturan project Vercel.
3. Pastikan Supabase URL dan kredensial server sudah benar.
4. Pastikan konfigurasi database dan storage sudah siap.
5. Jalankan deployment.
6. Uji alur pelanggan dan admin pada lingkungan deployment.

## Keamanan

- Kredensial server tidak boleh diekspos ke frontend.
- Bukti pembayaran menggunakan penyimpanan privat.
- Autentikasi admin menggunakan JWT.
- Aplikasi harus gagal dengan aman ketika konfigurasi database wajib tidak tersedia.
- Jangan commit file `.env` atau kredensial asli.

## Repository

GitHub: https://github.com/DonnProject/jastip-byDSI

---

**Jastip by DSI**  
*Developed by Dony*
