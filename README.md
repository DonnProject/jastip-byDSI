# Jastip-ByDSI

**Jasa Titip By DSI** adalah aplikasi web untuk mempermudah pengelolaan layanan jasa titip, mulai dari katalog produk, pemesanan pelanggan, konfirmasi ketersediaan, penawaran harga, pembayaran, hingga pengiriman pesanan.

## Tentang Project

Jastip-ByDSI dikembangkan untuk membantu admin mengelola pesanan jasa titip secara lebih terstruktur sekaligus memberikan kemudahan bagi pelanggan dalam melakukan pemesanan secara online.

Sistem menerapkan mekanisme konfirmasi pesanan sebelum pembayaran. Dengan demikian, admin dapat memeriksa ketersediaan produk dan menentukan total biaya akhir sebelum pelanggan melakukan pembayaran.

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
- Melihat ringkasan pesanan melalui dashboard.
- Mengelola katalog produk.
- Melihat dan mengelola pesanan pelanggan.
- Mengonfirmasi ketersediaan produk.
- Menentukan harga dan biaya tambahan.
- Memverifikasi pembayaran.
- Mengelola proses pembelian dan pengemasan.
- Mengisi informasi pengiriman.
- Memperbarui status pesanan.

## Alur Pemesanan

1. Pelanggan membuka katalog dan memilih produk.
2. Pelanggan mengirim permintaan pesanan.
3. Admin memeriksa ketersediaan produk.
4. Admin menentukan harga dan biaya tambahan jika diperlukan.
5. Admin mengirimkan penawaran harga kepada pelanggan.
6. Pelanggan menyetujui atau menolak penawaran.
7. Jika penawaran disetujui, pelanggan melakukan pembayaran.
8. Admin memverifikasi pembayaran.
9. Setelah pembayaran terverifikasi, admin melakukan pembelian dan menyiapkan pesanan.
10. Admin memperbarui informasi pengiriman dan status pesanan.
11. Pelanggan menerima pesanan dan proses selesai.

**Catatan:** Permintaan pesanan belum menjamin ketersediaan produk. Pembayaran dilakukan setelah admin memberikan penawaran dan pelanggan menyetujuinya.

## Teknologi yang Digunakan

- **Frontend:** React, TypeScript, Vite
- **Backend:** Node.js, Express
- **Database:** Supabase PostgreSQL
- **Penyimpanan File:** Supabase Storage
- **Package Manager:** npm

## Persyaratan

Sebelum menjalankan project, pastikan perangkat sudah memiliki:

- Node.js
- npm
- Git
- Akun dan project Supabase

## Instalasi

### 1. Clone Repository

```bash
git clone https://github.com/donnn126798-code/jastip-byDSI.git
```

Masuk ke direktori project:

```bash
cd jastip-byDSI
```

### 2. Instal Dependency

```bash
npm install
```

### 3. Konfigurasi Environment

Buat file `.env` pada direktori utama project dengan mengacu pada `.env.example`.

Isi variabel konfigurasi yang diperlukan:

```env
SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
JWT_SECRET=
APP_URL=
```

Lengkapi variabel lain sesuai kebutuhan fitur yang digunakan.

**Penting:**
- Jangan mengunggah file `.env` ke repository.
- Jangan membagikan `SUPABASE_SERVICE_ROLE_KEY` kepada publik.
- Jangan membagikan `JWT_SECRET`.
- Pastikan kredensial pribadi hanya digunakan di lingkungan server.

### 4. Menjalankan Project

Jalankan server pengembangan:

```bash
npm run dev
```

## Perintah yang Tersedia

| Perintah | Fungsi |
|---|---|
| `npm run dev` | Menjalankan server pengembangan |
| `npm run lint` | Memeriksa TypeScript |
| `npm test` | Menjalankan pengujian |
| `npm run build` | Membuat build aplikasi |

## Database dan Penyimpanan

Jastip-ByDSI menggunakan **Supabase PostgreSQL** sebagai database utama dan **Supabase Storage** untuk penyimpanan file bukti pembayaran.

Konfigurasi Supabase harus tersedia agar aplikasi dapat mengakses database dan menjalankan fitur yang membutuhkan penyimpanan data.

Akses terhadap data dan file harus mengikuti mekanisme autentikasi serta otorisasi yang diterapkan pada aplikasi.

## Keamanan

Beberapa hal yang perlu diperhatikan:

- Kredensial disimpan melalui environment variable.
- `SUPABASE_SERVICE_ROLE_KEY` hanya digunakan di sisi server.
- Bukti pembayaran disimpan menggunakan penyimpanan privat.
- Endpoint admin harus dilindungi autentikasi dan otorisasi.
- File konfigurasi rahasia tidak boleh dimasukkan ke repository.
- Data pelanggan harus dijaga dan tidak dibagikan sembarangan.

## Status Project

**Dalam tahap pengembangan dan pengujian.**

Fitur dan konfigurasi dapat mengalami perubahan seiring proses pengembangan.

---

**Dikembangkan oleh Dony Dwi Ristanto**
