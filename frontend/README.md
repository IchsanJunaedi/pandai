# PANDAI — Frontend Dashboard

Frontend untuk backend PANDAI: agen AI niaga digital toko material bangunan. Semua data operasional dibaca dan diubah langsung melalui REST API backend; tidak ada database mock atau fallback `localStorage` untuk data toko.

Pembagian peran:

- **Pelanggan** berinteraksi lewat WhatsApp (atau halaman simulasi chat bila backend berjalan dengan `WA_MODE=simulasi`).
- **Admin** memakai dashboard ini untuk persetujuan, pembayaran, pengantaran, stok, bon, penggantian, rencana AI, pengaturan, dan laporan.
- **Supir** memakai halaman tugas untuk berangkat, mengunggah foto bukti, dan melaporkan gagal kirim.

## Prasyarat

- Node.js 20+ dan npm
- Backend PANDAI berjalan di `http://127.0.0.1:8000` (lihat README utama repo untuk PostgreSQL, migrasi, seed, dan `.env` backend)
- Database sudah di-seed sehingga akun `admin`, `supir1`, `supir2`, produk, dan data lain tersedia

## Menjalankan

```bash
cd frontend
npm install
cp .env.example .env    # opsional; default sudah cocok untuk development
npm run dev
```

Buka `http://localhost:5173`.

Pada development, Vite mem-proxy `/api` dan `/sehat` ke `http://127.0.0.1:8000` sehingga tidak perlu mengatur CORS backend. `VITE_API_BASE` default `/api`.

### Produksi

Build lalu sajikan `dist/`:

```bash
npm run build
npm run preview
```

Untuk produksi, atur `VITE_API_BASE` ke URL lengkap API (misalnya `https://api.contoh.id/api`) dan pastikan origin frontend terdaftar di `FRONTEND_ORIGIN` pada `.env` backend. Proxy Vite hanya berlaku untuk server development/preview.

| Variabel frontend | Default | Keterangan |
| --- | --- | --- |
| `VITE_API_BASE` | `/api` | Base URL REST API. Tidak ada data mock; semua request diarahkan ke sini. |
| `VITE_DEMO_ADMIN_PASSWORD` | kosong | Opsional, untuk tombol isi cepat akun `admin` di halaman login. Harus sama dengan `ADMIN_PASSWORD` backend. |
| `VITE_DEMO_SUPIR_PASSWORD` | kosong | Opsional, untuk tombol isi cepat akun `supir1`/`supir2`. Harus sama dengan `SUPIR_PASSWORD` backend. |

## Akun demo

Akun mengikuti hasil seed backend:

| Peran | Username | Password |
| --- | --- | --- |
| Admin | `admin` | nilai `ADMIN_PASSWORD` di `.env` backend |
| Sopir | `supir1`, `supir2` | nilai `SUPIR_PASSWORD` di `.env` backend |

Contoh di README backend memakai `admin-demo` dan `supir-demo`. Frontend tidak lagi meng-hardcode password lama `admin123`.

## Fitur dan integrasi API

### Publik
- `/` — beranda dan status koneksi `/sehat`.
- `/chat` — simulasi percakapan pelanggan melalui `POST /simulasi/chat`, `POST /simulasi/foto`, dan `GET /simulasi/pesan`. Hanya aktif saat backend `WA_MODE=simulasi` dan bukan URL publik https.
- `/login` — login memakai `POST /auth/login`; token disimpan sebagai sesi 12 jam dan diverifikasi lewat `GET /auth/me`.

