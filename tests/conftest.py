"""Tes memakai PostgreSQL sungguhan di database terpisah (TEST_DATABASE_URL)."""
import os
from functools import lru_cache
from types import SimpleNamespace

import psycopg
import pytest
from dotenv import dotenv_values
from psycopg import sql

from app.config import AKAR, aturan_toko

url_tes = os.environ.get("TEST_DATABASE_URL") or dotenv_values(AKAR / ".env").get("TEST_DATABASE_URL", "")
if not url_tes.split("?")[0].endswith("_test"):
    raise RuntimeError("TEST_DATABASE_URL wajib diisi dan nama databasenya berakhiran _test")

# Env mengalahkan isi .env, jadi tes tidak pernah menyentuh database atau layanan asli.
os.environ.update(
    FRONTEND_ORIGIN="http://localhost:3000",
    DATABASE_URL=url_tes, WA_MODE="simulasi", CHAT_API_KEY="", FONNTE_TOKEN="", WEBHOOK_SECRET="rahasia-tes",
    ADMIN_WA="6281200000000", INFO_REKENING="Bank Tes 99887766554", QRIS_URL="", PUBLIC_BASE_URL="", SHEETS_WEBHOOK_URL="", OSRM_URL="",
    LOG_PAYLOAD_WEBHOOK="false", RAG_BATAS_KEMIRIPAN="0.2", RAG_BATAS_KATA="2.05")


# Tarif contoh untuk tes, supaya angka yang diharapkan tidak ikut berubah saat pemilik toko mengganti config_toko.toml.
aturan_toko()["ongkir"].update(dasar=20000, per_kg=50)


@pytest.fixture(autouse=True)
def tanpa_gabung(monkeypatch):
    """Tiap pesan dijawab sendiri. Penggabungan pesan beruntun diuji di test_18_mutu_ai.py."""
    from app.whatsapp import masuk
    monkeypatch.setattr(masuk, "JEDA_GABUNG_DETIK", 0)


@pytest.fixture(scope="session", autouse=True)
def hash_seed_sekali():
    """Argon2 sengaja lambat. Hash password seed dihitung sekali saja, tetap dengan argon2 asli."""
    from argon2 import PasswordHasher

    from app.db import seed
    hitung = lru_cache(PasswordHasher().hash)
    seed.PasswordHasher = lambda: SimpleNamespace(hash=hitung)


@pytest.fixture(scope="session")
def skema():
    dasar, nama = url_tes.rsplit("/", 1)
    with psycopg.connect(dasar + "/postgres", autocommit=True) as c:
        c.execute(sql.SQL("DROP DATABASE IF EXISTS {} WITH (FORCE)").format(sql.Identifier(nama)))
        c.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(nama)))
    from migrations.jalankan import jalankan
    return jalankan(url_tes)


@pytest.fixture
def db(skema):
    """Database bersih berisi data seed."""
    from app.db import transaksi
    from app.db.seed import seed
    with transaksi() as c:
        tabel = [r["tablename"] for r in c.execute(
            "SELECT tablename FROM pg_tables WHERE schemaname='public' AND tablename <> 'schema_migrations'")]
        c.execute(sql.SQL("TRUNCATE {} RESTART IDENTITY CASCADE").format(
            sql.SQL(",").join(map(sql.Identifier, tabel))))
    seed("admin-tes", "supir-tes")
    return transaksi
