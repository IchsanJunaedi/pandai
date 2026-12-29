-- Dasar saran restok saat dibuat. Kosong = data penjualan barang itu belum cukup, jadi sarannya memakai batas minimal.
ALTER TABLE restock_suggestions ADD COLUMN terjual numeric(14,3);
ALTER TABLE restock_suggestions ADD COLUMN hari_data int;
ALTER TABLE restock_suggestions ADD COLUMN sisa_hari int;
