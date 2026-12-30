-- Pesanan yang tidak jadi dari sisi customer, beserta alasannya. Satu baris per pesanan. Yang dihitung di laporan hanya yang
-- pesanannya memang batal, jadi customer yang menunda lalu akhirnya jadi tidak ikut terhitung.
CREATE TABLE pesanan_lepas (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  pada timestamptz NOT NULL DEFAULT now(),
  order_id bigint NOT NULL UNIQUE REFERENCES orders,
  alasan text NOT NULL CHECK (alasan IN ('ongkir','harga','beli_lain','belum_butuh','terlalu_lama','salah_pesan','lain',
    'belum_disebut','tidak_menjawab')),
  kata text,                                  -- tulisan customer apa adanya, supaya admin bisa menilai sendiri
  dihitung boolean NOT NULL DEFAULT true      -- salah = dikeluarkan admin, misalnya karena iseng
);
CREATE INDEX ON pesanan_lepas (pada);

-- Kapan customer ditanya jadi atau tidak. Terisi berarti sudah pernah ditanya, dan tidak ditanya lagi.
ALTER TABLE orders ADD COLUMN ditanya_jadi_pada timestamptz;
