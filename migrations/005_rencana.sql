-- Rencana kerja agen. Status langkah hanya ditulis kode dari hasil langkah yang benar-benar dijalankan.
CREATE TABLE rencana (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  diubah_pada timestamptz NOT NULL DEFAULT now(),
  customer_id bigint NOT NULL REFERENCES customers,
  tujuan text NOT NULL,
  status text NOT NULL DEFAULT 'aktif' CHECK (status IN ('aktif','selesai','dihentikan')),
  versi int NOT NULL DEFAULT 1,
  luas_m2 numeric(12,3) CHECK (luas_m2 > 0),
  jenis_bata text CHECK (jenis_bata IN ('bata_merah','bata_ringan')),
  budget bigint CHECK (budget > 0),    -- sudah termasuk ongkir
  merek_semen text,
  metode_bayar text,
  pengambilan text,
  alamat text,
  bahan jsonb,                         -- hasil hitung_bahan
  barang jsonb,                        -- produk terpilih; kosong = stok belum dipastikan
  kurang jsonb,                        -- bahan yang stoknya kurang menurut cek_stok terakhir
  order_id bigint REFERENCES orders
);
CREATE UNIQUE INDEX satu_rencana_aktif ON rencana (customer_id) WHERE status = 'aktif';

CREATE TABLE rencana_langkah (
  id bigserial PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  rencana_id bigint NOT NULL REFERENCES rencana,
  versi int NOT NULL,
  urutan int NOT NULL,
  jenis text NOT NULL CHECK (jenis IN ('lengkapi_data','hitung_bahan','cek_stok','cari_pengganti','sesuaikan_budget','buat_draf')),
  alasan text NOT NULL,                -- ditulis AI saat menyusun rencana
  status text NOT NULL DEFAULT 'menunggu' CHECK (status IN ('menunggu','selesai','gagal','diubah')),
  hasil jsonb,
  alasan_ubah text,
  dijalankan_pada timestamptz,
  agent_log_id bigint REFERENCES agent_logs,  -- bukti pemanggilan tool-nya
  UNIQUE (rencana_id, versi, urutan),
  CHECK (status NOT IN ('selesai','gagal') OR (hasil IS NOT NULL AND dijalankan_pada IS NOT NULL))
);
