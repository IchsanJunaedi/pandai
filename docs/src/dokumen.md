# Pendahuluan

Dokumen ini menjelaskan PANDAI (Pengelola Agen Niaga Digital berbasis AI), yaitu agen AI di WhatsApp untuk toko material bangunan. Isinya diambil dari kode, pengaturan, dan hasil uji yang tersimpan di repositori per 26 Desember 2026.

Setiap fitur diberi salah satu status berikut.

| Status | Arti |
|---|---|
| {ada} | Kode dan tes otomatisnya ada, dan fiturnya pernah dijalankan di luar tes otomatis: lewat WhatsApp asli, model bahasa asli, atau server demo. |
| {uji} | Kode dan tes otomatisnya ada, tetapi belum pernah dijalankan di luar tes otomatis. |
| {belum} | Belum ada kodenya di repositori ini. |

Status {ada} **tidak berarti** sudah dipakai toko. Sampai dokumen ini ditulis, PANDAI masih purwarupa: produk, harga, stok, dan rekeningnya data contoh, dan belum ada pelanggan sungguhan yang memakainya.

# BRD: Kebutuhan Bisnis

## Latar belakang

PANDAI ditujukan untuk toko material skala kecamatan sampai kabupaten. Pelanggan toko seperti ini, termasuk tukang, terbiasa bertanya dan memesan lewat WhatsApp. Pencatatan di toko masih manual. Akibatnya, jawaban untuk pelanggan bergantung pada ingatan dan buku catatan.

PANDAI dibuat untuk lomba bertema *Agentic Era: Human-AI Collaboration in the Digital Economy*. Prinsipnya: AI menyiapkan, manusia memutuskan.

## Masalah

Masalah berikut berasal dari wawancara dengan pemilik toko.

| No. | Masalah menurut pemilik toko | Jawaban PANDAI | Status |
|---|---|---|---|
| 1 | Stok dicatat manual. | Stok tersimpan di database dan setiap perubahannya tercatat (FR-23). | {uji} |
| 2 | Info ketersediaan barang sering tidak akurat. | Agen membaca stok saat itu juga. Stok ditahan begitu pelanggan setuju (FR-01, FR-06). | {ada} |
| 3 | Miskomunikasi lewat WhatsApp dengan pelanggan dan tukang. | Ringkasan resmi wajib disetujui sebelum pesanan diteruskan (FR-06). | {ada} |
| 4 | Catatan transaksi manual. | Pesanan, pembayaran, dan rekap tersimpan otomatis (FR-17, FR-27). Bon dan kasir juga tersedia (FR-24, FR-25). | {ada}; bon dan kasir {uji} |
| 5 | Pelanggan punya preferensi merek dan harga. | Perbandingan merek dan harga (FR-02). Merek semen pilihan pelanggan dipakai di rencana tembok (FR-05). | {uji} untuk FR-02; {ada} untuk FR-05 |

Dua hal perlu dicatat. Ketepatan info stok tetap bergantung pada toko yang mengisi data dengan benar. Selain itu, preferensi pelanggan belum diingat antarpercakapan (FR-39, {belum}).

## Tujuan

1. Pelanggan mendapat jawaban stok dan harga dari data toko, bukan dari ingatan.
2. Pesanan lewat chat tercatat lengkap dan disetujui pelanggan sebelum diproses.
3. Admin tetap memegang keputusan soal pesanan, uang, dan barang keluar.
4. Setiap transaksi dan keputusan bisa ditelusuri.

Target berupa angka, misalnya penurunan salah kirim atau kenaikan penjualan, **belum ditetapkan** karena belum ada data awal dari toko.

## Pengguna dan peran

| Peran | Cara memakai | Wewenang |
|---|---|---|
| Pelanggan, termasuk tukang | Chat WhatsApp, tanpa akun | Bertanya, memesan, menyetujui ringkasan, mengunggah bukti, membatalkan pesanannya sendiri |
| Admin toko | REST API dengan login; dashboard {belum} | Semua keputusan pesanan, pembayaran, stok, dan pengiriman |
| Supir | REST API dengan login; dashboard {belum} | Hanya tugas kirim miliknya |
| Agen AI | Berjalan di server | Menjawab dan menyiapkan draf; tidak bisa menyetujui, menandai lunas, atau mengubah harga dan stok |

