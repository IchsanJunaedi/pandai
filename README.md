# PANDAI: Pengelola Agen Niaga Digital berbasis AI

Backend agen AI di WhatsApp untuk toko material. Customer bertanya, membandingkan merek, dan memesan lewat chat.
**AI menyiapkan, manusia memutuskan.**

## Cara jalan

Butuh Docker dan Python 3.11 atau lebih baru.

```bash
cp .env.example .env            # isi password, CHAT_API_KEY, dan WEBHOOK_SECRET
docker compose up -d --wait     # PostgreSQL + pgvector di port 5433
python3.11 -m venv .venv && .venv/bin/pip install -r requirements.txt

.venv/bin/python -m migrations.jalankan   # buat tabel
.venv/bin/python -m app.db.seed           # 1 admin, 2 supir, 25 produk contoh
.venv/bin/python -m app.rag.ingest        # masukkan knowledge/ ke pgvector (unduh model 0,5 GB sekali saja)
.venv/bin/uvicorn app.main:app --port 8000
```

- Dokumentasi API interaktif: http://localhost:8000/docs (skema: `/openapi.json`)
- Akun: `admin`, `supir1`, `supir2`. Passwordnya dari `ADMIN_PASSWORD` dan `SUPIR_PASSWORD` di `.env`.
- Jalankan **satu worker saja**. Antrean chat per nomor, pembatas login, dan job terjadwal hidup di dalam proses.

## Demo

```bash
.venv/bin/python -m scripts.demo                  # dengan LLM asli
.venv/bin/python -m scripts.demo --tanpa-openai   # balasan AI memakai naskah tiruan
.venv/bin/python -m app.simulasi                  # chat manual di terminal
```

Alurnya: tanya -> bandingkan merek -> pesan -> SETUJU -> admin setuju -> foto bukti -> lunas -> siapkan -> supir
berangkat -> foto barang -> admin periksa -> selesai -> nota -> rekap. Skrip demo memakai database `pandai_demo`
yang dibuat ulang setiap dijalankan.

## Tes

```bash
scripts/tes.sh        # semua file tes paralel, masing-masing dengan database sendiri
.venv/bin/pytest      # berurutan
```

Tes memakai PostgreSQL asli. LLM, embedding, dan Fonnte diganti tiruan, jadi tes **tidak** menilai mutu jawaban AI.

## RAG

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

## Hemat token

- Aturan sistem dan daftar tool selalu sama di awal prompt; keadaan customer ditaruh di belakang. Dengan begitu cache
  penyedia LLM (kalau didukung) bisa dipakai ulang. Jangan menaruh isi yang berubah-ubah di `prompt.sistem()`.
- Tool rencana hanya dikirim kalau percakapannya soal tembok.
- Dokumen RAG yang jauh di bawah hasil terbaik tidak dikirim. Batasnya di `app/rag/cari.py`; periksa dengan `nilai_rag`.
- Tiap panggilan LLM mencatat `pandai.token: masuk=... cache=... keluar=...` di log, tanpa isi chat.

## Isi .env

| Nama | Keterangan |
|---|---|
| `POSTGRES_PASSWORD`, `DATABASE_URL` | Password di keduanya harus sama |
| `TEST_DATABASE_URL` | Khusus tes, nama database wajib berakhiran `_test` karena isinya dihapus |
| `CHAT_API_KEY`, `CHAT_BASE_URL`, `CHAT_MODEL` | API yang kompatibel dengan OpenAI; modelnya harus mendukung tool calling |
| `EMBED_MODEL` | Model E5 lokal, tanpa API. Bawaan `intfloat/multilingual-e5-small` (384 dimensi, sama dengan kolom database) |
| `RAG_BATAS_KEMIRIPAN`, `RAG_BATAS_KATA` | Hasil hitungan `scripts/nilai_rag.py`, lihat bagian RAG |
| `WA_MODE` | `simulasi` (tidak mengirim apa pun) atau `fonnte` |
| `FONNTE_TOKEN`, `WEBHOOK_SECRET`, `ADMIN_WA` | Wajib kalau `WA_MODE=fonnte`. Nomor ditulis `62...` |
| `PUBLIC_BASE_URL` | Alamat publik server (https) untuk link upload bukti bayar. Kosong = tagihan tanpa link |
| `LOG_PAYLOAD_WEBHOOK` | `true` sementara saja, untuk melihat payload Fonnte asli di log |
| `INFO_REKENING`, `QRIS_URL` | Tampil di tagihan customer, tidak pernah dikirim ke LLM |
| `FRONTEND_ORIGIN` | Origin untuk CORS, pisahkan dengan koma |
| `ADMIN_PASSWORD`, `SUPIR_PASSWORD` | Password awal, dipakai seed |
| `SHEETS_WEBHOOK_URL`, `SHEETS_WEBHOOK_SECRET` | Opsional, lihat bagian Google Sheets |

