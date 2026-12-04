# Jastip-ByDSI

**Jasa Titip By DSI** — Aplikasi web untuk mempermudah pengelolaan layanan jasa titip, mulai dari katalog produk, pemesanan pelanggan, konfirmasi harga, pembayaran, hingga pengiriman pesanan.

## Tentang Project

Jastip-ByDSI dikembangkan untuk membantu admin mengelola pesanan jasa titip dengan alur yang lebih terstruktur dan memudahkan pelanggan melakukan pemesanan secara online.

Sistem menggunakan mekanisme konfirmasi pesanan sebelum pembayaran agar admin dapat memastikan ketersediaan produk dan menentukan total biaya akhir.

## Fitur Utama

### Pelanggan
- Melihat katalog produk.
- Melihat informasi ketersediaan produk.
- Mengirim permintaan pesanan.
- Melihat rincian dan penawaran harga.
- Menyetujui atau menolak penawaran.
- Mengunggah bukti pembayaran.
- Melacak status pesanan.

### Admin
- Dashboard ringkasan pesanan.
- Mengelola katalog produk.
- Melihat dan mengelola pesanan.
- Mengonfirmasi ketersediaan produk.
- Menentukan harga dan biaya tambahan.
- Memverifikasi pembayaran.
- Mengelola proses pembelian dan pengiriman.
- Memperbarui status pesanan.

## Alur Pemesanan

1. Pelanggan memilih produk dari katalog.
2. Pelanggan mengirim permintaan pesanan.
3. Admin memeriksa ketersediaan dan menentukan harga.
4. Admin mengirimkan penawaran kepada pelanggan.
5. Pelanggan menyetujui atau menolak penawaran.
6. Jika disetujui, pelanggan melakukan pembayaran.
7. Admin memverifikasi pembayaran.
8. Admin melakukan pembelian dan menyiapkan pesanan.
9. Admin mengisi informasi pengiriman.
10. Pelanggan menerima pesanan dan proses selesai.

## Tech Stack

*Sesuaikan dengan dependency dan implementasi aktual project.*

- Frontend: React, TypeScript, Vite
- Backend: Node.js, Express
- Database: Supabase PostgreSQL
- Storage: Supabase Storage
- Package Manager: npm

## Persyaratan

- Node.js
- npm
- Git
- Akun dan project Supabase

## Instalasi

Clone repository:

```bash
git clone https://github.com/donnn126798-code/jastip-byDSI.git
cd jastip-byDSI
```

Install dependency:

```bash
npm install
```

## Konfigurasi Environment

Buat file `.env` berdasarkan `.env.example`.

Isi konfigurasi yang diperlukan:

```env
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
JWT_SECRET=
APP_URL=
```

Tambahkan konfigurasi lain sesuai kebutuhan fitur yang aktif.

**Penting:** Jangan pernah memasukkan file `.env`, Supabase Service Role Key, JWT Secret, atau credential pribadi ke repository publik.

## Menjalankan Project

Mode development:

```bash
npm run dev
```

Pemeriksaan TypeScript:

```bash
npm run lint
```

Menjalankan test:

```bash
npm test
```

Build production:

```bash
npm run build
```

## Database

Project menggunakan Supabase sebagai database utama.

Pastikan:
- Supabase URL dan Service Role Key sudah dikonfigurasi.
- Struktur tabel dan migration sudah diterapkan.
- Supabase Storage sudah disiapkan untuk kebutuhan penyimpanan bukti pembayaran.
- Akses data mengikuti kebijakan keamanan yang diterapkan.

## Keamanan

- Credential disimpan melalui environment variables.
- Service Role Key hanya digunakan di server.
- Bukti pembayaran tidak boleh dapat diakses secara publik tanpa otorisasi.
- Endpoint admin harus memiliki autentikasi dan otorisasi.
- Jangan mengunggah data pelanggan atau credential ke repository.

## Status Project

Project sedang dalam tahap pengembangan dan pengujian.

---

**Jastip-ByDSI**  
Developed by Dony Dwi Ristanto.
