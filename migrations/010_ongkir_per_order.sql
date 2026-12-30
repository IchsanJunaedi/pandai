-- Ongkir diisi admin saat menyetujui order antar. false = belum diisi, jadi total baru berisi harga barang.
ALTER TABLE orders ADD COLUMN ongkir_diisi boolean NOT NULL DEFAULT true;

-- Desa atau kecamatan tujuan yang terbaca dari alamat, untuk mengingat ongkir terakhir ke daerah yang sama.
ALTER TABLE orders ADD COLUMN tujuan text;
CREATE INDEX ON orders (tujuan) WHERE tujuan IS NOT NULL;

-- Admin diingatkan sekali kalau order belum diputuskan beberapa menit setelah dikonfirmasi customer.
ALTER TABLE orders ADD COLUMN diingatkan_pada timestamptz;
