"""Pesanan yang tidak jadi. Customer yang diam ditanya satu kali, dan alasannya dicatat memakai tulisannya sendiri. Di sini tidak
ada diskon sama sekali, jadi berpura-pura batal tidak menguntungkan siapa pun."""
from datetime import datetime, timedelta

from app.audit import catat as catat_audit
from app.config import aturan_toko
from app.format import angka, rupiah
from app.galat import Galat
from app.orders.nota import daftar_item
from app.whatsapp import notifikasi

ALASAN = {"ongkir": "ongkir", "harga": "harga", "beli_lain": "beli di tempat lain", "belum_butuh": "belum butuh",
          "terlalu_lama": "terlalu lama", "salah_pesan": "salah pesan", "lain": "alasan lain", "belum_disebut": "tidak bilang alasannya",
          "tidak_menjawab": "tidak menjawab"}

# Customer sudah punya pesanan yang lebih baru, jadi yang lama bukan jualan yang hilang.
GANTI_PESANAN = "EXISTS (SELECT 1 FROM orders x WHERE x.customer_id=orders.customer_id AND x.id > orders.id AND x.status <> 'batal')"

# Draf yang sudah lama tidak dibalas dan masih bisa dipenuhi dengan harga yang sama. Menanyakan pesanan yang barangnya sudah habis
# hanya akan mengecewakan. Satu orang juga tidak ditanya terus-menerus, walaupun pesanannya beberapa.
PERLU_DITANYA = f"""status='draf' AND ditanya_jadi_pada IS NULL AND ringkasan_dikirim_pada BETWEEN now() - %s AND now() - %s
  AND coalesce(tanya_batal_pada, '-infinity') < ringkasan_dikirim_pada AND NOT {GANTI_PESANAN}
  AND NOT EXISTS (SELECT 1 FROM chat_messages m WHERE m.customer_id=orders.customer_id AND m.arah='masuk' AND m.created_at > now() - %s)
  AND NOT EXISTS (SELECT 1 FROM orders x WHERE x.customer_id=orders.customer_id AND x.ditanya_jadi_pada > now() - %s)
  AND NOT EXISTS (SELECT 1 FROM order_items i JOIN products p ON p.id=i.product_id JOIN stocks s ON s.product_id=p.id
    WHERE i.order_id=orders.id AND (NOT p.aktif OR i.jumlah > s.jumlah_fisik - s.jumlah_ditahan
      OR (p.harga <> i.harga_satuan AND NOT i.harga_khusus)))"""


def syarat_ditanya() -> tuple[str, tuple]:
    w, p = aturan_toko()["waktu"], aturan_toko()["penyelamat"]
    tunggu = timedelta(hours=p["tanya_jadi_jam"])
    # Setelah ditanya, customer masih punya waktu paling sedikit sehari sebelum drafnya kedaluwarsa.
    return PERLU_DITANYA, (timedelta(days=w["masa_draf_hari"] - 1), tunggu, tunggu, timedelta(days=p["jeda_tanya_hari"]))


def _barang(conn, order_id: int) -> str:
    items = daftar_item(conn, order_id)
    i = items[0]
    lebih = f" dan {len(items) - 1} barang lain" if len(items) > 1 else ""
    return f"{i['nama']} ({i['merek']}) {angka(i['jumlah'])} {i['satuan']}{lebih}"


def tanya(conn, o: dict) -> None:
    conn.execute("UPDATE orders SET ditanya_jadi_pada=now() WHERE id=%s", (o["id"],))
    total = f"total {rupiah(o['total'])}" if o["ongkir_diisi"] else f"{rupiah(o['total'])} belum termasuk ongkir"
    notifikasi.ke_customer(
        conn, o["customer_id"], "tanya_jadi",
        f"Kak, pesanan #{o['id']} masih mau dilanjut? {_barang(conn, o['id'])}, {total}.\n\n"
        f"Kalau jadi, balas SETUJU #{o['id']}. Kalau tidak jadi, boleh kasih tahu kenapa? Biar kami tahu yang perlu diperbaiki.",
        ("order", o["id"]))


def ditanyakan(conn, customer_id: int, sebelum: datetime) -> list[int]:
    """Draf yang sudah ditanyakan jadi atau tidaknya dan belum diputuskan customer."""
    return [r["id"] for r in conn.execute(
        "SELECT id FROM orders WHERE customer_id=%s AND status='draf' AND ditanya_jadi_pada < %s ORDER BY id", (customer_id, sebelum))]


