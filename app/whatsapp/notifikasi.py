"""Satu-satunya pintu keluar pesan WhatsApp.

Pesan ditulis ke tabel notifications di transaksi yang sama dengan perubahan datanya (pola outbox).
Kalau transaksi batal, pesannya ikut batal. Pengiriman sungguhan dilakukan terpisah oleh kirim_antrean().
"""
import re

from app.config import pengaturan


# Pesan customer yang diteruskan ke admin dan belum dijawab. Dipakai daftar notifikasi dan ringkasan beranda.
BELUM_DIBALAS = "(jenis IN ('foto_customer','diteruskan') AND customer_id IS NOT NULL AND dibalas_pada IS NULL)"


def format_wa(teks: str) -> str:
    """LLM sering menulis tebal gaya Markdown (**x**), sedangkan WhatsApp memakai satu bintang (*x*)."""
    return re.sub(r"\*\*(\S(?:.*?\S)?)\*\*", r"*\1*", teks)


def footer() -> str:
    return f"\n\nAda kendala atau pertanyaan lain? Hubungi admin: {pengaturan().admin_wa}"


def _antrekan(conn, tujuan, jenis, isi, customer_id=None, ref=None, lampiran=None) -> int:
    ref_type, ref_id = ref or (None, None)
    return conn.execute(
        "INSERT INTO notifications (tujuan, jenis, isi, customer_id, ref_type, ref_id, lampiran) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING id",
        (tujuan, jenis, isi, customer_id, ref_type, ref_id, lampiran)).fetchone()["id"]


def ke_customer(conn, customer_id: int | None, jenis: str, isi: str, ref=None) -> int | None:
    if customer_id is None:  # pembeli kasir tanpa nomor WhatsApp
        return None
    nomor = conn.execute("SELECT nomor_wa FROM customers WHERE id=%s", (customer_id,)).fetchone()["nomor_wa"]
    return _antrekan(conn, nomor, jenis, format_wa(isi) + footer(), customer_id, ref)


def ke_admin(conn, jenis: str, isi: str, customer_id=None, ref=None, lampiran=None) -> int:
    return _antrekan(conn, pengaturan().admin_wa, jenis, isi, customer_id, ref, lampiran)


def ke_supir(conn, supir_id: int, jenis: str, isi: str, ref=None) -> int | None:
    nomor = conn.execute("SELECT nomor_wa FROM users WHERE id=%s", (supir_id,)).fetchone()["nomor_wa"]
    return _antrekan(conn, nomor, jenis, isi, None, ref) if nomor else None
