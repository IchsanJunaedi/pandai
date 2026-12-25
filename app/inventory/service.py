"""Stok. Tersedia = fisik - ditahan. Baris stok selalu dikunci (FOR UPDATE), urut product_id
supaya dua transaksi tidak saling mengunci (deadlock)."""
from decimal import Decimal

from app.audit import catat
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
    """Draf saran untuk produk yang tersedianya di bawah minimum. Saran: isi sampai 2x minimum."""
    return conn.execute(
        "INSERT INTO restock_suggestions (product_id, jumlah_saran) "
        "SELECT product_id, 2*stok_minimum - (jumlah_fisik - jumlah_ditahan) FROM stocks "
        "JOIN products p ON p.id = product_id "
        "WHERE p.aktif AND jumlah_fisik - jumlah_ditahan < stok_minimum "
        "ON CONFLICT (product_id) WHERE status='draf' DO NOTHING RETURNING *").fetchall()


def putuskan_restok(conn, user_id: int, saran_id: int, status: str) -> dict:
    """Hanya mencatat keputusan. Sistem tidak pernah memesan ke supplier sendiri."""
    r = conn.execute("UPDATE restock_suggestions SET status=%s, diputuskan_oleh=%s "
                     "WHERE id=%s AND status='draf' RETURNING *", (status, user_id, saran_id)).fetchone()
    if not r:
        raise Galat("bukan_draf", "Saran tidak ditemukan atau sudah diputuskan.")
    catat(conn, f"user:{user_id}", f"restok_{status}", "restock_suggestions", saran_id)
    return r
