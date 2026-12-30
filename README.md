# PANDAI: Pengelola Agen Niaga Digital berbasis AI

Agen AI di WhatsApp untuk toko material bangunan. Customer bertanya, membandingkan merek, menghitung kebutuhan bahan, dan
memesan lewat chat. Admin toko yang mengambil keputusan, lewat API atau dashboard.

**AI menyiapkan, manusia memutuskan.**

- Tema lomba: *Agentic Era: Human-AI Collaboration in the Digital Economy*
- Isi repo ini: backend, agen AI, dan REST API. Dashboard admin dikerjakan terpisah dan memakai API ini.
- Status: purwarupa. Produk, harga, stok, dan rekening di repo ini **data contoh**.

```mermaid
flowchart LR
  C[Customer di WhatsApp] -->|chat| W[Webhook]
  W --> A[Agen AI]
  A -->|memanggil tool| K[Kode: stok, harga, order, rencana]
  A -->|mencari| R[(Pengetahuan: pgvector)]
  K --> D[(PostgreSQL)]
  K -->|butuh keputusan| M[Admin]
  M -->|setujui, tolak, tandai lunas| K
  K -->|pesan otomatis| C
```

## Daftar isi

1. [Fitur utama](#1-fitur-utama-key-features)
2. [Tech stack](#2-tech-stack)
3. [Kebutuhan sistem](#3-kebutuhan-sistem-system-prerequisites)
4. [Environment variables](#4-environment-variables)
5. [Cara menjalankan](#5-cara-menjalankan-getting-started)
6. [Contoh pemakaian](#6-contoh-pemakaian-usage-example)
7. [Akun demo](#7-akun-demo-demo-credentials)
8. [Lisensi dan ucapan terima kasih](#8-lisensi-dan-ucapan-terima-kasih-license--acknowledgments)
9. [Detail teknis](#detail-teknis)

## 1. Fitur utama (Key Features)

- **Tanya jawab dari data toko.** Produk, stok, harga, kebijakan toko, masalah rumah (bocor, rembes, retak), dan daftar
  barang untuk membangun atau renovasi. Tahan salah ketik dan singkatan.
- **Menjalankan aksi, bukan hanya menjawab.** Agen memanggil tool untuk mengecek stok, menghitung bahan, membuat draf order,
  membatalkan, dan mengecek status.
- **Menyusun rencana bertahap.** Untuk tembok bata, agen menyusun langkah, lalu menyusun ulang kalau stok kurang atau lewat
  budget. Tiap langkah dan versinya tersimpan dan bisa ditampilkan di dashboard.
- **Menyelamatkan penjualan yang hampir tidak jadi.** Barang yang dicari tapi tidak ada dicatat per orang, lalu pelanggannya
  dikabari begitu barangnya masuk. Barang sisa ditawarkan hanya ke pelanggan yang butuhnya pas, dengan harga terendah dari admin.
  Pesanan yang tidak dibalas ditanyakan sekali, dan alasan tidak jadinya dicatat untuk owner. Tiap Senin admin menerima perkiraan rupiahnya. Coba dengan `python -m scripts.contoh_penyelamat`.
- **Manusia tetap memutuskan.** Customer menyetujui ringkasan, admin menyetujui order dan menandai lunas. Agen tidak punya
  tool untuk itu.
- **Alur toko lengkap.** Pembayaran transfer, bon, atau di toko; link upload bukti bayar; pengiriman dan foto bukti dari
  supir; stok yang ditahan otomatis; penggantian barang; rekap harian.
- **Bisa diaudit.** Semua pemanggilan tool dan keputusan manusia tercatat.

## 2. Tech Stack

| Komponen | Teknologi | Versi |
|---|---|---|
| Bahasa | Python | 3.11 atau lebih baru (diuji di 3.11.17) |
| Database | PostgreSQL + ekstensi pgvector | 17 dan 1.0.0 (image `pgvector/pgvector:pg17`) |
| Model chat | `deepseek-v4.1-flash-1017` lewat SumoPod | API yang kompatibel dengan OpenAI |
| Model embedding | `intfloat/multilingual-e5-small` | 384 dimensi, berjalan lokal tanpa API |
| WhatsApp | Fonnte | Opsional; bawaannya mode simulasi |

| Library | Versi | Kegunaan |
|---|---|---|
| fastapi | 0.168.4 | REST API dan dokumentasi `/docs` |
| uvicorn | 0.58.0 | Server |
| pydantic | 2.14.4 | Validasi data dan skema tool AI |
| pydantic-settings | 2.16.4 | Membaca `.env` |
| psycopg | 3.3.11 | Koneksi PostgreSQL |
| pgvector | 0.5.1 | Tipe vektor untuk pencarian makna |
| openai | 3.76.1 | Klien API model chat |
| fastembed | 0.10.0 | Menjalankan model embedding secara lokal |
| apscheduler | 3.11.4 | Job terjadwal |
| httpx | 0.29.0 | Memanggil API Fonnte |
| argon2-cffi | 25.1.0 | Hash password |
| pillow | 13.0.0 | Memeriksa dan menyimpan ulang foto bukti bayar |
| python-multipart | 0.0.37 | Upload file |
| tzdata | terbaru | Zona waktu WIB |
| pytest | 9.2.0 | Tes |

Agen memakai loop tool calling buatan sendiri (`app/agent/loop.py`), tanpa framework agen.

## 3. Kebutuhan Sistem (System Prerequisites)

- Docker dengan Docker Compose
- Python 3.11 atau lebih baru
- Port 5433 (database) dan 8000 (API) tidak sedang dipakai
- Ruang kosong sekitar 2 GB, termasuk model embedding sekitar 0,5 GB yang diunduh sekali
- Koneksi internet dan API key model chat. Tanpa API key, demo dengan naskah tiruan tetap bisa dijalankan.

Perintah di bawah untuk macOS dan Linux. Di Windows, pakai WSL.

## 4. Environment Variables

Salin `.env.example` menjadi `.env`, lalu isi. **Jangan commit file `.env`.** Untuk mencoba di komputer sendiri, cukup isi
`CHAT_API_KEY`, `ADMIN_PASSWORD`, dan `SUPIR_PASSWORD`.

| Nama | Keterangan |
|---|---|
| `POSTGRES_PASSWORD`, `DATABASE_URL` | Password di keduanya harus sama |
| `TEST_DATABASE_URL` | Khusus tes, nama database wajib berakhiran `_test` karena isinya dihapus |
| `CHAT_API_KEY`, `CHAT_BASE_URL`, `CHAT_MODEL` | API yang kompatibel dengan OpenAI; modelnya harus mendukung tool calling |
| `EMBED_MODEL` | Model E5 lokal, tanpa API. Bawaan `intfloat/multilingual-e5-small` (384 dimensi, sama dengan kolom database) |
| `RAG_BATAS_KEMIRIPAN`, `RAG_BATAS_KATA` | Hasil hitungan `scripts/nilai_rag.py`, lihat bagian RAG |
| `WA_MODE` | `simulasi` (tidak mengirim apa pun) atau `fonnte` |
| `FONNTE_TOKEN`, `WEBHOOK_SECRET`, `ADMIN_WA` | Wajib kalau `WA_MODE=fonnte`. Nomor ditulis `62...`. `ADMIN_WA` adalah nomor owner: menerima kabar toko dan boleh mencatat barang masuk lewat chat, jadi harus berbeda dari nomor toko yang tersambung ke Fonnte |
| `PUBLIC_BASE_URL` | Alamat publik server (https) untuk link upload bukti bayar. Kosong = tagihan tanpa link |
| `LOG_PAYLOAD_WEBHOOK` | `true` sementara saja, untuk melihat payload Fonnte asli di log |
| `INFO_REKENING`, `QRIS_URL` | Tampil di tagihan customer, tidak pernah dikirim ke LLM |
| `FRONTEND_ORIGIN` | Origin untuk CORS, pisahkan dengan koma. Alamat `https://` pertama juga dipakai untuk tautan dashboard di WhatsApp admin |
| `ADMIN_PASSWORD`, `SUPIR_PASSWORD` | Password awal, dipakai seed |
| `SHEETS_WEBHOOK_URL`, `SHEETS_WEBHOOK_SECRET` | Opsional, lihat bagian Google Sheets |
| `OSRM_URL` | Opsional, layanan rute untuk perkiraan jam tiba. Tanpa API key. Kosong = dihitung dari garis lurus |

Ongkir, batas waktu, jatuh tempo, dan rumus kebutuhan material ada di `config_toko.toml`. **Semua angkanya contoh.**
Tarif ongkir di file itu hanya angka awal; ongkir tiap pesanan diisi admin saat menyetujui.

## 5. Cara Menjalankan (Getting Started)

```bash
git clone https://github.com/IchsanJunaedi/pandai.git && cd pandai
cp .env.example .env            # lalu isi, lihat bagian 4 dan 7
docker compose up -d --wait     # PostgreSQL + pgvector di port 5433
python3.11 -m venv .venv && .venv/bin/pip install -r requirements.txt

.venv/bin/python -m migrations.jalankan   # buat tabel
.venv/bin/python -m app.db.seed           # 1 admin, 2 supir, 120 produk contoh; aman diulang untuk menambah yang baru
.venv/bin/python -m app.rag.ingest        # masukkan knowledge/ ke pgvector
.venv/bin/uvicorn app.main:app --port 8000
```

Buka http://localhost:8000/docs untuk mencoba API-nya. Jalankan **satu worker saja**: antrean chat per nomor, pembatas login,
dan job terjadwal hidup di dalam proses.

## 6. Contoh Pemakaian (Usage Example)

### Demo sekali jalan

```bash
.venv/bin/python -m scripts.demo                  # dengan LLM asli
.venv/bin/python -m scripts.demo --tanpa-openai   # balasan AI memakai naskah tiruan
.venv/bin/python -m app.simulasi                  # chat manual di terminal
.venv/bin/python -m app.simulasi --nomor 62...    # isi ADMIN_WA untuk mencoba chat sebagai owner
```

Alurnya: tanya -> bandingkan merek -> pesan -> SETUJU -> admin setuju -> foto bukti -> lunas -> siapkan -> supir
berangkat -> foto barang -> admin periksa -> selesai -> nota -> rekap. Skrip demo memakai database `pandai_demo`
yang dibuat ulang setiap dijalankan.

### Contoh percakapan

Ringkasan dari uji dengan model asli:

> **Customer:** mau bangun tembok bata merah 20 m2, budget 2.050.000 sudah sama ongkir, transfer, antar ke Jl. Melati 5
>
> **PANDAI:** Totalnya Rp2.108.800, lebih Rp58.800 dari budget. Pilihannya: budget dilewat sedikit, atau ganti ke bata ringan
> dengan total Rp2.000.125. Mau pilih yang mana?
>
> **Customer:** oke ganti bata ringan aja
>
> **PANDAI:** Sudah diganti ke bata ringan, Kak. Kalau sudah cocok, balas SETUJU #1.
>
> **Customer:** SETUJU
>
> **PANDAI:** Pesanan #1 sudah masuk ke admin. Nanti dikabari setelah dicek.

Di balik layar, versi pertama rencana tercatat `gagal` di langkah budget, lalu versi kedua `selesai`. Lihat dengan
`GET /api/rencana/{id}`.

### Lewat API

```bash
API=http://localhost:8000/api
TOKEN=$(curl -s $API/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"PASSWORD_ADMIN"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["token"])')
AUTH="Authorization: Bearer $TOKEN"; JSON='Content-Type: application/json'

# Berpura-pura jadi customer (hanya WA_MODE=simulasi, dan mati kalau PUBLIC_BASE_URL berisi alamat https)
curl $API/simulasi/chat -H "$JSON" -d '{"nomor":"6281234567890","pesan":"Semen ada apa saja?"}'

curl "$API/orders?status=menunggu_admin&halaman=1&per_halaman=20" -H "$AUTH"
curl -X POST $API/orders/1/setujui -H "$AUTH"
curl -X POST $API/orders/1/pembayaran/lunas -H "$AUTH" -H "$JSON" -d '{"nominal_masuk":690123,"ref_mutasi":"TRX001"}'
curl -X POST $API/orders/1/siapkan -H "$AUTH" -H "$JSON" \
  -d '{"hitung_fisik_sesuai":true,"supir_id":2,"jadwal":"2026-01-31T09:00:00+07:00"}'
curl -X POST $API/supir/tugas/1/bukti -H "Authorization: Bearer $TOKEN_SUPIR" -F foto=@foto.jpg
curl "$API/rekap?tanggal=2026-01-31" -H "$AUTH"
```

Daftar selalu berbentuk `{data, halaman, per_halaman, total}`. Error selalu berbentuk:

```json
{"error": {"kode": "nominal_beda", "pesan": "Tagihan Rp690.123, uang masuk Rp690.000. ...", "detail": null}}
```

## 7. Akun Demo (Demo Credentials)

Isi ini di `.env` **sebelum** menjalankan `app.db.seed`:

```
ADMIN_PASSWORD=admin-demo
SUPIR_PASSWORD=supir-demo
```

| Username | Password | Peran |
|---|---|---|
| `admin` | `admin-demo` | Menyetujui order, menandai lunas, mengatur stok, melihat rencana AI |
| `supir1`, `supir2` | `supir-demo` | Melihat tugas kirim dan mengunggah foto bukti |

Customer tidak butuh akun; dikenali dari nomor WhatsApp. Di mode simulasi, pakai nomor contoh `6281234567890`.

Password ini hanya untuk demo di komputer sendiri. Untuk server yang bisa diakses orang lain, pakai password lain yang kuat.

## 8. Lisensi dan Ucapan Terima Kasih (License & Acknowledgments)

Kode di repo ini memakai [lisensi MIT](LICENSE). Hak cipta © 2026 Muhammad Ichsan Junaedi.

- [PostgreSQL](https://www.postgresql.org) dan [pgvector](https://github.com/pgvector/pgvector) untuk database dan pencarian vektor
- [FastAPI](https://fastapi.tiangolo.com), [Pydantic](https://docs.pydantic.dev), [psycopg](https://www.psycopg.org), dan library lain di bagian 2.
  Masing-masing tetap memakai lisensinya sendiri.
- [multilingual-e5-small](https://huggingface.co/intfloat/multilingual-e5-small) untuk embedding, dijalankan dengan [FastEmbed](https://github.com/qdrant/fastembed)
- DeepSeek lewat [SumoPod](https://sumopod.com) untuk model chat, dan [Fonnte](https://fonnte.com) untuk WhatsApp
- Titik kecamatan dan desa di `app/delivery/wilayah.json` © kontributor [OpenStreetMap](https://www.openstreetmap.org/copyright),
  lisensi ODbL; waktu tempuh dari server demo [OSRM](https://project-osrm.org)
- Penulis artikel dan dokumen yang menjadi rujukan pengetahuan; tautannya ada di kolom `sumber` di `knowledge/knowledge.json`
- Dikembangkan dengan bantuan Claude Code

## Detail teknis

### Tes

```bash
scripts/tes.sh        # semua tes, 4 file sekaligus, masing-masing dengan database sendiri
.venv/bin/pytest      # berurutan
```

Tes memakai PostgreSQL asli. LLM, embedding, dan Fonnte diganti tiruan, jadi tes **tidak** menilai mutu jawaban AI.

### RAG

- `knowledge/*.json`: daftar objek `id, kategori, judul, teks, sumber, status`. Satu objek = satu potongan.
- `knowledge/*.md`: satu potongan per judul `## `.
- Isi yang sama di dua file disimpan sekali. `id` dobel menghentikan ingest. Isi yang mirip hanya dilaporkan.
- Pencarian menggabungkan kemiripan makna (vektor) dan kecocokan kata (BM25).

Setelah mengubah `knowledge/`, jalankan ingest lagi, lalu hitung ulang batasnya dan salin hasilnya ke `.env`:

```bash
.venv/bin/python -m app.rag.ingest
.venv/bin/python -m scripts.nilai_rag --rinci
```

Pertanyaan berlabelnya ada di `evaluasi/pertanyaan_rag.json`. Tambahkan pertanyaan customer asli supaya angkanya makin
bisa dipercaya.

Ketahanan terhadap typo diukur terpisah. Ini memanggil LLM asli, sekitar 200 ribu token sekali jalan:

```bash
.venv/bin/python -m scripts.nilai_typo --maks-token 250000
```

Alur pesanan dari chat sampai selesai, termasuk stok kurang, batal, dan customer yang menyuruh AI melewati admin, juga
diuji dengan LLM asli di database sementara (sekitar 250 ribu token). Status, stok, dan pesan otomatis diperiksa skrip;
ucapan bot tetap perlu dibaca:

```bash
.venv/bin/python -m scripts.nilai_pesanan --maks-token 300000
```

### Hemat token

- Aturan sistem dan daftar tool selalu sama di awal prompt; keadaan customer ditaruh di belakang. Dengan begitu cache
  penyedia LLM (kalau didukung) bisa dipakai ulang. Jangan menaruh isi yang berubah-ubah di `prompt.sistem()`.
- Tool rencana hanya dikirim kalau percakapannya soal tembok.
- Dokumen RAG yang jauh di bawah hasil terbaik tidak dikirim. Batasnya di `app/rag/cari.py`; periksa dengan `nilai_rag`.
- Tiap panggilan LLM mencatat `pandai.token: masuk=... cache=... keluar=...` di log, tanpa isi chat.

### Chat owner

Dari nomor `ADMIN_WA`, owner bisa chat ke nomor toko. Pesannya dijawab `app/agent/owner.py`, terpisah dari chat pelanggan.

```
Owner : semen garudaku 50 kg masuk 100
PANDAI: Barang masuk:
        - Semen Portland 50 kg (Garudaku): tambah 100 sak, dari 200 jadi 300
        Kalau betul, balas YA.
Owner : ya
PANDAI: Sudah dicatat.
```

Stok baru berubah setelah YA, dan hanya kalau rincian itu pesan terakhir yang diterima owner. Owner juga bisa bertanya penjualan, bon,
stok, dan tugas yang menunggu. Harga, pelunasan, pengembalian uang, dan persetujuan pesanan tidak bisa lewat chat.

### Status order

```
draf -> menunggu_admin -> menunggu_bayar -> cek_bayar -> disiapkan -> dikirim -> cek_bukti -> selesai
             |                                              ^
             +---- bon / bayar di toko ---------------------+        ambil sendiri: disiapkan -> selesai
```

| Transisi lain | Kapan |
|---|---|
| menunggu_admin -> draf | Admin mengubah order; customer harus konfirmasi ulang |
| cek_bayar -> menunggu_bayar | Bukti bayar ditolak |
| cek_bukti -> disiapkan atau batal | Gagal kirim |
| batal -> disiapkan | Uang masuk setelah batal dan stoknya masih ada |

#### Link upload bukti bayar

Paket Fonnte tanpa lampiran tidak meneruskan foto. Kalau `PUBLIC_BASE_URL` diisi, tagihan memuat link `/bayar/<token>`:
halaman HTML sederhana tanpa login yang hanya menampilkan nomor order dan nominal.

- Upload hanya memindahkan order ke `cek_bayar` dan mengabari admin. Yang menentukan lunas tetap admin.
- Selama buktinya dicek, foto lain dari chat hanya diteruskan ke admin dan tidak menimpa bukti itu.
- Link berlaku `batas_jam`, untuk satu order, maksimal 10 percobaan, dan hanya selama order `menunggu_bayar`.
- JPG atau PNG, maksimal 15 MB. Gambarnya dibuka lalu disimpan ulang sebagai JPEG, jadi lokasi dan data EXIF hilang.
  HEIC (iPhone) ditolak dengan petunjuk mengirim screenshot; Safari biasanya sudah mengubahnya ke JPEG sendiri.
- Ditolak admin: customer mendapat link baru dan link lama mati.

| Untuk dashboard admin | Kegunaan |
|---|---|
| `GET /orders?status=cek_bayar` | Daftar yang perlu diperiksa |
| `GET /orders/{id}` | `pembayaran.bukti_path`, `nominal`, `link_kedaluwarsa`, `link_percobaan` |
| `GET /files/{bukti_path}` | Fotonya, wajib token admin |
| `POST /orders/{id}/pembayaran/lunas` atau `tolak` | Keputusan setelah mencocokkan foto dan mutasi |
| `POST /orders/{id}/pembayaran/link` | Kirim link baru kalau yang lama hilang atau kedaluwarsa |

#### Pembatalan oleh customer

Lewat chat, customer hanya bisa membatalkan order miliknya yang berstatus `draf`, `menunggu_admin`, atau `menunggu_bayar`,
belum pernah ada bukti bayar, dan belum lewat batas bayar. Sistem bertanya dulu, lalu customer membalas `BATAL #nomor`.
Permintaan batal lainnya diteruskan ke admin.

#### Penggantian barang (kesalahan toko)

Hanya admin, untuk order `selesai`. Order asal tidak berubah, jadi penjualan dan bon tidak terhitung dua kali.

| Endpoint | Efek |
|---|---|
| `POST /orders/{id}/penggantian` | Catat barang yang diganti, stok pengganti ditahan |
| `POST /penggantian/{id}/jadwalkan` | Hitung fisik, supir, dan jadwal kirim ulang; boleh diulang kalau gagal kirim |
| `POST /penggantian/{id}/bukti/terima` atau `gagal` | Diterima: selesai dan stok dipotong. Gagal: jadwalkan lagi atau batalkan |
| `POST /penggantian/{id}/barang-kembali` | Barang lama yang sampai di toko: `layak` masuk stok, `rusak` hanya dicatat |
| `POST /penggantian/{id}/batal` | Stok pengganti dilepas |
| `GET /penggantian` | Daftar, bisa disaring dengan `status` dan `order_id` |

Barang pengganti selalu produk yang sama dengan di order. Supir memakai endpoint tugas yang biasa.

Semua perubahan status order lewat satu fungsi, `pindah()` di `app/orders/status.py`. Efek stok dan bon menempel di sana dan
berjalan dalam transaksi yang sama, jadi status dan stok tidak mungkin berbeda cerita.

### Rencana kerja tembok bata

Untuk permintaan seperti "siapkan bahan tembok bata 20 m2, budget 2 juta", AI menyusun rencana bertahap:
`lengkapi_data -> hitung_bahan -> cek_stok -> (cari_pengganti) -> (sesuaikan_budget) -> buat_draf`.

- AI memilih langkah, alasannya, dan cara menyusun ulang. Kode memeriksa urutan, menjalankan, dan menulis statusnya:
  `menunggu`, `selesai`, `gagal`, atau `diubah`. Tiap langkah yang dijalankan tertaut ke `agent_logs`.
- Selama hasilnya `selesai`, kode langsung meneruskan ke langkah berikutnya tanpa memanggil AI lagi. Kode berhenti begitu ada
  yang `gagal` atau butuh jawaban customer, lalu AI yang memutuskan kelanjutannya.
- Luas dan budget harus tertulis di chat customer. Angka karangan AI ditolak.
- Stok kurang atau lewat budget: langkahnya `gagal`, lalu rencana disusun ulang sebagai versi baru. Versi lama tetap ada.
- Ganti merek dengan ukuran sama boleh otomatis dan diberitahukan. Ganti jenis bata atau melewati budget harus dipilih
  customer lewat pesan berikutnya. Jumlah bahan tidak pernah dikurangi untuk mengejar budget.
- Hasil akhirnya draf order biasa: customer tetap harus SETUJU dan admin tetap yang menyetujui.
- Rumus di `config_toko.toml` hanya perkiraan. Kode selalu menempelkan catatan "baru ESTIMASI (perkiraan), bukan angka
  pasti" di balasan WhatsApp setiap ada hitungan bahan. Pemilik toko bisa menyesuaikan angkanya, misalnya kalau ukuran
  batanya bukan 5x11x22 cm.

| Untuk dashboard admin | Isi |
|---|---|
| `GET /rencana?status=aktif` | Daftar rencana, bisa disaring dengan `status` dan `customer_id` |
| `GET /rencana/{id}` | Semua langkah dari semua versi, dengan hasil dan alasan perubahannya |

### Tarif ongkir

| Untuk dashboard admin | Isi |
|---|---|
| `GET /ongkir` | Tarif yang berlaku: `dasar`, `per_kg`, dan `diubah_pada` (`null` = masih tarif bawaan) |
| `PUT /ongkir` | Ganti tarif: `{"dasar": 20000, "per_kg": 0}`. Keduanya wajib diisi; `per_kg` 0 berarti tarif rata |

Tarif ini hanya **angka awal**. Ongkir sebenarnya diisi admin saat menyetujui pesanan antar:
`POST /orders/{id}/setujui` dengan `{"ongkir": 10000}` (0 = gratis). Tanpa itu jawabannya 422 `ongkir_belum_diisi`.

- `saran_ongkir` di `GET /orders/{id}` berisi isian awalnya: ongkir terakhir pelanggan itu ke desa yang sama, lalu yang paling
  sering dipakai ke desa itu, lalu tarif di atas. Yang ditagih selalu angka dari admin.
- Selama `ongkir_diisi` masih `false`, `total` baru berisi harga barang.
- Transfer: tagihannya sudah termasuk ongkir. Bon: pesanan kembali ke draf dan customer membalas SETUJU sekali lagi, karena
  totalnya menjadi utang.

### Info toko

| Untuk dashboard admin | Isi |
|---|---|
| `GET /info-toko` | Sepuluh isian: alamat, jam buka, jadwal dan wilayah antar, beli eceran, retur, uang muka, harga grosir, pesan barang, dan isi angkutan. `null` = belum diisi |
| `PUT /info-toko` | Kirim formulir **lengkap**; isian yang tidak dikirim menjadi kosong. Tiap isian paling panjang 300 huruf |

Isinya langsung dipakai AI di balasan berikutnya. Untuk isian yang kosong, AI diminta bilang belum tahu dan menawarkan
bertanya ke admin.

### Beranda dan riwayat chat

| Untuk dashboard admin | Isi |
|---|---|
| `GET /ringkasan` | Jumlah semua yang menunggu admin: order baru, bukti bayar, bukti kirim, pertanyaan customer, stok menipis, dan lainnya |
| `GET /pelanggan/{id}/chat` | Percakapan customer dengan bot, termasuk pesan otomatis dan jawaban admin, terbaru dulu |
| `GET /notifikasi?belum_dibalas=true` | Foto dan pertanyaan customer yang belum dijawab admin |

`pengirim` di riwayat chat berisi `customer`, `ai`, `admin`, atau `sistem`. Balasan yang diketik langsung di aplikasi
WhatsApp toko tidak ikut, karena tidak lewat sistem ini.

### Perkiraan jam tiba

Saat supir menekan berangkat, customer mendapat pesan seperti ini, sekali saja:

> Pesanan #12 sedang di jalan. Kira-kira sampai pukul 10.30-11.00 WIB, tergantung lalu lintas.

- Dihitung dari titik toko ke desa atau kecamatan di alamat customer. Ini bukan pelacakan posisi supir.
- Mencakup 183 kecamatan di Jabodetabek, tanpa Kepulauan Seribu, beserta hampir semua desanya. Desa yang titiknya
  tidak ditemukan dihitung dari kecamatannya.
- **Tanpa jam** kalau tempatnya tidak dikenal, di luar Jabodetabek, atau namanya ada di beberapa tempat, misalnya hanya
  "Cipayung" (ada di Depok dan Jakarta Timur). Juga kalau supir masih membawa kiriman lain.
- Kalau customer bertanya "sampai mana", AI menyebut perkiraan yang sama. Dashboard bisa membacanya di `tiba_dari` dan
  `tiba_sampai` pada data pengiriman.
- Alamat customer tidak pernah dikirim ke luar. Layanan rute hanya menerima titik toko dan titik desa atau kecamatannya.
- Titik toko dibaca dari alamat toko yang diisi admin di Pengaturan toko; tulis desa dan kecamatannya. Selama kosong, dipakai
  pusat Kecamatan Leuwisadeng dari `[estimasi_tiba]` di `config_toko.toml`, tempat pengalinya juga berada.
  Cocokkan pengalinya dengan beberapa kiriman sungguhan, karena waktu dari layanan rute adalah mobil tanpa macet.
- Jarak dan lama jalannya juga terlihat admin sebelum menyetujui order antar (`perjalanan` di `GET /orders/{id}`).

### Log aktivitas admin

`GET /log-admin` berisi semua yang dilakukan admin, terbaru dulu, satu tindakan satu baris. Hanya admin yang bisa membukanya,
dan tidak ada endpoint untuk mengubah atau menghapusnya.

```json
{"id": 57, "created_at": "2026-01-31T09:12:44+07:00", "user_id": 1, "admin": "Admin Contoh",
 "aksi": "tolak_order", "keterangan": "Menolak order #12", "order_id": 12, "entitas": "orders", "entitas_id": 12,
 "sebelum": null, "sesudah": {"alasan": "di luar jangkauan"}}
```

| Untuk dashboard admin | Isi |
|---|---|
| `keterangan` | Kalimat siap tampil |
| `order_id` | Terisi kalau menyangkut order, untuk tautan ke detail order |
| `sebelum`, `sesudah` | Rincian perubahan, misalnya harga lama dan baru, alasan, atau nominal |
| `?dari=2026-01-01&sampai=2026-01-31` | Saring tanggal (WIB), keduanya ikut dihitung |
| `?user_id=1`, `?aksi=ubah_produk` | Saring menurut admin atau jenis tindakan |

Yang dicatat: login, logout, dan semua tindakan yang mengubah data. Membuka halaman dan login yang gagal tidak dicatat.
Satu akun yang dipakai bersama tampil dengan nama yang sama, jadi beri tiap admin akun sendiri.
Endpoint admin baru yang mengubah data wajib memanggil `catat()`; `tests/test_13_log_admin.py` gagal kalau terlewat.

### Kenapa AI-nya aman

Penjagaan ditulis di kode, bukan hanya di prompt:

- Agen punya 9 tool, ditambah 3 tool rencana kalau percakapannya soal tembok. Tidak ada tool untuk menyetujui, menandai lunas, mengubah harga atau stok, atau refund.
- `customer_id` diambil server dari nomor pengirim. LLM tidak bisa mengisinya.
- Harga, ongkir, total, dan ringkasan order ditulis kode dari database.
- `konfirmasi_order` hanya jalan kalau ringkasan sudah terkirim dan **seluruh** pesan customer berupa persetujuan.
  "ya tapi 5 sak aja" ditolak.
- `batalkan_order` hanya jalan kalau sistem sudah bertanya dan **seluruh** pesan customer berupa pembatalan. "ya" saja tidak cukup.
- Balasan yang memuat nominal di luar hasil tool ditahan, ditegur sekali, lalu diteruskan ke admin.
- Nomor panjang (rekening, HP) disamarkan sebelum masuk LLM.
- Semua pemanggilan tool tercatat di `agent_logs`; semua keputusan manusia di `audit_logs`.

### Struktur

| Folder | Isi |
|---|---|
| `app/orders` | Mesin status, alur order, kasir, nota |
| `app/payments`, `app/delivery`, `app/inventory`, `app/debts` | Pembayaran, pengiriman, stok, bon |
| `app/agent` | Loop tool calling, daftar tool, penjaga, rumus kebutuhan |
| `app/rag` | Ingest dan pencarian dokumen |
| `app/whatsapp` | Webhook, antrean masuk, notifikasi keluar, adapter penyedia |
| `app/jobs`, `app/reports` | Job terjadwal, rekap, ekspor |
| `app/api`, `app/auth` | REST API dan login |

Pesan keluar ditulis ke tabel `notifications` dalam transaksi yang sama dengan datanya, baru dikirim terpisah.
Kalau transaksi batal, pesannya ikut batal.

### Memakai Fonnte sungguhan

1. Isi `FONNTE_TOKEN`, `WEBHOOK_SECRET`, `ADMIN_WA`, lalu set `WA_MODE=fonnte`.
2. Server harus bisa diakses dari internet lewat HTTPS.
3. Di dashboard Fonnte, isi webhook: `https://DOMAIN/webhook/fonnte/WEBHOOK_SECRET`, dan **aktifkan inbox** di device.
   Tanpa inbox, `inboxid` tidak tersedia dan dedup memakai sidik isi pesan.
4. Set `LOG_PAYLOAD_WEBHOOK=true` sebentar, kirim teks, foto, dan voice note, lalu cocokkan nama field di log dengan
   `app/whatsapp/webhook.py`. Setelah itu kembalikan ke `false`.

Lampiran hanya tersedia untuk paket Fonnte tertentu. Format di luar daftar mereka tidak diteruskan ke webhook.

### Google Sheets (opsional)

Buat Apps Script di spreadsheet, deploy sebagai Web App (jalankan sebagai Anda, akses siapa saja), lalu isi
`SHEETS_WEBHOOK_URL` dan `SHEETS_WEBHOOK_SECRET`:

```js
function doPost(e) {
  const d = JSON.parse(e.postData.contents);
  if (d.secret !== 'SAMA_DENGAN_ENV') return ContentService.createTextOutput('ditolak');
  SpreadsheetApp.getActive().getSheetByName('Rekap').appendRow(d.baris);
  return ContentService.createTextOutput('ok');
}
```

Urutan kolom: tanggal, jumlah order, penjualan, transfer, toko, pelunasan bon, total uang masuk, kode unik, refund,
bon baru, sisa bon, jumlah stok menipis, jumlah kiriman tertunda.

### Job terjadwal (WIB)

| Waktu | Pekerjaan |
|---|---|
| Tiap 5 detik | Kirim antrean notifikasi, ulangi yang gagal (maksimal 5 percobaan) |
| Tiap 5 menit | Ingatkan admin kalau order belum diputuskan 30 menit (jam 07-17 saja) dan 4 jam sebelum batas, lalu batalkan yang lewat batas; tandai `perlu_cek_mutasi`; ingatkan barang yang belum diambil |
| 08.00 | Draf pengingat bon, saran restok (dari penjualan 30 hari, atau batas minimal kalau datanya belum cukup), kabar ke pelanggan yang menunggu barang |
| Senin 08.05 | Laporan mingguan: barang dicari tapi tidak ada, pesanan tidak jadi beserta alasannya, yang jadi dibeli setelah dikabari atau ditanya, dan barang sisa yang terjual |
| 21.00 | Rekap harian ke admin dan Google Sheets |
