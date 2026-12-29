-- Harga khusus yang disepakati admin untuk satu order, jadi tidak dianggap "harga berubah" saat disetujui.
ALTER TABLE order_items ADD COLUMN harga_khusus boolean NOT NULL DEFAULT false;

-- Kunci dari dashboard supaya transaksi yang terkirim dua kali (klik dobel, sinyal putus) hanya tercatat sekali.
ALTER TABLE orders ADD COLUMN kunci text UNIQUE;
ALTER TABLE debt_payments ADD COLUMN kunci text UNIQUE;

-- Pengurangan bon karena kesalahan toko. Bukan pembayaran, jadi tidak ikut dihitung sebagai uang masuk.
CREATE TABLE debt_corrections (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  debt_id bigint NOT NULL REFERENCES debts,
  jumlah bigint NOT NULL CHECK (jumlah > 0),
  alasan text NOT NULL,
  user_id bigint NOT NULL REFERENCES users
);

-- Saran restok yang baru diputuskan tidak dibuat lagi keesokan harinya.
ALTER TABLE restock_suggestions ADD COLUMN diputuskan_pada timestamptz;
UPDATE restock_suggestions SET diputuskan_pada = created_at WHERE status <> 'draf';
