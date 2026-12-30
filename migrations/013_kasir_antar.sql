-- Pembeli boleh bayar tunai di kasir lalu barangnya diantar. Uangnya sudah diterima, jadi ini bukan COD.
-- Untuk pesanan WhatsApp aturannya tetap: bayar di toko hanya kalau diambil sendiri.
ALTER TABLE orders DROP CONSTRAINT orders_check;
ALTER TABLE orders ADD CONSTRAINT orders_check
  CHECK (metode_bayar <> 'toko' OR pengambilan = 'ambil' OR sumber = 'kasir');
