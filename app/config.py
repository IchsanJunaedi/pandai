"""Semua pengaturan dibaca dari .env (rahasia) dan config_toko.toml (aturan toko)."""
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

AKAR = Path(__file__).resolve().parent.parent
FOLDER_UPLOAD = AKAR / "uploads"
ZONA = ZoneInfo("Asia/Jakarta")


class Pengaturan(BaseSettings):
    model_config = SettingsConfigDict(env_file=AKAR / ".env", extra="ignore")

    database_url: str
    chat_api_key: str = ""
    chat_base_url: str = ""
    chat_model: str = ""
    embed_model: str = "intfloat/multilingual-e5-small"
    rag_batas_kemiripan: float = 0.8319  # keduanya dari scripts/nilai_rag.py
    rag_batas_kata: float = 2.05
    wa_mode: Literal["simulasi", "fonnte"] = "simulasi"
    fonnte_token: str = ""
    webhook_secret: str = ""
    admin_wa: str = ""
    wa_whitelist: str = ""  # kosong = balas semua nomor; isi nomor dipisah koma untuk membatasi saat testing
    log_payload_webhook: bool = False
    info_rekening: str = ""
    qris_url: str = ""
    frontend_origin: str = "http://localhost:3000"
    public_base_url: str = ""  # kosong = tagihan tanpa link upload
    admin_password: str = ""
    supir_password: str = ""
    sheets_webhook_url: str = ""
    sheets_webhook_secret: str = ""
    osrm_url: str = "https://router.project-osrm.org"  # layanan rute untuk perkiraan tiba; kosong = garis lurus

    @field_validator("public_base_url")
    @classmethod
    def _wajib_https(cls, x: str) -> str:
        x = x.strip().rstrip("/")
        if x and not x.startswith(("https://", "http://localhost", "http://127.0.0.1")):
            raise ValueError("PUBLIC_BASE_URL harus diawali https://")
        return x


@lru_cache
def pengaturan() -> Pengaturan:
    return Pengaturan()


@lru_cache
def aturan_toko() -> dict:
    with open(AKAR / "config_toko.toml", "rb") as f:
        return tomllib.load(f)
