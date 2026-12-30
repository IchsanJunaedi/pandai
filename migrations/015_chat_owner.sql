-- Chat dari nomor owner (ADMIN_WA). Terpisah dari chat_messages, supaya owner tidak ikut terhitung sebagai pelanggan.
CREATE TABLE chat_owner (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  inboxid text UNIQUE,                 -- kunci dedup webhook
  arah text NOT NULL CHECK (arah IN ('masuk','keluar')),
  isi text NOT NULL,
  jenis text NOT NULL DEFAULT 'teks' CHECK (jenis IN ('teks','foto','suara','lain')),
  status_proses text NOT NULL DEFAULT 'selesai' CHECK (status_proses IN ('menunggu','diproses','selesai','gagal')),
  percobaan int NOT NULL DEFAULT 0
);
CREATE INDEX ON chat_owner (status_proses) WHERE status_proses IN ('menunggu','diproses');

-- Stok masuk yang ditulis AI dari chat owner. Stoknya baru berubah setelah owner membalas YA.
CREATE TABLE usulan_stok (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  items jsonb NOT NULL,                -- [{"product_id": 1, "jumlah": "100"}]
  status text NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','dicatat','diganti','batal')),
  diputuskan_pada timestamptz
);
CREATE UNIQUE INDEX satu_usulan_stok ON usulan_stok (status) WHERE status = 'menunggu';