def disimpan_sampai(conn, order_id: int) -> str | None:
    """Tanggal terakhir draf masih bisa disetujui. None kalau bukan draf. Draf lama dibersihkan jam 8 pagi, jadi yang habis sebelum
    jam itu hanya berlaku sampai hari sebelumnya."""
    r = conn.execute("SELECT to_char(coalesce(ringkasan_dikirim_pada, created_at) + %s - interval '8 hours', 'DD-MM-YYYY') AS sampai FROM orders "
                     "WHERE id=%s AND status='draf'", (timedelta(days=aturan_toko()["waktu"]["masa_draf_hari"]), order_id)).fetchone()
    return r and r["sampai"]


def tanpa_alasan(conn, customer_id: int) -> list[int]:
    """Pesanan yang baru dibatalkan customer dan alasannya belum disebut."""
    return [r["order_id"] for r in conn.execute(
        "SELECT l.order_id FROM pesanan_lepas l JOIN orders o ON o.id=l.order_id WHERE o.customer_id=%s AND o.status='batal' "
        "AND l.alasan='belum_disebut' AND l.pada > now() - interval '24 hours' ORDER BY l.id", (customer_id,))]


def catat(conn, order_id: int, alasan: str, kata: str | None = None) -> None:
    """Alasan yang sudah disebut customer tidak tertimpa oleh "tidak menjawab" atau "belum disebut"."""
    conn.execute(
        "INSERT INTO pesanan_lepas (order_id, alasan, kata) VALUES (%s,%s,%s) ON CONFLICT (order_id) DO UPDATE SET pada=now(), "
        "alasan=CASE WHEN excluded.alasan IN ('belum_disebut','tidak_menjawab') THEN pesanan_lepas.alasan ELSE excluded.alasan END, "
        "kata=coalesce(excluded.kata, pesanan_lepas.kata)", (order_id, alasan, kata and kata.strip()[:300]))


def catat_alasan(conn, customer_id: int, order_id: int, alasan: str, kata: str) -> bool:
    """Hanya untuk pesanan miliknya yang belum diproses, atau yang tadi dibatalkannya sendiri."""
    o = conn.execute(
        "SELECT o.status, l.id AS lepas FROM orders o LEFT JOIN pesanan_lepas l ON l.order_id=o.id AND l.pada > now() - interval '3 days' "
        "WHERE o.id=%s AND o.customer_id=%s", (order_id, customer_id)).fetchone()
    if not o or not (o["status"] in ("draf", "menunggu_admin", "menunggu_bayar") or (o["status"] == "batal" and o["lepas"])):
        return False
    catat(conn, order_id, alasan, kata)
    return True


def kedaluwarsa(conn, order_id: int) -> None:
    """Draf yang ringkasannya sudah dikirim tetapi tidak pernah dibalas."""
    if conn.execute(f"SELECT 1 FROM orders WHERE id=%s AND ringkasan_dikirim_pada IS NOT NULL AND NOT {GANTI_PESANAN}",
                    (order_id,)).fetchone():
        catat(conn, order_id, "tidak_menjawab")


# --- Admin ---

def daftar(conn, hari: int) -> list[dict]:
    baris = conn.execute(
        "SELECT l.id, l.pada, l.order_id, l.alasan, l.kata, o.total, o.customer_id, c.nama, c.nomor_wa, "
        "(SELECT count(*) FROM orders x WHERE x.customer_id=c.id AND x.status='selesai') AS belanja, "
        "(SELECT count(*) FROM pesanan_lepas y JOIN orders x ON x.id=y.order_id WHERE x.customer_id=c.id AND x.status='batal') AS lepas "
        "FROM pesanan_lepas l JOIN orders o ON o.id=l.order_id JOIN customers c ON c.id=o.customer_id "
        "WHERE o.status='batal' AND l.dihitung AND l.pada::date > current_date - %s ORDER BY l.pada DESC, l.id DESC LIMIT 100",
        (hari,)).fetchall()
    return [{**b, "barang": _barang(conn, b["order_id"])} for b in baris]


def abaikan(conn, user_id: int, id: int) -> None:
    """Keluarkan dari hitungan, misalnya karena iseng. Customernya tidak dikabari."""
    r = conn.execute("UPDATE pesanan_lepas SET dihitung=false WHERE id=%s AND dihitung RETURNING order_id", (id,)).fetchone()
    if not r:
        raise Galat("tidak_ditemukan", "Pesanan ini tidak ditemukan atau sudah dikeluarkan dari hitungan.")
    catat_audit(conn, f"user:{user_id}", "abaikan_lepas", "orders", r["order_id"])


def teks_alasan(alasan: list[dict]) -> str:
    return ", ".join(f"{ALASAN[a['alasan']]} {a['pesanan']}" for a in alasan)
