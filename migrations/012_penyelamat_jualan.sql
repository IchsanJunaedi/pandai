-- Barang yang dicari customer tetapi tidak dijual atau stoknya kurang. Hanya yang menyebut jumlah dan mau dikabari.
CREATE TABLE permintaan (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  customer_id bigint NOT NULL REFERENCES customers,
  product_id bigint REFERENCES products,      -- kosong = belum dijual toko
  barang text NOT NULL,
  kunci text NOT NULL,                        -- barang yang sama punya kunci yang sama, walau urutan katanya beda
  jumlah numeric(14,3) NOT NULL CHECK (jumlah > 0),
  satuan text NOT NULL,
  harga bigint CHECK (harga > 0),             -- harga toko saat dicatat, untuk perkiraan rupiah; kosong = belum dijual
  status text NOT NULL DEFAULT 'menunggu'
    CHECK (status IN ('menunggu','dikabari','tidak_disediakan','tidak_jadi','diabaikan','kedaluwarsa')),
  dikabari_pada timestamptz,
  CHECK (status <> 'dikabari' OR dikabari_pada IS NOT NULL)
);
-- Satu orang dihitung sekali untuk satu barang, sebanyak apa pun pesannya.
CREATE UNIQUE INDEX satu_permintaan_per_orang ON permintaan (customer_id, kunci) WHERE status = 'menunggu';
CREATE INDEX ON permintaan (product_id) WHERE status = 'menunggu';
CREATE INDEX ON permintaan (created_at);

-- Barang sisa yang boleh ditawarkan AI, dengan harga terendah dari admin.
CREATE TABLE barang_sisa (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  product_id bigint NOT NULL REFERENCES products,
  harga bigint NOT NULL CHECK (harga > 0),
  user_id bigint NOT NULL REFERENCES users,
  berhenti_pada timestamptz
);
CREATE UNIQUE INDEX satu_sisa_aktif ON barang_sisa (product_id) WHERE berhenti_pada IS NULL;

ALTER TABLE order_items ADD COLUMN sisa_id bigint REFERENCES barang_sisa;
CREATE INDEX ON order_items (sisa_id) WHERE sisa_id IS NOT NULL;
