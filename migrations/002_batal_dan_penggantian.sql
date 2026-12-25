-- Pertanyaan "yakin batal?" sudah dikirim ke customer (syarat pembatalan lewat chat).
ALTER TABLE orders ADD COLUMN tanya_batal_pada timestamptz;

-- Penggantian barang karena kesalahan toko. Order asalnya tetap berstatus selesai.
CREATE TABLE replacements (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  order_id bigint NOT NULL REFERENCES orders,
  alasan text NOT NULL,
  alamat text,                         -- tujuan kirim; diisi dari order, bisa diganti saat dijadwalkan
  status text NOT NULL DEFAULT 'diproses' CHECK (status IN ('diproses','selesai','batal')),
  dibuat_oleh bigint NOT NULL REFERENCES users,
  selesai_pada timestamptz,
  alasan_batal text
);
CREATE UNIQUE INDEX satu_penggantian_aktif ON replacements (order_id) WHERE status = 'diproses';

CREATE TABLE replacement_items (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  replacement_id bigint NOT NULL REFERENCES replacements,
  product_id bigint NOT NULL REFERENCES products,
  jumlah numeric(14,3) NOT NULL CHECK (jumlah > 0),                            -- barang pengganti
  kembali_layak numeric(14,3) NOT NULL DEFAULT 0 CHECK (kembali_layak >= 0),   -- masuk stok lagi
  kembali_rusak numeric(14,3) NOT NULL DEFAULT 0 CHECK (kembali_rusak >= 0),   -- hanya dicatat
  UNIQUE (replacement_id, product_id),
  CHECK (kembali_layak + kembali_rusak <= jumlah)
);

-- Kosong = kiriman order biasa. Terisi = kiriman barang pengganti.
ALTER TABLE deliveries ADD COLUMN replacement_id bigint REFERENCES replacements;
