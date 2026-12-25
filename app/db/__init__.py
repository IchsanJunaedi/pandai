"""Koneksi database. Pakai `with transaksi() as conn:`; commit otomatis, rollback kalau error."""
from contextlib import contextmanager
from functools import lru_cache

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import pengaturan


def _periksa_koneksi(conn) -> None:
    """Database yang baru restart mematikan semua koneksi. Begitu satu ketahuan mati, semua yang mati dibuang sekaligus;
    kalau satu per satu, jeda bawaan library membuat customer pertama menunggu sampai 30 detik."""
    try:
        ConnectionPool.check_connection(conn)
    except Exception:
        kolam().check()
        raise


@lru_cache
def kolam() -> ConnectionPool:
    return ConnectionPool(
        pengaturan().database_url,
        min_size=1,
        max_size=20,
        kwargs={"row_factory": dict_row, "options": "-c timezone=Asia/Jakarta"},
        check=_periksa_koneksi,
        open=True,
    )


@contextmanager
def transaksi():
    with kolam().connection() as conn:
        yield conn
