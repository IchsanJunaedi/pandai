-- Info toko yang diisi admin. Tiap perubahan jadi baris baru; yang berlaku adalah id terbesar.
-- Tabel kosong berarti belum ada yang diisi, dan AI menjawab belum tahu.
CREATE TABLE info_toko (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  isi jsonb NOT NULL,
  user_id bigint NOT NULL REFERENCES users
);