Ongkir, batas waktu, jatuh tempo, dan rumus kebutuhan material ada di `config_toko.toml`. **Semua angkanya contoh.**

## Contoh request

```bash
API=http://localhost:8000/api
TOKEN=$(curl -s $API/auth/login -H 'Content-Type: application/json' \
  -d '{"username":"admin","password":"PASSWORD_ADMIN"}' | python3 -c 'import sys,json; print(json.load(sys.stdin)["token"])')
AUTH="Authorization: Bearer $TOKEN"; JSON='Content-Type: application/json'

# Berpura-pura jadi customer (hanya WA_MODE=simulasi)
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

## Status order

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

### Link upload bukti bayar

Paket Fonnte tanpa lampiran tidak meneruskan foto. Kalau `PUBLIC_BASE_URL` diisi, tagihan memuat link `/bayar/<token>`:
halaman HTML sederhana tanpa login yang hanya menampilkan nomor order dan nominal.

- Upload hanya memindahkan order ke `cek_bayar` dan mengabari admin. Yang menentukan lunas tetap admin.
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

### Pembatalan oleh customer

Lewat chat, customer hanya bisa membatalkan order miliknya yang berstatus `draf`, `menunggu_admin`, atau `menunggu_bayar`,
belum pernah ada bukti bayar, dan belum lewat batas bayar. Sistem bertanya dulu, lalu customer membalas `BATAL #nomor`.
Permintaan batal lainnya diteruskan ke admin.

### Penggantian barang (kesalahan toko)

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

## Rencana kerja tembok bata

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

## Kenapa AI-nya aman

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

## Struktur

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

## Memakai Fonnte sungguhan

1. Isi `FONNTE_TOKEN`, `WEBHOOK_SECRET`, `ADMIN_WA`, lalu set `WA_MODE=fonnte`.
2. Server harus bisa diakses dari internet lewat HTTPS.
3. Di dashboard Fonnte, isi webhook: `https://DOMAIN/webhook/fonnte/WEBHOOK_SECRET`, dan **aktifkan inbox** di device.
   Tanpa inbox, `inboxid` tidak tersedia dan dedup memakai sidik isi pesan.
4. Set `LOG_PAYLOAD_WEBHOOK=true` sebentar, kirim teks, foto, dan voice note, lalu cocokkan nama field di log dengan
   `app/whatsapp/webhook.py`. Setelah itu kembalikan ke `false`.

Lampiran hanya tersedia untuk paket Fonnte tertentu. Format di luar daftar mereka tidak diteruskan ke webhook.

## Google Sheets (opsional)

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

## Job terjadwal (WIB)

| Waktu | Pekerjaan |
|---|---|
| Tiap 5 detik | Kirim antrean notifikasi, ulangi yang gagal (maksimal 5 percobaan) |
| Tiap 5 menit | Ingatkan atau batalkan order yang tidak diputuskan admin; tandai `perlu_cek_mutasi`; ingatkan barang yang belum diambil |
| 08.00 | Draf pengingat bon, saran restok |
| 21.00 | Rekap harian ke admin dan Google Sheets |
