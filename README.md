# Jastip by DSI

**Aplikasi web untuk mempermudah pengelolaan layanan jasa titip (jastip), mulai dari katalog produk, pemesanan, konfirmasi ketersediaan, pembayaran, hingga pengiriman.**

## Tentang Project

Jastip by DSI merupakan aplikasi web yang dirancang untuk membantu admin mengelola layanan jasa titip dan mempermudah pelanggan melakukan pemesanan.

Sistem ini menggunakan mekanisme konfirmasi pesanan oleh admin sebelum pelanggan melakukan pembayaran. Dengan demikian, pelanggan tidak langsung membayar berdasarkan informasi katalog yang belum tentu mencerminkan ketersediaan barang terkini.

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
*Simplifying the Jastip Management Process.*