### Admin
- `/admin` — ikhtisar: `GET /ringkasan`, `GET /rekap` (14 hari), `GET /orders`, `GET /pelanggan`, `GET /produk`.
- `/admin/persetujuan` — antrean persetujuan, pembayaran, bukti terima, dan refund via endpoint `/orders/{id}/*`.
- `/admin/transaksi` dan `/admin/transaksi/:id` — daftar/detail order, ubah, batal, pembayaran, siapkan, serahkan, bukti kirim, nota.
- `/admin/kasir` — penjualan langsung `POST /kasir/penjualan`.
- `/admin/chat` — daftar pelanggan, riwayat chat, edit pelanggan, dan balasan notifikasi.
- `/admin/penggantian` — siklus penggantian barang (`/penggantian`, `/orders/{id}/penggantian`).
- `/admin/rencana` — rencana kerja AI (`GET /rencana`, `GET /rencana/{id}`).
- `/admin/barang` — katalog (`GET/POST/PATCH /produk`).
- `/admin/stok` — stok masuk, opname, minimum, dan riwayat aktivitas dari `/log-admin`.
- `/admin/restok` — saran restok (`/restok`, `/restok/{id}/setujui|tolak`), tambah stok.
- `/admin/hasil-ai` — hasil kerja AI (`GET /kinerja-ai`).
- `/admin/pengaturan` — tarif ongkir (`GET/PUT /ongkir`) dan info toko (`GET/PUT /info-toko`).
- `/admin/kas` — bon, pembayaran bon, dan pengingat (`/bon`, `/pengingat`).
- `/admin/laporan` — rekap harian/periode dari `GET /rekap?tanggal=`.
- `/admin/notifikasi` — antrean pesan keluar dan balasan ke pelanggan (`/notifikasi`, `/notifikasi/{id}/balas`).
- `/admin/jadwal` — jadwal pengantaran order dan penggantian.
- `/admin/log` — log aktivitas admin dan log pemanggilan tool AI (`/log-admin`, `/log-agen`).

Alias lama tetap diarahkan: `/admin/kategori` → `/admin/barang`, `/admin/prediksi` → `/admin/restok`, `/admin/ongkir` dan `/admin/info-toko` → `/admin/pengaturan`, `/admin/pelanggan` → `/admin/chat`, `/produk` → `/chat`.

### Supir
- `/sopir` — daftar tugas dari `GET /supir/tugas`.
- `/sopir/tugas/:id` — detail tugas (id delivery), berangkat (`POST /supir/tugas/{id}/berangkat`), unggah foto (`POST /supir/tugas/{id}/bukti`, multipart field `foto`), lapor gagal (`POST /supir/tugas/{id}/gagal`).

## Catatan kompatibilitas

- Status order, status pembayaran, status pengiriman, dan metode bayar mengikuti backend: `transfer|bon|toko`, `pengambilan: antar|ambil`, status pembayaran `menunggu|bukti_masuk|lunas|ditolak|refund`, status pengiriman `dijadwalkan|dikirim|bukti_masuk|gagal|diterima|batal`.
- Foto bukti diakses lewat `GET /api/files/{path}` dengan header Authorization; frontend mengambil blob terautentikasi lalu menampilkannya.
- Katalog publik dan chat AI lokal mock dihapus karena backend tidak menyediakan endpoint katalog publik dan menjadikan WhatsApp sebagai kanal pelanggan. Katalog produk tetap tersedia untuk admin di `/admin/barang`.
- CRUD kategori/merek lokal dihapus karena backend menyimpan kategori/merek sebagai atribut produk tanpa endpoint master terpisah.
- Buku kas manual dan tutup kas lokal dihapus karena backend tidak menyediakan endpoint tersebut; laporan uang masuk diambil dari `/rekap`.

## Skrip

```bash
npm run dev       # server pengembangan port 5173, proxy /api -> 127.0.0.1:8000
npm run build     # tsc -b && vite build
npm run preview   # pratinjau build port 4173
npm run lint      # oxlint
```

## Struktur

```text
src/
  App.tsx                  # routing publik/admin/supir
  components/
    FileImage.tsx          # ambil foto /api/files dengan Authorization
    layouts.tsx            # layout publik, admin, supir, guard role
    ui.tsx                 # komponen UI dasar dan token tone
  lib/
    api.ts                 # fetch client, sesi token, upload, blob, pagination
    types.ts               # tipe request/response backend
    format.ts              # format rupiah/tanggal/status dan helper UI
    hooks.ts               # useAsyncData, useActionLoading
    store.tsx              # PandaiProvider: auth, sesi, ringkasan
  pages/
    public/                # beranda, simulasi chat, login
    admin/                 # seluruh modul dashboard
    supir/                 # daftar dan detail tugas supir
```

## Batasan

- Frontend membutuhkan backend aktif; tanpa backend halaman admin akan menampilkan error koneksi dan tidak memakai data palsu.
- Endpoint simulasi chat otomatis mati jika backend memakai `WA_MODE=fonnte` atau `PUBLIC_BASE_URL` berisi alamat https.
- Notifikasi WhatsApp nyata, pembayaran, dan ekspor Google Sheets dikendalikan backend; frontend hanya menampilkan/mengirim aksi yang tersedia di API.
