ALTER TABLE products ADD COLUMN foto_path text;

ALTER TABLE info_toko
  ADD COLUMN jenis text NOT NULL DEFAULT 'ai' CHECK (jenis IN ('ai', 'etalase'));
