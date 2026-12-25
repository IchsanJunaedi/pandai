-- Link upload bukti bayar. Yang disimpan hanya sidik (SHA-256) tokennya, bukan tokennya.
ALTER TABLE payments ADD COLUMN link_hash text UNIQUE;
ALTER TABLE payments ADD COLUMN link_kedaluwarsa timestamptz;
ALTER TABLE payments ADD COLUMN link_percobaan int NOT NULL DEFAULT 0;