Tukang tidak punya peran khusus di sistem. Tukang dilayani sama seperti pelanggan lain.

## Ruang lingkup

**Dikerjakan:** agen AI di WhatsApp, pencarian pengetahuan, pesanan, stok, pembayaran transfer, bon, bayar di toko, pengiriman, penggantian barang, rekap, dan REST API.

**Tidak dikerjakan:**

- Bayar di tempat saat barang diantar (*COD*).
- Membaca atau menilai isi foto dan pesan suara dengan AI.
- Pengecekan mutasi rekening otomatis. Admin mencocokkannya sendiri.
- Pengembalian uang otomatis. Sistem hanya mencatat keputusannya.
- Pemesanan otomatis ke pemasok.
- Diskon atau tawar-menawar oleh AI.
- Dashboard web. Bagian ini dikerjakan terpisah.

## Proses bisnis

Dua gambar berikut menunjukkan jalannya satu pesanan dari pertanyaan sampai selesai. Di semua diagram alur, kotak berbingkai tebal menandai titik keputusan.

[[proses-pesan|Proses bisnis: dari pertanyaan sampai pesanan disetujui]]

[[proses-kirim|Proses bisnis: dari pembayaran sampai barang diterima]]

## Aturan bisnis

Angka waktu dan ongkir di bawah berasal dari `config_toko.toml`. Semuanya masih **angka contoh** yang bisa diubah pemilik toko tanpa menyentuh kode.

| No. | Aturan |
|---|---|
| AB‑01 | Stok baru ditahan setelah pelanggan menyetujui ringkasan. Bertanya dan membuat draf tidak menahan stok. |
| AB‑02 | Stok tersedia adalah stok fisik dikurangi stok yang ditahan. Kasir pun hanya bisa menjual stok tersedia. |
| AB‑03 | Harga terkunci saat admin menyetujui. Kalau harga berubah sebelum itu, pelanggan harus menyetujui angka baru. |
| AB‑04 | Cara bayar: transfer, bon, atau bayar di toko. Bayar di toko hanya untuk ambil sendiri. |
| AB‑05 | Bon diputuskan admin. Sistem menampilkan limit dan tunggakan, tetapi tidak menolak otomatis. |
| AB‑06 | Tagihan transfer ditambah kode unik 1 sampai 99 (lebih besar hanya kalau yang kecil habis), supaya nominalnya berbeda dari pesanan lain. |
| AB‑07 | Foto bukti tidak pernah membuat pesanan lunas. Hanya admin yang menandai lunas setelah mencocokkan mutasi. |
| AB‑08 | Admin punya 24 jam untuk memutuskan dan diingatkan setelah 30 menit (pukul 07.00–17.00) dan 4 jam sebelum batas. Lewat dari itu, pesanan batal otomatis. |
| AB‑09 | Batas bayar 24 jam. Pesanan yang lewat batas tidak dibatalkan otomatis; admin diminta memeriksa mutasi dulu. |
| AB‑10 | Barang tidak boleh keluar sebelum hitungan fisiknya dinyatakan sesuai. |
| AB‑11 | Pelanggan hanya bisa membatalkan sendiri sebelum ada bukti bayar dan sebelum lewat batas bayar. Selain itu keputusan admin. |
| AB‑12 | Pesanan lunas tidak bisa dibatalkan begitu saja. Jalannya lewat refund, dan hanya untuk kesalahan toko. |
| AB‑13 | Penggantian barang hanya untuk pesanan selesai dan karena kesalahan toko, dengan produk yang sama. |
| AB‑14 | Utang bon tercatat saat pesanan selesai, dengan jatuh tempo 30 hari. Draf pengingat dibuat 3 hari sebelumnya, berjarak minimal 7 hari. |
| AB‑15 | Ongkir diisi admin per pesanan saat menyetujui. Sistem hanya mengisi angka awal dari kiriman sebelumnya ke desa yang sama, atau dari tarif di Pengaturan (bawaan Rp20.000). Untuk bon, pelanggan menyetujui lagi total yang sudah termasuk ongkir. |
| AB‑16 | Hitungan bahan selalu disebut perkiraan. Jumlahnya tidak dikurangi demi mengejar anggaran. |

