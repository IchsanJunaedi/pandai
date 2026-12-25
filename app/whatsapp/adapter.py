"""Penyedia WhatsApp. Ganti penyedia = tambah satu kelas dengan fungsi kirim() yang sama."""
import logging
from functools import lru_cache
from typing import Protocol

import httpx

from app.config import pengaturan

log = logging.getLogger("pandai.wa")


class KirimGagal(Exception):
    def __init__(self, pesan: str, permanen: bool = False):
        super().__init__(pesan)
        self.permanen = permanen  # True: percuma dicoba lagi, misalnya nomor salah


class Penyedia(Protocol):
    status_sukses: str

    def kirim(self, tujuan: str, isi: str) -> None: ...


class Simulasi:
    """Tidak mengirim apa pun. Pesannya bisa dilihat di tabel notifications."""
    status_sukses = "simulasi"

    def kirim(self, tujuan: str, isi: str) -> None:
        log.info("[simulasi] pesan untuk ...%s (%d karakter)", tujuan[-4:], len(isi))


class Fonnte:
    """https://docs.fonnte.com/api-send-message/"""
    status_sukses = "terkirim"
    URL = "https://api.fonnte.com/send"
    PERMANEN = ("target invalid", "input invalid")

    def __init__(self, token: str, klien: httpx.Client | None = None):
        self._token = token
        self._klien = klien or httpx.Client(timeout=20)

    def kirim(self, tujuan: str, isi: str) -> None:
        try:
            r = self._klien.post(self.URL, headers={"Authorization": self._token},
                                 data={"target": tujuan, "message": isi, "countryCode": "62"})
            r.raise_for_status()
            data = r.json()
        except (httpx.HTTPError, ValueError) as e:
            raise KirimGagal(f"Fonnte tidak bisa dihubungi: {type(e).__name__}") from e
        # Dokumentasi menulis kunci ini kadang "status", kadang "Status".
        if not (isinstance(data, dict) and data.get("status", data.get("Status")) is True):
            alasan = str(data.get("reason", "tanpa alasan")) if isinstance(data, dict) else "respons tidak dikenal"
            raise KirimGagal(f"Fonnte menolak: {alasan}", permanen=alasan.lower() in self.PERMANEN)


@lru_cache
def _fonnte(token: str) -> Fonnte:
    return Fonnte(token)


def penyedia() -> Penyedia:
    p = pengaturan()
    return Simulasi() if p.wa_mode == "simulasi" else _fonnte(p.fonnte_token)
