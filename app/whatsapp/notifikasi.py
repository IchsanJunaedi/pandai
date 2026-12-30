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


# Kabar yang bisa membuat customer ingin langsung bicara dengan orang toko: nomor admin selalu ikut.
PERLU_KONTAK = ("order_batal", "pembayaran_ditolak", "refund", "penggantian_batal")


def footer() -> str:
    n = pengaturan().admin_wa
    return f"\n\nMau bicara langsung dengan admin? WA +{n[:2]} {n[2:5]}-{n[5:9]}-{n[9:]}"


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
    # Nomor admin cukup sekali sehari. Kalau ditempel di tiap pesan, chatnya jadi panjang dan tidak dibaca.
    ulang = jenis not in PERLU_KONTAK and conn.execute(
        "SELECT 1 FROM notifications WHERE customer_id=%s AND tujuan=%s AND position(%s IN isi) > 0 "
        "AND created_at > now() - interval '24 hours' LIMIT 1", (customer_id, nomor, footer().strip())).fetchone()
    return _antrekan(conn, nomor, jenis, format_wa(isi) + ("" if ulang else footer()), customer_id, ref)


def alamat_dashboard() -> str | None:
    return next((o for x in pengaturan().frontend_origin.split(",") if (o := x.strip().rstrip("/")).startswith("https://")), None)


def _pengirim(conn, customer_id: int, ref) -> str:
    """Siapa pelanggannya dan di mana membukanya, supaya admin tidak perlu menebak atau mencari dari daftar."""
    c = conn.execute("SELECT nama, nomor_wa FROM customers WHERE id=%s", (customer_id,)).fetchone()
    if not c or not c["nomor_wa"]:
        return ""
    alamat = alamat_dashboard()
    buka = f"/admin/transaksi/{ref[1]}" if ref and ref[0] == "order" else f"/admin/chat?pelanggan={customer_id}"
    return (f"\n\nPelanggan: {c['nama'] + ', ' if c['nama'] else ''}+{c['nomor_wa']}" + (f"\nBuka: {alamat}{buka}" if alamat else ""))


def ke_admin(conn, jenis: str, isi: str, customer_id=None, ref=None, lampiran=None) -> int:
    if customer_id is not None:
        isi += _pengirim(conn, customer_id, ref)
    return _antrekan(conn, pengaturan().admin_wa, jenis, isi, customer_id, ref, lampiran)


def ke_supir(conn, supir_id: int, jenis: str, isi: str, ref=None) -> int | None:
    nomor = conn.execute("SELECT nomor_wa FROM users WHERE id=%s", (supir_id,)).fetchone()["nomor_wa"]
    return _antrekan(conn, nomor, jenis, isi, None, ref) if nomor else None
