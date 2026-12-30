"""Webhook Fonnte. Nama field mengikuti https://docs.fonnte.com/webhook-reply-message/

Catatan dari dokumentasi:
- inboxid hanya berarti kalau fitur inbox diaktifkan di pengaturan device.
- url/filename/extension hanya dikirim untuk paket yang mendukung lampiran.
- Lampiran di luar daftar format mereka tidak diteruskan ke webhook, jadi voice note bisa saja
  datang tanpa url atau tidak datang sama sekali.
- Paket tanpa lampiran (dicoba langsung 25-12-2026): foto datang sebagai teks "non-text message" tanpa url.
"""
import hashlib
import json
import logging
import re
import secrets
import time
from urllib.parse import parse_qsl, urlsplit

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool

from app.agent import owner
from app.config import pengaturan
from app.galat import Galat
from app.whatsapp import antrean, masuk

log = logging.getLogger("pandai.wa")
router = APIRouter()
TANPA_FILE = "non-text message"
FOTO = {"jpg", "jpeg", "png", "webp"}
SUARA = {"ogg", "oga", "opus", "mp3", "m4a", "aac", "amr", "wav"}


def normalkan_nomor(x) -> str | None:
    """'0812..', '+62 812..', '62812..@c.us' -> '62812..'. Grup dan pengirim lain -> None."""
    teks = str(x or "").strip()
    if "@" in teks and not teks.endswith(("@c.us", "@s.whatsapp.net")):
        return None
    angka = re.sub(r"[+\s().-]", "", teks.split("@")[0])
    if angka.startswith("0"):
        angka = "62" + angka[1:]
    return angka if re.fullmatch(r"\d{8,15}", angka) else None


def _jenis(isi: str, url: str | None, ekstensi) -> str:
    if url:
        eks = str(ekstensi or urlsplit(url).path.rsplit(".", 1)[-1]).lower().lstrip(".")
        return "foto" if eks in FOTO else "suara" if eks in SUARA else "lain"
    return "lain" if isi.strip().lower() == TANPA_FILE else "teks"  # tanpa file; bisa foto, stiker, atau suara


def _sidik(nomor: str, isi: str, url: str | None, waktu) -> str:
    """Pengganti inboxid kalau inbox belum aktif. Tanpa waktu dari penyedia dipakai rentang 5 menit, supaya "setuju"
    minggu depan tidak dikira kiriman ulang."""
    bahan = json.dumps([nomor, waktu or int(time.time() // 300), isi, url])
    return "sidik:" + hashlib.sha256(bahan.encode()).hexdigest()


def baca(data: dict) -> masuk.PesanMasuk | None:
    """Terjemahkan payload Fonnte. None = abaikan."""
    nomor = normalkan_nomor(data.get("sender"))
    if not nomor or data.get("member"):  # member hanya terisi untuk pesan grup
        return None
    if nomor == normalkan_nomor(data.get("device")):
        return None
    dari_owner = nomor == normalkan_nomor(pengaturan().admin_wa)
    whitelist = {n for x in pengaturan().wa_whitelist.split(",") if (n := normalkan_nomor(x))}
    if whitelist and not dari_owner and nomor not in whitelist:
        return None
    isi, url = str(data.get("message") or ""), str(data.get("url") or "") or None
    if url and not url.lower().startswith(("http://", "https://")):  # jangan sampai dikira file di uploads/
        url, jenis = None, "lain"
    else:
        jenis = _jenis(isi, url, data.get("extension"))
    inboxid = str(data.get("inboxid") or "")
    if inboxid in ("", "0"):
        inboxid = _sidik(nomor, isi, url, data.get("timestamp"))
    nama = data.get("name")
    return masuk.PesanMasuk(nomor, isi, jenis, url, inboxid, nama if isinstance(nama, str) else None, dari_owner)


def _catat_payload(data: dict) -> None:
    if pengaturan().log_payload_webhook:  # sementara, untuk memeriksa format asli
        log.warning("Payload webhook asli: %s", json.dumps(data, ensure_ascii=False)[:3000])
    else:
        log.info("Webhook masuk, field: %s", sorted(map(str, data))[:40])


@router.post("/webhook/fonnte/{secret}", tags=["Sistem"], include_in_schema=False)
async def webhook(secret: str, req: Request):
    benar = pengaturan().webhook_secret
    if not benar or not secrets.compare_digest(secret.encode(), benar.encode()):
        raise Galat("http_error", "Not Found", 404)
    mentah = await req.body()
    try:
        data = json.loads(mentah)
    except ValueError:
        data = dict(parse_qsl(mentah.decode(errors="replace")))
    if not isinstance(data, dict):
        return {"ok": True}
    _catat_payload(data)
    pesan = baca(data)
    if pesan and pesan.dari_owner:
        if await run_in_threadpool(owner.simpan, pesan.isi, pesan.jenis, pesan.inboxid):
            antrean.antrekan_owner()
    elif pesan:
        customer_id, baru = await run_in_threadpool(masuk.simpan, pesan)
        if baru:
            antrean.antrekan(customer_id)
    return {"ok": True}


def samarkan_jalur(teks: str) -> str:
    return re.sub(r"(/webhook/fonnte/|/bayar/)[^\s?]+", r"\1***", teks)


class SamarkanSecret(logging.Filter):
    """Secret webhook dan token link upload ada di URL, jadi jangan sampai tertulis di access log uvicorn."""

    def filter(self, r: logging.LogRecord) -> bool:
        if isinstance(r.args, tuple):
            r.args = tuple(samarkan_jalur(a) if isinstance(a, str) else a for a in r.args)
        return True
