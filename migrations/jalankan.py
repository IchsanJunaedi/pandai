"""Menjalankan file SQL di folder ini secara berurutan, masing-masing sekali saja.

Cara pakai: python -m migrations.jalankan
"""
from pathlib import Path

import psycopg

from app.config import pengaturan


def jalankan(url: str | None = None) -> list[str]:
    baru = []
    with psycopg.connect(url or pengaturan().database_url) as conn:
        conn.execute("SELECT pg_advisory_xact_lock(724001)")  # cegah dua migrasi bersamaan
        conn.execute("CREATE TABLE IF NOT EXISTS schema_migrations "
                     "(nama text PRIMARY KEY, dijalankan_pada timestamptz NOT NULL DEFAULT now())")
        sudah = {r[0] for r in conn.execute("SELECT nama FROM schema_migrations")}
        for file in sorted(Path(__file__).parent.glob("*.sql")):
            if file.name not in sudah:
                conn.execute(file.read_text())
                conn.execute("INSERT INTO schema_migrations (nama) VALUES (%s)", (file.name,))
                baru.append(file.name)
    return baru


if __name__ == "__main__":
    print("Migrasi baru:", jalankan() or "tidak ada")
