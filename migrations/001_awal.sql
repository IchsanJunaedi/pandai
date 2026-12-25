-- Uang = bigint rupiah. Jumlah barang = numeric. Waktu = timestamptz.
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TABLE users (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  username text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin','supir')),
  nama text NOT NULL,
  nomor_wa text,
  aktif boolean NOT NULL DEFAULT true
);

CREATE TABLE sessions (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  user_id bigint NOT NULL REFERENCES users ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  kedaluwarsa timestamptz NOT NULL
);

CREATE TABLE customers (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  nomor_wa text NOT NULL UNIQUE,
  nama text,
  alamat text,
  limit_bon bigint NOT NULL DEFAULT 0 CHECK (limit_bon >= 0)
);

CREATE TABLE products (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  nama text NOT NULL,
  merek text NOT NULL,
  kategori text NOT NULL,
  spesifikasi text NOT NULL DEFAULT '',
  kegunaan text NOT NULL DEFAULT '',
  satuan text NOT NULL,
  berat_kg numeric(12,3) CHECK (berat_kg > 0),
  harga bigint NOT NULL CHECK (harga > 0),
  aktif boolean NOT NULL DEFAULT true,
  UNIQUE (nama, merek)
);

CREATE TABLE stocks (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  product_id bigint NOT NULL UNIQUE REFERENCES products,
  jumlah_fisik numeric(14,3) NOT NULL DEFAULT 0 CHECK (jumlah_fisik >= 0),
  jumlah_ditahan numeric(14,3) NOT NULL DEFAULT 0 CHECK (jumlah_ditahan >= 0),
  stok_minimum numeric(14,3) NOT NULL DEFAULT 0 CHECK (stok_minimum >= 0),
  CHECK (jumlah_ditahan <= jumlah_fisik)
);

CREATE TABLE stock_movements (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  product_id bigint NOT NULL REFERENCES products,
  jenis text NOT NULL CHECK (jenis IN ('masuk','keluar','koreksi','retur')),
  jumlah numeric(14,3) NOT NULL,          -- bertanda: keluar bernilai negatif
  ref_type text,
  ref_id bigint,
  user_id bigint REFERENCES users,
  catatan text
);

CREATE TABLE orders (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id bigint REFERENCES customers,
  sumber text NOT NULL DEFAULT 'whatsapp' CHECK (sumber IN ('whatsapp','kasir')),
  status text NOT NULL CHECK (status IN ('draf','menunggu_admin','menunggu_bayar','cek_bayar',
    'disiapkan','dikirim','cek_bukti','selesai','batal')),
  metode_bayar text NOT NULL CHECK (metode_bayar IN ('transfer','bon','toko')),
  pengambilan text NOT NULL CHECK (pengambilan IN ('antar','ambil')),
  alamat text,
  ongkir bigint NOT NULL DEFAULT 0 CHECK (ongkir >= 0),
  total bigint NOT NULL CHECK (total >= 0),       -- barang + ongkir, belum termasuk kode_unik
  kode_unik int CHECK (kode_unik BETWEEN 1 AND 999),
  batas_waktu timestamptz,
  pengingat_dikirim boolean NOT NULL DEFAULT false, -- pengingat untuk batas_waktu saat ini
  perlu_cek_mutasi boolean NOT NULL DEFAULT false,
  alasan_batal text,
  ringkasan_dikirim_pada timestamptz,  -- syarat konfirmasi customer
  dikonfirmasi_pada timestamptz,
  disetujui_pada timestamptz,          -- harga terkunci sejak saat ini
  siap_pada timestamptz,               -- hitung fisik sudah dikonfirmasi admin
  selesai_pada timestamptz,
  CHECK (metode_bayar <> 'toko' OR pengambilan = 'ambil'),       -- tidak ada COD
  CHECK (pengambilan <> 'antar' OR alamat IS NOT NULL),
  CHECK (customer_id IS NOT NULL OR sumber = 'kasir')
);
CREATE INDEX ON orders (status);
CREATE INDEX ON orders (customer_id);

CREATE TABLE order_items (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id bigint NOT NULL REFERENCES orders,
  product_id bigint NOT NULL REFERENCES products,
  jumlah numeric(14,3) NOT NULL CHECK (jumlah > 0),
  harga_satuan bigint NOT NULL CHECK (harga_satuan > 0),
  UNIQUE (order_id, product_id)
);

