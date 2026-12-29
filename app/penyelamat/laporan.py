"""Berapa rupiah yang hampir hilang dan berapa yang jadi terjual. Semua dihitung SQL dari catatan, dan selalu perkiraan: yang dicari
memakai harga toko saat dicatat, sedangkan barang yang belum dijual tidak diberi harga karangan."""
from datetime import date, timedelta

from app.config import aturan_toko
from app.format import rupiah

RENTANG = "BETWEEN %(dari)s::date AND %(sampai)s::date"
DICARI = f"FROM permintaan WHERE created_at::date {RENTANG} AND status NOT IN ('diabaikan','tidak_jadi')"

# Yang dihitung hanya pesanan yang sudah disetujui admin, tidak batal, dan uangnya tidak dikembalikan.
SAH = (f"o.disetujui_pada::date {RENTANG} AND o.status <> 'batal' "
       "AND NOT EXISTS (SELECT 1 FROM payments b WHERE b.order_id=o.id AND b.status='refund')")

# Dari orang yang menunggu, untuk barang yang ditunggunya, dalam beberapa hari setelah dikabari. Dihitung per baris pesanan, jadi
# orang yang dua kali menunggu barang yang sama tidak membuat pesanannya terhitung dua kali.
JADI_BELI = f"""
SELECT count(DISTINCT o.id) AS pesanan, coalesce(sum(round(i.jumlah * i.harga_satuan)),0)::bigint AS nilai
FROM orders o JOIN order_items i ON i.order_id=o.id WHERE {SAH} AND i.sisa_id IS NULL AND EXISTS (
  SELECT 1 FROM permintaan m WHERE m.customer_id=o.customer_id AND m.product_id=i.product_id AND m.status='dikabari'
  AND o.created_at BETWEEN m.dikabari_pada AND m.dikabari_pada + %(jeda)s)"""

SISA = f"""
SELECT count(DISTINCT o.id) AS pesanan, coalesce(sum(round(i.jumlah * i.harga_satuan)),0)::bigint AS nilai
FROM orders o JOIN order_items i ON i.order_id=o.id WHERE {SAH} AND i.sisa_id IS NOT NULL"""


def hitung(conn, dari: date, sampai: date) -> dict:
    p = {"dari": dari, "sampai": sampai, "jeda": timedelta(days=aturan_toko()["penyelamat"]["hitung_beli_hari"])}

    def satu(q):
        return conn.execute(q, p).fetchone()
    beli, sisa = satu(JADI_BELI), satu(SISA)
    return {
        "dari": dari, "sampai": sampai,
        "dicari": satu("SELECT count(DISTINCT customer_id) AS orang, count(DISTINCT kunci) AS barang, "
                       "coalesce(sum(round(jumlah * harga)),0)::bigint AS nilai, "
                       f"count(DISTINCT kunci) FILTER (WHERE harga IS NULL) AS tanpa_harga {DICARI}"),
        "jadi_beli": beli, "sisa": sisa, "diselamatkan": beli["nilai"] + sisa["nilai"],
        "paling_dicari": conn.execute(f"SELECT min(barang) AS barang, count(DISTINCT customer_id) AS orang {DICARI} GROUP BY kunci "
                                      "ORDER BY orang DESC, sum(jumlah * harga) DESC NULLS LAST, barang LIMIT 3", p).fetchall()}


def teks(r: dict) -> str | None:
    """Laporan mingguan untuk WhatsApp admin. None kalau minggu itu tidak ada apa-apa, supaya tidak mengirim laporan kosong."""
    d = r["dicari"]
    if not d["orang"] and not r["diselamatkan"]:
        return None
    baris = [f"Laporan minggu {r['dari']:%d-%m} sampai {r['sampai']:%d-%m-%Y}"]
    if d["orang"]:
        nilai = f", kira-kira {rupiah(d['nilai'])}" if d["nilai"] else ""
        tanpa = f" ({d['tanpa_harga']} barang belum dijual, jadi belum ada harganya)" if d["tanpa_harga"] else ""
        baris += [f"{d['orang']} orang mencari barang yang tidak ada{nilai}{tanpa}.",
                  "Paling dicari: " + ", ".join(f"{b['barang']} ({b['orang']} orang)" for b in r["paling_dicari"]) + "."]
    baris += [f"Jadi dibeli setelah dikabari: {rupiah(r['jadi_beli']['nilai'])}.",
              f"Barang sisa terjual: {rupiah(r['sisa']['nilai'])}."]
    return "\n".join(baris)
