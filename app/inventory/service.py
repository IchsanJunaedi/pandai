"""Stok. Tersedia = fisik - ditahan. Baris stok selalu dikunci (FOR UPDATE), urut product_id
supaya dua transaksi tidak saling mengunci (deadlock)."""
from datetime import timedelta
from decimal import Decimal

from app.audit import catat
from app.config import aturan_toko
from app.format import angka
from app.galat import Galat, tidak_ada
from app.penyelamat import permintaan, sisa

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
    """Pelanggan yang menunggu barang ini langsung dikabari."""
    _kunci(conn, product_id)
    _gerak(conn, product_id, jenis, jumlah, user_id, *ref, catatan)
    if jenis == "masuk":
        sisa.berhenti_karena_masuk(conn, product_id)
    baru = conn.execute("UPDATE stocks SET jumlah_fisik = jumlah_fisik + %s WHERE product_id=%s RETURNING *",
                        (jumlah, product_id)).fetchone()
    return {**baru, "pelanggan_dikabari": permintaan.kabari(conn, product_id)}


def catat_masuk(conn, user_id: int, product_id: int, jumlah: Decimal, jenis="masuk", catatan=None) -> dict:
    """Barang masuk yang dicatat admin, dari dashboard atau lewat chat owner, beserta riwayatnya."""
    baru = barang_masuk(conn, user_id, product_id, jumlah, jenis, catatan)
    catat(conn, f"user:{user_id}", "stok_masuk", "stocks", product_id, {"jumlah_fisik": baru["jumlah_fisik"] - jumlah},
          {"jumlah_fisik": baru["jumlah_fisik"], "jenis": jenis, "jumlah": jumlah, "catatan": catatan})
    return baru


def opname(conn, user_id: int, product_id: int, jumlah_hitung: Decimal, alasan: str) -> dict:
    s = _kunci(conn, product_id)
    if jumlah_hitung < s["jumlah_ditahan"]:
        raise Galat("di_bawah_stok_ditahan",
                    f"Hitungan lebih kecil dari stok yang ditahan order ({angka(s['jumlah_ditahan'])}). "
                    "Batalkan atau ubah order terkait dulu.")
    _gerak(conn, product_id, "koreksi", jumlah_hitung - s["jumlah_fisik"], user_id, catatan=alasan)
    catat(conn, f"user:{user_id}", "opname", "stocks", product_id,
          {"jumlah_fisik": s["jumlah_fisik"]}, {"jumlah_fisik": jumlah_hitung, "alasan": alasan})
    baru = conn.execute("UPDATE stocks SET jumlah_fisik=%s WHERE product_id=%s RETURNING *",
                        (jumlah_hitung, product_id)).fetchone()
    return {**baru, "pelanggan_dikabari": permintaan.kabari(conn, product_id)}


# Laju jual = barang yang keluar karena order. Barang pengganti dan koreksi hitungan tidak ikut, karena bukan permintaan.
PERLU_RESTOK = """
WITH awal AS (
  SELECT least(%(data_hari)s, current_date - min(created_at)::date + 1) AS hari FROM stock_movements
  WHERE jenis='keluar' AND ref_type='order'),
jual AS (
  SELECT product_id, -sum(jumlah) AS terjual FROM stock_movements, awal
  WHERE jenis='keluar' AND ref_type='order' AND created_at >= current_date - (hari - 1) AND hari >= %(minimal_hari)s
  GROUP BY product_id HAVING count(DISTINCT ref_id) >= %(minimal_penjualan)s),
barang AS (
  SELECT p.id AS product_id, p.nama, p.merek, s.stok_minimum, s.jumlah_fisik - s.jumlah_ditahan AS tersedia, j.terjual,
    CASE WHEN j.terjual IS NOT NULL THEN hari END AS hari_data
  FROM stocks s JOIN products p ON p.id=s.product_id CROSS JOIN awal LEFT JOIN jual j ON j.product_id=p.id WHERE p.aktif)
SELECT product_id, nama, merek, terjual, hari_data, floor(tersedia * hari_data / terjual)::int AS sisa_hari,
  ceil(round(coalesce(terjual * %(cukup_hari)s / hari_data, stok_minimum), 3) + stok_minimum - tersedia) AS jumlah_saran
FROM barang WHERE tersedia < stok_minimum OR tersedia * hari_data < terjual * %(ingatkan_hari)s
ORDER BY sisa_hari NULLS LAST, nama, product_id"""


def buat_saran_restok(conn) -> list[dict]:
    """Draf saran untuk barang yang di bawah batas minimal atau diperkirakan segera habis menurut penjualannya. Tanpa data
    penjualan yang cukup, sarannya mengisi sampai 2x batas minimal. Mengembalikan saran yang baru, paling mendesak dulu.
    Yang baru diputuskan tidak dibuat lagi: yang disetujui menunggu barangnya masuk, yang ditolak menunggu jeda."""
    perlu = conn.execute(PERLU_RESTOK, aturan_toko()["restok"]).fetchall()
    # Draf kemarin disesuaikan dengan keadaan hari ini, atau dihapus kalau stoknya sudah cukup.
    conn.execute("DELETE FROM restock_suggestions WHERE status='draf' AND NOT product_id = ANY(%s)",
                 ([b["product_id"] for b in perlu],))
    baru = []
    for b in perlu:
        if conn.execute("UPDATE restock_suggestions SET jumlah_saran=%(jumlah_saran)s, terjual=%(terjual)s, hari_data=%(hari_data)s, "
                        "sisa_hari=%(sisa_hari)s WHERE status='draf' AND product_id=%(product_id)s", b).rowcount:
            continue
        r = conn.execute(
            "INSERT INTO restock_suggestions (product_id, jumlah_saran, terjual, hari_data, sisa_hari) "
            "SELECT %(product_id)s, %(jumlah_saran)s, %(terjual)s, %(hari_data)s, %(sisa_hari)s "
            "WHERE NOT EXISTS (SELECT 1 FROM restock_suggestions r WHERE r.product_id=%(product_id)s AND r.status <> 'draf' "
            "  AND r.diputuskan_pada > now() - %(jeda)s AND (r.status='ditolak' OR NOT EXISTS ("
            "    SELECT 1 FROM stock_movements m WHERE m.product_id=r.product_id AND m.jenis='masuk' "
            "    AND m.created_at >= r.diputuskan_pada))) "
            "ON CONFLICT (product_id) WHERE status='draf' DO NOTHING RETURNING *",
            {**b, "jeda": timedelta(days=aturan_toko()["waktu"]["jeda_restok_hari"])}).fetchone()
        if r:
            baru.append({**r, "nama": b["nama"], "merek": b["merek"]})
    return baru


def putuskan_restok(conn, user_id: int, saran_id: int, status: str) -> dict:
    """Hanya mencatat keputusan. Sistem tidak pernah memesan ke supplier sendiri."""
    r = conn.execute("UPDATE restock_suggestions SET status=%s, diputuskan_oleh=%s, diputuskan_pada=now() "
                     "WHERE id=%s AND status='draf' RETURNING *", (status, user_id, saran_id)).fetchone()
    if not r:
        raise Galat("bukan_draf", "Saran tidak ditemukan atau sudah diputuskan.")
    catat(conn, f"user:{user_id}", f"restok_{status}", "restock_suggestions", saran_id)
    return r