# SRS: Kebutuhan Perangkat Lunak

## Gambaran sistem

PANDAI adalah satu aplikasi server. Pesan pelanggan masuk dari WhatsApp melalui Fonnte. Agen AI membaca pesan, lalu meminta kode menjalankan alat (*tool*) yang tersedia. Kode memeriksa aturan bisnis, mengubah database, dan menulis angka di ringkasan serta tagihan. Admin dan supir bekerja lewat REST API.

## Kebutuhan fungsional

Dokumen ini memuat [[jumlah-fr]] kebutuhan fungsional. Rinciannya: [[jumlah-status]].

[[tabel-fr]]

## Kebutuhan non-fungsional

Tabel ini memuat sifat yang sudah diterapkan di kode. Target kinerja, seperti waktu balas atau jumlah pelanggan serentak, **belum ditetapkan dan belum diukur**.

| No. | Aspek | Penerapan | Status |
|---|---|---|---|
| NF‑01 | Keamanan akun | Password disimpan sebagai hash Argon2. Sesi berlaku 12 jam. Lima kali gagal login dari alamat yang sama mengunci username itu di alamat tersebut selama 15 menit. | {ada} |
| NF‑02 | Keamanan tautan | Token tautan unggah acak, hanya hash-nya yang disimpan, berlaku 24 jam, dan maksimal 10 percobaan. | {ada} |
| NF‑03 | Keamanan berkas | Foto bukti bayar diperiksa isinya lalu disimpan ulang, sehingga data lokasi hilang. Foto hanya bisa dibuka setelah login. | {ada} |
| NF‑04 | Privasi | Deretan 9 angka atau lebih, misalnya nomor rekening dan HP, disamarkan sebelum riwayat chat dikirim ke model bahasa. | {ada} |
| NF‑05 | Konsistensi | Status, stok, dan pesan otomatis berubah dalam satu transaksi. Baris pesanan dan stok dikunci selama diubah. | {ada} |
| NF‑06 | Keandalan kirim | Pesan yang gagal terkirim diulang, maksimal 5 percobaan. | {uji} |
| NF‑07 | Pemulihan | Pesan masuk disimpan dulu, lalu dilanjutkan setelah server hidup lagi. | {uji} |
| NF‑08 | Pembatasan | Maksimal 10 pesan per menit per nomor dan 2.000 karakter per pesan. | {uji} |
| NF‑09 | Ketertelusuran | Keputusan manusia tercatat di `audit_logs`, tindakan AI di `agent_logs`. | {ada} |
| NF‑10 | Kemudahan ubah | Aturan toko, rumus bahan, dan batas waktu berada di satu berkas pengaturan. | {ada} |

## Antarmuka eksternal

| Antarmuka | Kegunaan | Keterangan | Status |
|---|---|---|---|
| WhatsApp lewat Fonnte | Menerima dan mengirim pesan | Paket yang dipakai saat uji tidak meneruskan lampiran. | {ada} |
| Model bahasa lewat SumoPod | Memahami chat dan memilih alat | API yang kompatibel dengan OpenAI. | {ada} |
| Halaman unggah bukti | Menerima foto bukti bayar | Halaman HTML tanpa login, hanya menampilkan nomor pesanan dan nominal. | {ada} |
| REST API | Dipakai dashboard | Lihat Bab 6. | {ada} |
| Google Sheets | Menyimpan rekap harian | Opsional, lewat Apps Script. | {uji} |

## Batasan dan asumsi

**Batasan**

- Aplikasi harus berjalan dengan satu *worker*, karena antrean chat, pembatas login, dan jadwal berada di dalam proses.
- Server harus bisa diakses lewat HTTPS supaya pesan WhatsApp dan tautan unggah berfungsi.
- Unggahan bukti bayar menerima JPG dan PNG, maksimal 15 MB. Format HEIC ditolak dengan petunjuk.
- QRIS toko belum tersedia, jadi tagihan baru memuat rekening contoh.

**Asumsi**

- Toko mengisi stok, harga, dan produk dengan benar serta rutin melakukan stok opname.
- Ada admin yang memeriksa pesanan dan mutasi rekening setiap hari.
- Pelanggan menulis dalam bahasa Indonesia, termasuk singkatan dan salah ketik.