CREATE TABLE payments (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id bigint NOT NULL UNIQUE REFERENCES orders,
  nominal bigint NOT NULL CHECK (nominal > 0),   -- yang ditagih
  nominal_masuk bigint,                          -- yang benar-benar diterima
  status text NOT NULL CHECK (status IN ('menunggu','bukti_masuk','lunas','ditolak','refund')),
  bukti_path text,
  ref_mutasi text UNIQUE,
  diverifikasi_oleh bigint REFERENCES users,
  lunas_pada timestamptz,
  refund_pada timestamptz,
  catatan text
);

CREATE TABLE deliveries (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id bigint NOT NULL REFERENCES orders,
  supir_id bigint NOT NULL REFERENCES users,
  jadwal timestamptz NOT NULL,
  status text NOT NULL CHECK (status IN ('dijadwalkan','dikirim','bukti_masuk','gagal','diterima','batal')),
  foto_path text,
  catatan_gagal text
);
CREATE INDEX ON deliveries (supir_id);
-- Satu order hanya boleh punya satu pengiriman yang masih berjalan.
CREATE UNIQUE INDEX satu_pengiriman_aktif ON deliveries (order_id)
  WHERE status IN ('dijadwalkan','dikirim','bukti_masuk');

CREATE TABLE debts (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id bigint NOT NULL REFERENCES customers,
  order_id bigint NOT NULL UNIQUE REFERENCES orders,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  sisa bigint NOT NULL CHECK (sisa >= 0 AND sisa <= jumlah),
  jatuh_tempo date NOT NULL
);

CREATE TABLE debt_payments (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  debt_id bigint NOT NULL REFERENCES debts,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  user_id bigint NOT NULL REFERENCES users
);

CREATE TABLE reminders (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  debt_id bigint NOT NULL REFERENCES debts,
  isi_draf text NOT NULL,
  status text NOT NULL DEFAULT 'draf' CHECK (status IN ('draf','disetujui','terkirim'))
);
CREATE UNIQUE INDEX satu_draf_pengingat ON reminders (debt_id) WHERE status = 'draf';

CREATE TABLE restock_suggestions (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  product_id bigint NOT NULL REFERENCES products,
  jumlah_saran numeric(14,3) NOT NULL CHECK (jumlah_saran > 0),
  status text NOT NULL DEFAULT 'draf' CHECK (status IN ('draf','disetujui','ditolak')),
  diputuskan_oleh bigint REFERENCES users
);
CREATE UNIQUE INDEX satu_draf_restok ON restock_suggestions (product_id) WHERE status = 'draf';

CREATE TABLE documents (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  sumber text NOT NULL,
  judul text NOT NULL,
  isi text NOT NULL,
  hash text NOT NULL UNIQUE,
  embedding vector(1536) NOT NULL
);

CREATE TABLE chat_messages (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id bigint NOT NULL REFERENCES customers,
  inboxid text UNIQUE,                 -- kunci dedup webhook
  arah text NOT NULL CHECK (arah IN ('masuk','keluar')),
  isi text NOT NULL,
  jenis text NOT NULL DEFAULT 'teks' CHECK (jenis IN ('teks','foto','suara','lain')),
  lampiran text,                       -- URL dari penyedia atau path di uploads/
  status_proses text NOT NULL DEFAULT 'selesai'
    CHECK (status_proses IN ('menunggu','diproses','selesai','gagal')),
  percobaan int NOT NULL DEFAULT 0
);
CREATE INDEX ON chat_messages (customer_id, id);
CREATE INDEX ON chat_messages (status_proses) WHERE status_proses IN ('menunggu','diproses');

CREATE TABLE notifications (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  tujuan text NOT NULL,
  jenis text NOT NULL,
  isi text NOT NULL,
  status_kirim text NOT NULL DEFAULT 'antre'
    CHECK (status_kirim IN ('antre','mengirim','terkirim','simulasi','gagal')),
  percobaan int NOT NULL DEFAULT 0,
  coba_lagi_pada timestamptz NOT NULL DEFAULT now(),
  galat text,
  customer_id bigint REFERENCES customers,  -- customer yang dibicarakan
  ref_type text,
  ref_id bigint,
  lampiran text,
  dibalas_pada timestamptz
);
CREATE INDEX ON notifications (status_kirim, coba_lagi_pada);

CREATE TABLE agent_logs (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id bigint REFERENCES customers,
  tool text NOT NULL,
  argumen jsonb NOT NULL,
  hasil jsonb NOT NULL,
  durasi int NOT NULL                  -- milidetik
);

CREATE TABLE audit_logs (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  aktor text NOT NULL,                 -- 'user:1', 'customer:5', atau 'sistem'
  aksi text NOT NULL,
  entitas text NOT NULL,
  entitas_id bigint NOT NULL,
  sebelum jsonb,
  sesudah jsonb
);
CREATE INDEX ON audit_logs (entitas, entitas_id);
