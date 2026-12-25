"""Link upload bukti bayar. Satu link untuk satu order, dan hanya berfungsi selama order menunggu_bayar.
Mengunggah foto TIDAK pernah membuat order lunas; hasilnya sama dengan foto yang datang lewat WhatsApp."""
import hashlib
import secrets
from datetime import datetime, timedelta

from app.audit import catat
from app.berkas import hapus, simpan_bukti
from app.config import ZONA, aturan_toko, pengaturan
from app.db import transaksi
from app.format import rupiah
from app.galat import Galat
from app.orders.status import ambil, wajib_status
from app.payments import service as bayar
from app.whatsapp import notifikasi

MAKS_PERCOBAAN = 10


def aktif() -> bool:
    return bool(pengaturan().public_base_url)


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def buat(conn, order_id: int) -> str | None:
    """Link baru; link lama order ini langsung mati. None kalau PUBLIC_BASE_URL belum diisi."""
    if not aktif():
        return None
    token = secrets.token_urlsafe(32)
    batas = datetime.now(ZONA) + timedelta(hours=aturan_toko()["waktu"]["batas_jam"])
    conn.execute("UPDATE payments SET link_hash=%s, link_kedaluwarsa=%s, link_percobaan=0 WHERE order_id=%s",
                 (_hash(token), batas, order_id))
    return f"{pengaturan().public_base_url.rstrip('/')}/bayar/{token}"


def cari(conn, token: str) -> dict:
    """Semua sebab gagal dijawab sama, supaya link tidak membocorkan ada atau tidaknya order."""
    r = conn.execute(
        "SELECT o.id AS order_id, o.status, p.nominal, p.link_percobaan FROM payments p JOIN orders o ON o.id=p.order_id "
        "WHERE p.link_hash=%s AND p.link_kedaluwarsa > now() AND o.status IN ('menunggu_bayar','cek_bayar')",
        (_hash(token),)).fetchone()
    if not r:
        raise Galat("link_tidak_berlaku", "Link ini tidak berlaku atau sudah kedaluwarsa. "
                                          "Hubungi admin lewat WhatsApp untuk meminta link baru.", 404)
    return r


def _wajib_menunggu(status: str) -> None:
    if status != "menunggu_bayar":
        raise Galat("sedang_dicek", "Bukti sudah kami terima dan sedang dicek admin.")


def hitung_percobaan(token: str) -> None:
    """Transaksinya sendiri, supaya percobaan yang gagal pun tetap terhitung."""
    with transaksi() as conn:
        _wajib_menunggu(cari(conn, token)["status"])
        if not conn.execute("UPDATE payments SET link_percobaan=link_percobaan+1 WHERE link_hash=%s "
                            "AND link_percobaan < %s RETURNING id", (_hash(token), MAKS_PERCOBAAN)).fetchone():
            raise Galat("terlalu_banyak_percobaan", "Terlalu banyak percobaan. Hubungi admin untuk meminta link baru.", 429)


def unggah(token: str, isi: bytes) -> None:
    """Dipanggil setelah hitung_percobaan()."""
    path = simpan_bukti(isi)
    try:
        with transaksi() as conn:
            order_id = cari(conn, token)["order_id"]
            o = ambil(conn, order_id)
            cari(conn, token)  # ulangi setelah order terkunci: link bisa baru diganti atau order baru dibatalkan
            _wajib_menunggu(o["status"])
            lama = conn.execute("SELECT id, bukti_path FROM payments WHERE order_id=%s", (order_id,)).fetchone()
            bayar.terima_bukti(conn, order_id, path)
            catat(conn, f"customer:{o['customer_id']}", "unggah_bukti", "payments", lama["id"],
                  {"bukti_path": lama["bukti_path"]}, {"bukti_path": path})
    except Exception:
        hapus(path)
        raise


def kirim_ulang(conn, admin_id: int, order_id: int) -> dict:
    """Admin mengirim link baru karena yang lama hilang atau kedaluwarsa. Status dan batas bayar tidak berubah."""
    o = ambil(conn, order_id)
    wajib_status(o, "menunggu_bayar")
    if not (url := buat(conn, order_id)):
        raise Galat("link_belum_diatur", "PUBLIC_BASE_URL belum diisi di .env.")
    p = conn.execute("SELECT id, nominal FROM payments WHERE order_id=%s", (order_id,)).fetchone()
    catat(conn, f"user:{admin_id}", "link_bukti_baru", "payments", p["id"])
    notifikasi.ke_customer(conn, o["customer_id"], "link_bukti",
                           f"Link baru untuk bukti bayar order #{order_id}, tagihan {rupiah(p['nominal'])}:\n{url}\n"
                           "Link sebelumnya tidak berlaku lagi.", ("order", order_id))
    return o
