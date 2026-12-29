"""Barang sisa. Admin memilih barangnya dan harga terendahnya; kode yang menentukan kapan harga itu berlaku. Tidak ada tawar-menawar
dan tidak ada daftar barang sisa untuk customer: harganya hanya muncul kalau jumlah yang dibutuhkan pas dengan sisanya."""
from datetime import timedelta
from decimal import Decimal

from app.audit import catat
from app.config import aturan_toko
from app.format import angka, bulat, rupiah
from app.galat import Galat, tidak_ada


def pas(jumlah, tersedia) -> bool:
    """Cukup untuk customer, dan menghabiskan sebagian besar sisanya. Mengambil sedikit tidak membuat barangnya habis."""
    return 0 < jumlah <= tersedia and jumlah >= tersedia * Decimal(str(aturan_toko()["penyelamat"]["sisa_minimal"]))


def pasang(conn, items: list[dict]) -> list[dict]:
    """Pasang harga sisa ke barang yang jumlahnya pas. Tiap item berisi id, harga, tersedia, dan jumlah."""
    aktif = {r["product_id"]: r for r in conn.execute(
        "SELECT id, product_id, harga FROM barang_sisa WHERE berhenti_pada IS NULL AND product_id = ANY(%s)", ([i["id"] for i in items],))}
    for i in items:
        s = aktif.get(i["id"])
        if s and s["harga"] < i["harga"] and pas(i["jumlah"], i["tersedia"]):
            i |= {"harga_biasa": i["harga"], "harga": s["harga"], "harga_khusus": True, "sisa_id": s["id"]}
    return items


def tawaran(conn, nama: str, jumlah, kecuali: int | None = None, di_bawah: int | None = None) -> list[dict]:
    """Barang sisa bernama sama (jadi ukurannya sama, hanya merek atau motifnya beda) yang jumlahnya pas."""
    calon = conn.execute(
        "SELECT p.*, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM barang_sisa b JOIN products p ON p.id=b.product_id "
        "JOIN stocks s ON s.product_id=p.id WHERE b.berhenti_pada IS NULL AND p.aktif AND p.nama=%s AND p.id IS DISTINCT FROM %s "
        "ORDER BY b.harga, p.id", (nama, kecuali)).fetchall()
    jumlah = Decimal(str(jumlah))
    return [_tampil(i) for i in pasang(conn, [{**p, "jumlah": jumlah} for p in calon])
            if i.get("sisa_id") and (di_bawah is None or i["harga"] < di_bawah)][:2]


def _tampil(i: dict) -> dict:
    return {"product_id": i["id"], "nama": i["nama"], "merek": i["merek"], "spesifikasi": i["spesifikasi"],
            "jumlah": angka(i["jumlah"]), "satuan": i["satuan"], "harga_per_satuan": rupiah(i["harga"]),
            "harga_biasa": rupiah(i["harga_biasa"]), "subtotal": rupiah(bulat(i["jumlah"] * i["harga"]))}


# --- Admin ---

DAFTAR = ("SELECT b.id, b.created_at, b.product_id, p.nama, p.merek, p.satuan, p.harga AS harga_biasa, b.harga, "
          "s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM barang_sisa b JOIN products p ON p.id=b.product_id "
          "JOIN stocks s ON s.product_id=p.id WHERE b.berhenti_pada IS NULL ")


def daftar(conn) -> list[dict]:
    return conn.execute(DAFTAR + "ORDER BY p.nama, p.merek, b.id").fetchall()


def lama_tidak_laku(conn) -> list[dict]:
    """Barang yang ada stoknya tetapi tidak terjual dan tidak ditambah selama beberapa minggu. Uang yang tertahan paling besar di atas."""
    return conn.execute(
        "SELECT p.id AS product_id, p.nama, p.merek, p.satuan, p.harga AS harga_biasa, s.jumlah_fisik - s.jumlah_ditahan AS tersedia, "
        "round((s.jumlah_fisik - s.jumlah_ditahan) * p.harga)::bigint AS nilai, "
        "(SELECT max(m.created_at) FROM stock_movements m WHERE m.product_id=p.id AND m.jenis='keluar' AND m.ref_type='order') AS terakhir_laku "
        "FROM products p JOIN stocks s ON s.product_id=p.id WHERE p.aktif AND s.jumlah_fisik > s.jumlah_ditahan "
        "AND p.created_at < now() - %(lama)s AND NOT EXISTS (SELECT 1 FROM barang_sisa b WHERE b.product_id=p.id AND b.berhenti_pada IS NULL) "
        "AND NOT EXISTS (SELECT 1 FROM permintaan c WHERE c.product_id=p.id AND c.status='menunggu') "  # masih ada yang mencarinya
        "AND NOT EXISTS (SELECT 1 FROM stock_movements m WHERE m.product_id=p.id AND m.created_at >= now() - %(lama)s "
        "AND (m.jenis='masuk' OR (m.jenis='keluar' AND m.ref_type='order'))) ORDER BY nilai DESC, p.id LIMIT 20",
        {"lama": timedelta(days=aturan_toko()["penyelamat"]["lama_tidak_laku_hari"])}).fetchall()


def tawarkan(conn, user_id: int, product_id: int, harga: int) -> dict:
    """Harga lama dihentikan, bukan ditimpa, supaya draf yang memakai harga lama ketahuan dan riwayatnya tetap ada."""
    p = conn.execute("SELECT p.harga, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p JOIN stocks s ON s.product_id=p.id "
                     "WHERE p.id=%s AND p.aktif FOR UPDATE OF p", (product_id,)).fetchone()
    if not p:
        raise tidak_ada("Produk")
    if p["tersedia"] <= 0:
        raise Galat("stok_habis", "Stoknya kosong, jadi tidak ada yang bisa ditawarkan.")
    if harga >= p["harga"]:
        raise Galat("harga_terlalu_tinggi", f"Harga sisa harus di bawah harga biasa ({rupiah(p['harga'])}).", 422)
    lama = conn.execute("UPDATE barang_sisa SET berhenti_pada=now() WHERE product_id=%s AND berhenti_pada IS NULL RETURNING harga",
                        (product_id,)).fetchone()
    sid = conn.execute("INSERT INTO barang_sisa (product_id, harga, user_id) VALUES (%s,%s,%s) RETURNING id",
                       (product_id, harga, user_id)).fetchone()["id"]
    catat(conn, f"user:{user_id}", "tawarkan_sisa", "barang_sisa", sid, lama, {"harga": harga})
    return conn.execute(DAFTAR + "AND b.id=%s", (sid,)).fetchone()


def berhenti(conn, user_id: int, id: int) -> None:
    if not conn.execute("UPDATE barang_sisa SET berhenti_pada=now() WHERE id=%s AND berhenti_pada IS NULL", (id,)).rowcount:
        raise Galat("sudah_berhenti", "Barang ini tidak ditemukan atau sudah tidak ditawarkan.")
    catat(conn, f"user:{user_id}", "berhenti_sisa", "barang_sisa", id)


def berhenti_karena_masuk(conn, product_id: int) -> None:
    """Barangnya ditambah lagi, jadi bukan sisa. Tanpa ini, stok baru ikut terjual dengan harga sisa."""
    if r := conn.execute("UPDATE barang_sisa SET berhenti_pada=now() WHERE product_id=%s AND berhenti_pada IS NULL RETURNING id",
                         (product_id,)).fetchone():
        catat(conn, "sistem", "berhenti_sisa", "barang_sisa", r["id"], None, {"alasan": "ada barang masuk"})
