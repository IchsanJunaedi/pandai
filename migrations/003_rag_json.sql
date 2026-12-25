-- Isi documents hanya turunan dari knowledge/, jadi aman dikosongkan lalu diisi lagi dengan app.rag.ingest.
-- Vektor lama tidak bisa dipakai karena model embeddingnya berganti (384 dimensi).
TRUNCATE documents;
ALTER TABLE documents ALTER COLUMN embedding TYPE vector(384);
ALTER TABLE documents ADD COLUMN entri_id text UNIQUE;                    -- id dari file .json; kosong untuk .md
ALTER TABLE documents ADD COLUMN kategori text;
ALTER TABLE documents ADD COLUMN status text;                             -- mis. belum_diverifikasi
ALTER TABLE documents ADD COLUMN referensi jsonb NOT NULL DEFAULT '[]';   -- URL sumber. Kolom sumber = nama file