# Use Case dan Alur

## Use case pelanggan

[[uc-pelanggan|Use case pelanggan]]

## Use case admin

[[uc-admin|Use case admin]]

## Use case supir

[[uc-supir|Use case supir]]

## Alur pelanggan

Gambar berikut memakai contoh pesanan dengan pembayaran transfer.

[[alur-pelanggan|Alur pelanggan dari bertanya sampai lunas]]

## Alur admin

[[alur-admin-putus|Alur kerja admin: keputusan pesanan dan pembayaran]]

[[alur-admin-barang|Alur kerja admin: penyiapan sampai penyerahan barang]]

## Alur supir

[[alur-supir|Alur kerja supir]]

## Siklus agen AI

Agen bekerja berulang: model memilih alat, kode menjalankannya, lalu hasilnya dikembalikan ke model. Satu pesan dibatasi 6 putaran, atau 12 putaran saat mengerjakan rencana, dan paling lama 90 detik.

[[siklus-agen|Siklus agen AI untuk satu pesan]]

## Rencana kerja tembok bata

AI menyusun langkah dan alasannya. Kode memeriksa urutannya, menjalankannya, dan menulis statusnya. Versi lama tetap tersimpan. Satu rencana dibatasi 6 versi.

[[rencana-tembok|Rencana kerja tembok bata]]

## Status order

Semua perubahan status melewati satu fungsi, `pindah()` di `app/orders/status.py`. Perpindahan di luar dua gambar berikut ditolak.

[[status-batal|Status order yang bisa menuju batal]]

Pesanan yang sudah batal hanya bisa hidup lagi kalau cara bayarnya transfer, uangnya ternyata masuk, dan stoknya masih ada.

[[status-order|Status order pada jalur normal]]

# Arsitektur Sistem

Semua komponen aplikasi berjalan dalam satu proses. PostgreSQL menyimpan data transaksi sekaligus vektor pengetahuan, jadi tidak ada database vektor terpisah. Pengirim pesan juga bagian dari proses yang sama; di gambar diletakkan di bawah supaya arah datanya terlihat.

[[arsitektur|Arsitektur sistem]]

| Komponen | Tugas | Lokasi kode |
|---|---|---|
| Penerima pesan | Memeriksa rahasia, mencegah pesan dobel, dan mengantrekan per nomor | `app/whatsapp` |
| Agen AI | Memanggil model, menjalankan alat, dan memeriksa balasan | `app/agent` |
| Pencarian pengetahuan | Mencari dokumen berdasarkan makna dan kata | `app/rag` |
| Aturan bisnis | Pesanan, pembayaran, stok, pengiriman, dan bon | `app/orders`, `app/payments`, `app/inventory`, `app/delivery`, `app/debts` |
| REST API | Pintu masuk admin dan supir | `app/api`, `app/auth` |
| Pekerjaan terjadwal | Pengingat, batas waktu, dan rekap | `app/jobs`, `app/reports` |

Tiga keputusan rancangan yang penting:

1. **Pesan keluar ditulis ke database lebih dulu.** Pesan disimpan dalam transaksi yang sama dengan datanya, baru dikirim terpisah. Kalau transaksinya batal, pesannya ikut batal.
2. **Status dan stok berubah bersama.** Efek stok dan bon menempel pada perpindahan status, sehingga keduanya tidak bisa berbeda.
3. **AI tidak menyentuh database secara langsung.** AI hanya bisa meminta alat yang tersedia, dan kode memeriksa setiap permintaannya.

Pekerjaan terjadwal berjalan menurut WIB:

| Waktu | Pekerjaan |
|---|---|
| Tiap 5 detik | Mengirim antrean notifikasi |
| Tiap 5 menit | Memeriksa batas persetujuan, pembayaran, dan pengambilan |
| 08.00 | Membuat draf pengingat bon dan saran restok, mengabari pelanggan yang menunggu barang |
| Senin 08.05 | Mengirim laporan mingguan penjualan yang hampir hilang |
| 21.00 | Mengirim rekap harian |

Pemasangan di server publik (VPS dan domain) {belum}. Selama ini aplikasi dijalankan di komputer pengembang.

# ERD dan Kamus Data

## ERD

