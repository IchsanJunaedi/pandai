"""Semua pengaturan dibaca dari .env (rahasia) dan config_toko.toml (aturan toko)."""
import tomllib
from functools import lru_cache
from pathlib import Path
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic_settings import BaseSettings, SettingsConfigDict

AKAR = Path(__file__).resolve().parent.parent
FOLDER_UPLOAD = AKAR / "uploads"
ZONA = ZoneInfo("Asia/Jakarta")


class Pengaturan(BaseSettings):
    model_config = SettingsConfigDict(env_file=AKAR / ".env", extra="ignore")

    database_url: str
    openai_api_key: str = ""
    chat_model: str = ""
    embed_model: str = ""
    rag_batas_kemiripan: float = 0.35
    wa_mode: Literal["simulasi", "fonnte"] = "simulasi"
    fonnte_token: str = ""
    webhook_secret: str = ""
    admin_wa: str = ""
    log_payload_webhook: bool = False
    info_rekening: str = ""
    qris_url: str = ""
    frontend_origin: str = "http://localhost:3000"
    admin_password: str = ""
    supir_password: str = ""
    sheets_webhook_url: str = ""
    sheets_webhook_secret: str = ""


@lru_cache
def pengaturan() -> Pengaturan:
    return Pengaturan()


@lru_cache
def aturan_toko() -> dict:
    with open(AKAR / "config_toko.toml", "rb") as f:
        return tomllib.load(f)
