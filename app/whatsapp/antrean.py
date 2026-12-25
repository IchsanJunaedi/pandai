"""Pekerja latar untuk pesan masuk. Pesannya sendiri tersimpan di database, jadi tidak hilang saat restart."""
import logging
from concurrent.futures import ThreadPoolExecutor

from app.whatsapp import masuk
from app.whatsapp.pengirim import kirim_antrean

log = logging.getLogger("pandai.wa")
_pekerja = ThreadPoolExecutor(max_workers=8, thread_name_prefix="chat")


def _kerjakan(customer_id: int) -> None:
    try:
        masuk.proses(customer_id)
        kirim_antrean()
    except Exception:
        log.exception("Pekerja chat gagal untuk customer %s", customer_id)


def antrekan(customer_id: int) -> None:
    _pekerja.submit(_kerjakan, customer_id)


def lanjutkan() -> None:
    for customer_id in masuk.pulihkan():
        antrekan(customer_id)
