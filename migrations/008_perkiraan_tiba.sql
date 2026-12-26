-- Rentang jam tiba yang dikabarkan ke customer saat supir berangkat. Kosong = tempatnya tidak dikenal atau meragukan.
ALTER TABLE deliveries
  ADD COLUMN tiba_dari timestamptz,
  ADD COLUMN tiba_sampai timestamptz,
  ADD CONSTRAINT perkiraan_tiba_lengkap CHECK ((tiba_dari IS NULL) = (tiba_sampai IS NULL) AND tiba_dari <= tiba_sampai);