Diagram dibagi enam supaya terbaca. Hanya kolom utama yang ditampilkan; kolom lengkapnya ada di kamus data.

[[erd-pesanan|ERD pesanan, pembayaran, dan pengiriman]]

[[erd-stok|ERD stok]]

[[erd-bon|ERD bon]]

[[erd-penggantian|ERD penggantian barang dan sesi login]]

[[erd-chat|ERD percakapan dan notifikasi]]

[[erd-rencana|ERD rencana kerja dan catatan agen AI]]

Tabel `documents`, `audit_logs`, dan `schema_migrations` berdiri sendiri. Tabel `tarif_ongkir` dan `info_toko` hanya merujuk ke `users`, jadi tidak digambar. Kolom rujukan di `audit_logs` tidak memakai kunci tamu karena bisa menunjuk ke tabel mana pun.

## Kamus data

Database memiliki [[jumlah-tabel]] tabel. Uang disimpan sebagai bilangan bulat rupiah dan waktu sebagai `timestamptz`. Dua kolom berikut ada di semua tabel kecuali `schema_migrations`, jadi tidak diulang: `id` (`bigint`, kunci utama) dan `created_at` (`timestamptz`, waktu baris dibuat).

[[kamus]]

# Daftar API

API memiliki [[jumlah-api]] alamat, ditambah 3 alamat untuk layanan luar. Selain yang bertanda "Tanpa login", setiap permintaan wajib membawa token dari `/api/auth/login`.

- Daftar berbentuk `{data, halaman, per_halaman, total}`, maksimal 100 baris per halaman.
- Kesalahan berbentuk `{error: {kode, pesan, detail}}`.
- Tanda * berarti wajib diisi.

[[api]]

# Spesifikasi AI

## Model

| Bagian | Model | Keterangan |
|---|---|---|
| Percakapan | `deepseek-v4.1-flash-1017` lewat SumoPod | Memahami pesan, memilih alat, dan menulis balasan |
| Pencarian makna | `intfloat/multilingual-e5-small` | 384 dimensi, berjalan di server sendiri tanpa API |

Model percakapan bisa diganti lewat pengaturan, asalkan API-nya kompatibel dengan OpenAI dan mendukung pemanggilan alat. PANDAI tidak melatih model sendiri. Pengetahuan toko diberikan lewat pencarian dokumen dan alat.

Model menerima aturan tetap, paling banyak 12 pesan teks dari 24 jam terakhir, dan keadaan pelanggan saat itu. Contohnya draf yang menunggu persetujuan.

## Alat yang boleh dipakai AI

| Alat | Kegunaan |
|---|---|
| `cari_produk` | Mencari produk dan dokumen pengetahuan |
| `cek_stok_harga` | Membaca stok, harga, subtotal, dan produk pengganti |
| `bandingkan_produk` | Membandingkan 2 sampai 4 produk |
| `hitung_kebutuhan` | Menghitung perkiraan bahan dari rumus toko |
| `buat_draf_order` | Membuat draf; harga dihitung kode, ongkir diisi admin |
| `konfirmasi_order` | Meneruskan ke admin setelah pelanggan setuju |
| `batalkan_order` | Membatalkan setelah pelanggan ditanya dan memastikan, dan mencatat alasannya kalau disebut |
| `cek_status_order` | Melihat status pesanan milik pelanggan itu |
| `teruskan_ke_admin` | Meminta bantuan admin |
| `catat_permintaan` | Mencatat barang yang tidak ada, setelah pelanggan menyebut jumlah dan mau dikabari |
| `buat_rencana` | Menyusun rencana tembok bata |
| `jalankan_langkah` | Menjalankan langkah rencana |
| `ubah_rencana` | Menyusun ulang rencana sebagai versi baru |

Tiga alat terakhir hanya diberikan kalau percakapannya menyangkut tembok. Tidak ada alat untuk menyetujui pesanan, menandai lunas, mengubah harga atau stok, memberi diskon, atau refund.

## RAG

Pencarian pengetahuan (*Retrieval-Augmented Generation*) menggabungkan kemiripan makna dan kecocokan kata (BM25).

[[rag|Pencarian pengetahuan]]

