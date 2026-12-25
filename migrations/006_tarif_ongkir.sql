-- Tarif ongkir yang diatur admin. Tiap perubahan jadi baris baru; yang berlaku adalah id terbesar.
-- Tabel kosong berarti tarif di config_toko.toml yang dipakai.
CREATE TABLE tarif_ongkir (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  dasar bigint NOT NULL CHECK (dasar >= 0),
  per_kg bigint NOT NULL CHECK (per_kg >= 0),
  user_id bigint NOT NULL REFERENCES users
);
