"""Stok. Tersedia = fisik - ditahan. Baris stok selalu dikunci (FOR UPDATE), urut product_id
supaya dua transaksi tidak saling mengunci (deadlock)."""
from datetime import timedelta
from decimal import Decimal

from app.audit import catat
from app.config import aturan_toko
from app.format import angka
from app.galat import Galat, tidak_ada

SATUAN_BOLEH_PECAHAN = {"kg", "m3"}
ISI = {"order": ("order_items", "order_id"), "penggantian": ("replacement_items", "replacement_id")}


def _item_terkunci(conn, ref_id: int, jenis: str) -> list[dict]:
    tabel, kolom = ISI[jenis]
    return conn.execute(
        "SELECT i.product_id, i.jumlah, s.jumlah_fisik, s.jumlah_ditahan, p.nama, p.merek, p.satuan "
        f"FROM {tabel} i JOIN stocks s USING (product_id) JOIN products p ON p.id = i.product_id "
        f"WHERE i.{kolom}=%s ORDER BY i.product_id FOR UPDATE OF s", (ref_id,)).fetchall()


def galat_stok_kurang(p: dict, tersedia) -> Galat:
    return Galat("stok_kurang", f"Stok {p['nama']} ({p['merek']}) tersedia {angka(tersedia)} {p['satuan']}.",
                 detail={"product_id": p.get("product_id", p.get("id")), "tersedia": angka(tersedia)})


def tahan(conn, ref_id: int, jenis="order") -> None:
    for i in _item_terkunci(conn, ref_id, jenis):
        tersedia = i["jumlah_fisik"] - i["jumlah_ditahan"]
        if i["jumlah"] > tersedia:
            raise galat_stok_kurang(i, tersedia)
        conn.execute("UPDATE stocks SET jumlah_ditahan = jumlah_ditahan + %s WHERE product_id=%s",
                     (i["jumlah"], i["product_id"]))


def lepas(conn, ref_id: int, jenis="order") -> None:
    for i in _item_terkunci(conn, ref_id, jenis):
        conn.execute("UPDATE stocks SET jumlah_ditahan = jumlah_ditahan - %s WHERE product_id=%s",
                     (i["jumlah"], i["product_id"]))


def potong(conn, ref_id: int, user_id: int | None, jenis="order") -> None:
    """Barang benar-benar keluar: fisik dan ditahan sama-sama berkurang."""
    for i in _item_terkunci(conn, ref_id, jenis):
        conn.execute("UPDATE stocks SET jumlah_fisik = jumlah_fisik - %s, jumlah_ditahan = jumlah_ditahan - %s "
                     "WHERE product_id=%s", (i["jumlah"], i["jumlah"], i["product_id"]))
        _gerak(conn, i["product_id"], "keluar", -i["jumlah"], user_id, jenis, ref_id)


def _gerak(conn, product_id, jenis, jumlah, user_id, ref_type=None, ref_id=None, catatan=None):
    conn.execute("INSERT INTO stock_movements (product_id, jenis, jumlah, ref_type, ref_id, user_id, catatan) "
                 "VALUES (%s,%s,%s,%s,%s,%s,%s)", (product_id, jenis, jumlah, ref_type, ref_id, user_id, catatan))


def _kunci(conn, product_id: int) -> dict:
    s = conn.execute("SELECT * FROM stocks WHERE product_id=%s FOR UPDATE", (product_id,)).fetchone()
    if not s:
        raise tidak_ada("Produk")
    return s


def barang_masuk(conn, user_id: int, product_id: int, jumlah: Decimal, jenis="masuk", catatan=None,
                 ref=(None, None)) -> dict:
    _kunci(conn, product_id)
    _gerak(conn, product_id, jenis, jumlah, user_id, *ref, catatan)
    return conn.execute("UPDATE stocks SET jumlah_fisik = jumlah_fisik + %s WHERE product_id=%s RETURNING *",
                        (jumlah, product_id)).fetchone()


def opname(conn, user_id: int, product_id: int, jumlah_hitung: Decimal, alasan: str) -> dict:
    s = _kunci(conn, product_id)
    if jumlah_hitung < s["jumlah_ditahan"]:
        raise Galat("di_bawah_stok_ditahan",
                    f"Hitungan lebih kecil dari stok yang ditahan order ({angka(s['jumlah_ditahan'])}). "
                    "Batalkan atau ubah order terkait dulu.")
    _gerak(conn, product_id, "koreksi", jumlah_hitung - s["jumlah_fisik"], user_id, catatan=alasan)
    catat(conn, f"user:{user_id}", "opname", "stocks", product_id,
          {"jumlah_fisik": s["jumlah_fisik"]}, {"jumlah_fisik": jumlah_hitung, "alasan": alasan})
    return conn.execute("UPDATE stocks SET jumlah_fisik=%s WHERE product_id=%s RETURNING *",
                        (jumlah_hitung, product_id)).fetchone()


def buat_saran_restok(conn) -> list[dict]:
    """Draf saran untuk produk yang tersedianya di bawah minimum. Saran: isi sampai 2x minimum.
    Saran yang baru diputuskan tidak dibuat lagi: yang disetujui menunggu barangnya masuk, yang ditolak menunggu jeda."""
    kurang = ("FROM stocks s JOIN products p ON p.id = s.product_id "
              "WHERE p.aktif AND s.jumlah_fisik - s.jumlah_ditahan < s.stok_minimum")
    saran = "2*s.stok_minimum - (s.jumlah_fisik - s.jumlah_ditahan)"
    # Draf kemarin disesuaikan dengan stok hari ini, atau dihapus kalau stoknya sudah cukup.
    conn.execute(f"DELETE FROM restock_suggestions WHERE status='draf' AND product_id NOT IN (SELECT s.product_id {kurang})")
    conn.execute(f"UPDATE restock_suggestions r SET jumlah_saran=x.saran FROM (SELECT s.product_id, {saran} AS saran {kurang}) x "
                 "WHERE r.status='draf' AND r.product_id=x.product_id")
    return conn.execute(
        f"INSERT INTO restock_suggestions (product_id, jumlah_saran) SELECT s.product_id, {saran} {kurang} "
        "AND NOT EXISTS (SELECT 1 FROM restock_suggestions r WHERE r.product_id=s.product_id AND r.status <> 'draf' "
        "  AND r.diputuskan_pada > now() - %s AND (r.status='ditolak' OR NOT EXISTS ("
        "    SELECT 1 FROM stock_movements m WHERE m.product_id=r.product_id AND m.jenis='masuk' "
        "    AND m.created_at >= r.diputuskan_pada))) "
        "ON CONFLICT (product_id) WHERE status='draf' DO NOTHING RETURNING *",
        (timedelta(days=aturan_toko()["waktu"]["jeda_restok_hari"]),)).fetchall()


def putuskan_restok(conn, user_id: int, saran_id: int, status: str) -> dict:
    """Hanya mencatat keputusan. Sistem tidak pernah memesan ke supplier sendiri."""
    r = conn.execute("UPDATE restock_suggestions SET status=%s, diputuskan_oleh=%s, diputuskan_pada=now() "
                     "WHERE id=%s AND status='draf' RETURNING *", (status, user_id, saran_id)).fetchone()
    if not r:
        raise Galat("bukan_draf", "Saran tidak ditemukan atau sudah diputuskan.")
    catat(conn, f"user:{user_id}", f"restok_{status}", "restock_suggestions", saran_id)
    return r