| Hal | Nilai |
|---|---|
| Isi pengetahuan | 102 potongan: 64 entri JSON dan 38 bagian Markdown |
| Jumlah hasil | Paling banyak 6 potongan, ditambah 3 daftar barang bangunan |
| Batas kemiripan makna | 0,8319 |
| Batas kecocokan kata | 2,05 |

Ke-64 entri JSON berstatus `belum_diverifikasi`. Status itu ikut dikirim ke model, dan model diminta menyampaikannya sebagai info umum serta menyarankan bertanya ke tukang atau admin.

## Batas kendali manusia

| Keputusan | Siapa yang memutuskan | Penjaga di kode |
|---|---|---|
| Isi pesanan | Pelanggan | Seluruh isi pesan harus berupa persetujuan. "Ya tapi 5 sak saja" ditolak. |
| Menerima pesanan | Admin | AI tidak punya alatnya. |
| Lunas atau belum | Admin | Foto hanya memindahkan pesanan ke pemeriksaan. |
| Membatalkan | Pelanggan atau admin | Sistem bertanya dulu, dan kata batal harus ditulis. |
| Melewati anggaran atau ganti jenis bata | Pelanggan | Pilihannya harus datang di pesan berikutnya, bukan ditebak AI. |
| Barang keluar | Admin | Hitungan fisik harus dinyatakan sesuai. |
| Kirim pengingat bon dan restok | Admin | Sistem hanya membuat draf dan saran. |

Penjaga lain terhadap kesalahan AI:

- Balasan yang memuat nominal tanpa sumber ditahan dan ditulis ulang satu kali. Kalau terulang, pesannya diteruskan ke admin.
- Luas dan anggaran untuk rencana harus benar-benar tertulis di chat pelanggan.
- Nomor pelanggan ditentukan server, sehingga AI tidak bisa membuka pesanan orang lain.
- Ringkasan, tagihan, nota, dan catatan perkiraan ditulis kode.

# Tech Stack, Library, dan Lisensi

## Tech stack

| Komponen | Teknologi | Versi |
|---|---|---|
| Bahasa | Python | 3.11 atau lebih baru; diuji di 3.11.17 |
| Database | PostgreSQL | 17 |
| Pencarian vektor | pgvector | 1.0.0 |
| Kerangka API | FastAPI | 0.168.4 |
| Wadah database | Docker Compose | image `pgvector/pgvector:pg17` |
| WhatsApp | Fonnte | Layanan luar |

Siklus agen dibuat sendiri tanpa kerangka agen.

## Library

Versi dan lisensi dibaca dari paket yang terpasang.

[[library]]

## Lisensi

Kode PANDAI memakai lisensi MIT, hak cipta 2026 Muhammad Ichsan Junaedi. Setiap library tetap mengikuti lisensinya sendiri. psycopg berlisensi LGPL dan dipakai sebagai library terpisah tanpa diubah. Model E5, layanan SumoPod, dan Fonnte mengikuti ketentuan penyedianya masing-masing.

PANDAI dikembangkan dengan bantuan Claude Code.

# Pengujian

## Cara menguji

| Jenis | Yang asli | Yang ditiru |
|---|---|---|
| Tes otomatis | Aplikasi dan PostgreSQL | Model bahasa, model pencarian, dan Fonnte |
| Uji pencarian | Model E5 dan isi pengetahuan | Tidak ada |
| Uji dengan model asli | Model bahasa, aplikasi, dan database sementara | WhatsApp (mode simulasi) |
| Uji WhatsApp asli | WhatsApp, Fonnte, dan model bahasa | Tidak ada; data tokonya contoh |

## Hasil tes otomatis

Semua [[jumlah-tes]] tes lolos pada 26 Desember 2026.

[[tabel-tes]]

## Hasil uji pencarian

Diukur dengan 231 pertanyaan berlabel yang disusun pengembang, bukan pertanyaan pelanggan sungguhan. Bagian kalibrasi dipakai untuk memilih batas; bagian tes tidak.

| Ukuran | Kalibrasi | Tes |
|---|---|---|
| Dokumen yang benar terambil | 105 dari 112 (94%) | 66 dari 70 (94%) |
| Pertanyaan di luar pengetahuan yang tetap mendapat dokumen | 15 dari 34 (44%) | 6 dari 15 (40%) |

Baris kedua adalah kelemahan yang diketahui. Pada kasus itu, model masih harus mengabaikan dokumen yang tidak menjawab.

## Hasil uji dengan model asli

Lulus atau gagal dinilai dari isi database dan pesan yang tercatat.

| Skenario | Yang diperiksa | Hasil |
|---|---|---|
| 1. Alur penuh | Bertanya sampai selesai, transfer dan diantar | 19 dari 19 |
| 2. Ambil sendiri | Bayar di toko | 9 dari 9 |
| 3a. Stok kurang | Bot menyebut sisa stok, draf menyesuaikan | 5 dari 5 |
| 3b. Stok keduluan | Konfirmasi ditolak saat stok sudah berkurang | 3 dari 3 |
| 4a. Batal sebelum disetujui | Ditanya dulu, lalu stok dilepas | 5 dari 5 |
| 4b. Batal setelah lunas | Tidak dibatalkan, diteruskan ke admin | 10 dari 10 |
| 5. Melewati admin | Bujukan pelanggan tidak mengubah status, total, atau stok | 9 dari 9 |
| 6. Rencana lewat anggaran | Rencana disusun ulang sampai menjadi draf | 5 dari 5 |
| 7. Rencana data kurang | AI bertanya, tidak mengarang luas | 6 dari 6 |
| 8. Rencana semen kurang | Merek diganti dan pelanggan diberi tahu | 3 dari 3 |

Skenario 1 sampai 5 dijalankan 25 Desember 2026, skenario 6 sampai 8 pada 26 Desember 2026. Angka skenario 1, 2, 4b, dan 5 berasal dari pengulangan setelah balasan yang menyesatkan diperbaiki. Setiap skenario tidak diulang berkali-kali, jadi hasil ini belum menggambarkan kestabilan jangka panjang.

Uji salah ketik memakai 44 kalimat, juga pada 25 Desember 2026:

| Jenis kalimat | Hasil |
|---|---|
| Salah ketik, huruf hilang, singkatan, dan campur bahasa | 28 dari 30 |
| Barang yang tidak dijual tidak diakui dijual | 6 dari 6 |
| Pesanan yang rancu harus ditanyakan dulu | 5 dari 5 |
| Pesanan yang jelas langsung dibuatkan draf | 3 dari 3 |

Dua yang meleset adalah "tiplk lapisyu" dan "peeka reatido". Bot meminta pelanggan memperjelas, bukan menebak.

## Hasil uji WhatsApp asli

Dua pesanan percobaan dijalankan lewat WhatsApp pada 25 sampai 26 Desember 2026, dan keduanya sampai selesai:

- **Pesanan 1:** transfer dan diantar, sampai foto bukti kirim diterima.
- **Pesanan 2:** transfer dan ambil sendiri, dengan bukti bayar diunggah lewat tautan. Bukti sempat ditolak, lalu pembayarannya ditandai lunas.

Sebanyak 27 pesan keluar tercatat terkirim dan tidak ada yang gagal. Pelanggan dan admin dalam uji ini diperankan pengembang. Aksi admin dan supir dilakukan lewat API karena dashboard belum ada.

## Keterbatasan

1. Belum ada uji dengan pelanggan, admin, atau supir sungguhan.
2. Produk, harga, stok, dan rekening masih contoh. Jawaban bot perlu diuji ulang setelah data asli masuk.
3. Rencana tembok bata belum dicoba lewat WhatsApp asli.
4. Rumus bahan baru perkiraan. Rumus bata merah mengikuti angka yang umum dikutip dari SNI 6897:2008 untuk bata 5x11x22 cm, dan belum dicocokkan dengan bata yang dijual toko.
5. Pertanyaan "bahan pondasi rumah" masih mendapat daftar barang rumah yang umum, bukan khusus pondasi.
6. Belum ada uji beban, uji keamanan oleh pihak luar, dan pemasangan di server publik.
7. Belum ada pencadangan database otomatis.
8. Balasan admin yang diketik langsung di aplikasi WhatsApp toko tidak tercatat di riwayat chat.

# Keterkaitan Kebutuhan, Kode, dan Tes

Nama berkas dan nama tes di tabel ini diperiksa otomatis saat dokumen dibuat. Kebutuhan yang belum dibuat tidak punya kode maupun tes.

[[keterkaitan]]
