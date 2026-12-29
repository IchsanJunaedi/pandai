"""Barang yang dicari customer tetapi tidak dijual atau stoknya kurang. Yang dihitung orangnya, bukan pesannya, dan hanya yang
menyebut jumlah serta mau dikabari. Memutuskan menyediakan barangnya atau tidak tetap pekerjaan admin."""
import re
from datetime import timedelta
from decimal import Decimal

from app.audit import catat
from app.config import aturan_toko
from app.format import angka, bulat, rupiah
from app.galat import Galat, tidak_ada
from app.whatsapp import notifikasi

ABAIKAN = {"dan", "yang", "untuk", "buat", "merek", "merk", "ukuran", "warna", "ada", "beli", "cari"}
SATUAN_BOLEH_PECAHAN = {"kg", "m3", "m2", "meter"}


def _kata(barang: str) -> set[str]:
    return set(re.findall(r"[a-z0-9]+", barang.lower())) - ABAIKAN


def _kunci(product_id: int | None, barang: str) -> str:
    return f"produk:{product_id}" if product_id else " ".join(sorted(_kata(barang)))


def _nama(p: dict) -> str:
    return f"{p['nama']} ({p['merek']})"


def _produk(conn, product_id: int) -> dict:
    p = conn.execute("SELECT p.*, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p JOIN stocks s ON s.product_id=p.id "
                     "WHERE p.id=%s AND p.aktif", (product_id,)).fetchone()
    if not p:
        raise tidak_ada("Produk")
    return p


def _yang_dijual(conn, barang: str) -> list[dict]:
    """Produk toko yang memuat semua kata di nama itu, supaya barang yang sebenarnya ada tidak tercatat sebagai tidak dijual."""
    kata = _kata(barang)
    return [p for p in conn.execute("SELECT id AS product_id, nama, merek, kategori FROM products WHERE aktif ORDER BY id")
            if kata <= _kata(f"{p['nama']} {p['merek']} {p['kategori']}")][:4]


def catat_baru(conn, customer_id: int, barang: str, product_id: int | None, jumlah: Decimal, satuan: str) -> dict:
    harga = None
    if product_id:
        p = _produk(conn, product_id)
        if p["tersedia"] >= jumlah:
            raise Galat("stok_cukup", f"Stok {_nama(p)} tersedia {angka(p['tersedia'])} {p['satuan']}, jadi bisa langsung dipesan.")
        barang, satuan, harga = _nama(p), p["satuan"], p["harga"]
    else:
        barang = " ".join(barang.split())
        if not _kata(barang):
            raise Galat("barang_tidak_jelas", "Tulis nama barangnya.", 422)
        if ada := _yang_dijual(conn, barang):
            raise Galat("ada_di_toko", "Toko menjual " + ", ".join(f"{_nama(p)} [product_id {p['product_id']}]" for p in ada) +
                        ". Pastikan yang mana, lalu cek stoknya.")
    if satuan not in SATUAN_BOLEH_PECAHAN and jumlah != jumlah.to_integral_value():
        raise Galat("jumlah_tidak_valid", f"Jumlahnya harus {satuan} utuh.", 422)
    kunci, maks = _kunci(product_id, barang), aturan_toko()["penyelamat"]["maks_per_orang"]
    conn.execute("SELECT 1 FROM customers WHERE id=%s FOR UPDATE", (customer_id,))  # supaya batasnya tidak terlewati bersamaan
    lain = conn.execute("SELECT count(*) n FROM permintaan WHERE customer_id=%s AND status='menunggu' AND kunci<>%s",
                        (customer_id, kunci)).fetchone()["n"]
    if lain >= maks:
        raise Galat("terlalu_banyak", f"Sudah ada {lain} barang yang ditunggu customer ini. Untuk tambahan, teruskan ke admin.")
    return conn.execute(
        "INSERT INTO permintaan (customer_id, product_id, barang, kunci, jumlah, satuan, harga) VALUES (%s,%s,%s,%s,%s,%s,%s) "
        "ON CONFLICT (customer_id, kunci) WHERE status='menunggu' DO UPDATE SET jumlah=excluded.jumlah, satuan=excluded.satuan, "
        "harga=excluded.harga, diubah_pada=now() RETURNING *",
        (customer_id, product_id, barang, kunci, jumlah, satuan, harga)).fetchone()


def tidak_jadi(conn, customer_id: int, barang: str, product_id: int | None) -> dict:
    """Customer tidak mau menunggu lagi. Kalau yang ditunggu hanya satu, nama yang ditulis sedikit berbeda pun tetap kena."""
    semua = conn.execute("SELECT id, kunci FROM permintaan WHERE customer_id=%s AND status='menunggu' ORDER BY id FOR UPDATE",
                         (customer_id,)).fetchall()
    cocok = [m for m in semua if m["kunci"] == _kunci(product_id, barang)] or (semua if len(semua) == 1 else [])
    if not cocok:
        raise Galat("tidak_ditemukan", "Barang itu tidak ada di daftar tunggu customer ini.")
    return conn.execute("UPDATE permintaan SET status='tidak_jadi', diubah_pada=now() WHERE id=%s RETURNING *",
                        (cocok[0]["id"],)).fetchone()


def ditunggu(conn, customer_id: int) -> list[dict]:
    return [{"barang": m["barang"], "jumlah": f"{angka(m['jumlah'])} {m['satuan']}"} | (
        {"product_id": m["product_id"]} if m["product_id"] else {}) for m in conn.execute(
        "SELECT * FROM permintaan WHERE customer_id=%s AND status='menunggu' ORDER BY id", (customer_id,))]


def kabari(conn, product_id: int) -> int:
    """Kabari yang menunggu, yang lebih dulu meminta didahulukan, selama stoknya masih cukup untuk mereka. Stok tidak ditahan,
    jadi yang tidak membalas tidak merugikan siapa pun; besok paginya giliran yang berikutnya."""
    p = conn.execute("SELECT p.*, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p JOIN stocks s ON s.product_id=p.id "
                     "WHERE p.id=%s AND p.aktif", (product_id,)).fetchone()
    if not p:
        return 0
    sisa, jumlah = p["tersedia"], 0
    for m in conn.execute("SELECT * FROM permintaan WHERE product_id=%s AND status='menunggu' ORDER BY created_at, id FOR UPDATE",
                          (product_id,)).fetchall():
        if m["jumlah"] > sisa:
            continue
        sisa, jumlah = sisa - m["jumlah"], jumlah + 1
        conn.execute("UPDATE permintaan SET status='dikabari', dikabari_pada=now(), diubah_pada=now() WHERE id=%s", (m["id"],))
        notifikasi.ke_customer(
            conn, m["customer_id"], "barang_ada",
            f"Kak, {_nama(p)} yang Kakak tunggu sudah ada. Harganya {rupiah(p['harga'])} per {p['satuan']}.\n\n"
            f"Masih butuh {angka(m['jumlah'])} {p['satuan']}? Balas saja di sini. Barangnya belum disisihkan, jadi bisa keduluan "
            "yang lain.", ("permintaan", m["id"]))
    return jumlah


def kabari_semua(conn) -> int:
    """Untuk stok yang kembali tersedia tanpa barang masuk, misalnya pesanan lain yang batal."""
    return sum(kabari(conn, r["product_id"]) for r in conn.execute(
        "SELECT DISTINCT product_id FROM permintaan WHERE status='menunggu' AND product_id IS NOT NULL ORDER BY 1").fetchall())


def bersihkan(conn) -> int:
    hari = aturan_toko()["penyelamat"]["masa_tunggu_hari"]
    return conn.execute("UPDATE permintaan SET status='kedaluwarsa', diubah_pada=now() WHERE status='menunggu' AND diubah_pada < now() - %s",
                        (timedelta(days=hari),)).rowcount


# --- Admin ---

def _menunggu(conn, id: int) -> dict:
    m = conn.execute("SELECT * FROM permintaan WHERE id=%s AND status='menunggu' FOR UPDATE", (id,)).fetchone()
    if not m:
        raise Galat("tidak_menunggu", "Permintaan ini tidak ditemukan atau sudah selesai.")
    return m


def tutup(conn, user_id: int, id: int) -> dict:
    """Admin memutuskan barangnya tidak disediakan. Semua yang menunggu barang itu dikabari supaya tidak menunggu percuma."""
    m = _menunggu(conn, id)
    semua = conn.execute("UPDATE permintaan SET status='tidak_disediakan', diubah_pada=now() WHERE kunci=%s AND status='menunggu' "
                         "RETURNING id, customer_id, barang", (m["kunci"],)).fetchall()
    for x in sorted(semua, key=lambda x: x["id"]):
        notifikasi.ke_customer(conn, x["customer_id"], "barang_tidak_disediakan",
                               f"Kak, {x['barang']} yang Kakak cari belum bisa kami sediakan. Maaf ya. Kalau butuh yang lain, "
                               "tulis saja di sini.", ("permintaan", x["id"]))
    catat(conn, f"user:{user_id}", "tutup_permintaan", "permintaan", id, None, {"orang": len(semua)})
    return {"dikabari": len(semua)}


def abaikan(conn, user_id: int, id: int) -> dict:
    """Satu orang yang tidak serius dikeluarkan dari hitungan. Orangnya tidak dikabari."""
    m = _menunggu(conn, id)
    conn.execute("UPDATE permintaan SET status='diabaikan', diubah_pada=now() WHERE id=%s", (id,))
    catat(conn, f"user:{user_id}", "abaikan_permintaan", "permintaan", id, None,
          {"jumlah": f"{angka(m['jumlah'])} {m['satuan']}"})
    return {"dikabari": 0}


def hubungkan(conn, user_id: int, id: int, product_id: int) -> dict:
    """Barang yang dulu tidak dijual sekarang sudah ada di daftar produk. Kalau stoknya sudah ada, yang menunggu langsung dikabari."""
    m, p = _menunggu(conn, id), _produk(conn, product_id)
    if m["product_id"]:
        raise Galat("sudah_terhubung", "Permintaan ini sudah terhubung ke barang di toko.")
    kunci = _kunci(product_id, "")
    # Orang yang ternyata juga sudah menunggu produk itu cukup dihitung sekali.
    conn.execute("UPDATE permintaan m SET status='diabaikan', diubah_pada=now() WHERE kunci=%s AND status='menunggu' AND EXISTS ("
                 "SELECT 1 FROM permintaan x WHERE x.customer_id=m.customer_id AND x.kunci=%s AND x.status='menunggu')",
                 (m["kunci"], kunci))
    conn.execute("UPDATE permintaan SET product_id=%s, barang=%s, kunci=%s, satuan=%s, harga=%s, diubah_pada=now() "
                 "WHERE kunci=%s AND status='menunggu'", (product_id, _nama(p), kunci, p["satuan"], p["harga"], m["kunci"]))
    n = kabari(conn, product_id)
    catat(conn, f"user:{user_id}", "hubungkan_permintaan", "permintaan", id, {"barang": m["barang"]},
          {"barang": _nama(p), "dikabari": n})
    return {"dikabari": n}


def daftar(conn) -> list[dict]:
    """Yang masih menunggu, satu baris per barang, lengkap dengan orangnya. Yang paling banyak dicari di atas."""
    kelompok: dict[str, dict] = {}
    for m in conn.execute(
            "SELECT m.*, c.nama, c.nomor_wa, s.jumlah_fisik - s.jumlah_ditahan AS tersedia, "
            "(SELECT count(*) FROM orders o WHERE o.customer_id=c.id AND o.status='selesai') AS belanja "
            "FROM permintaan m JOIN customers c ON c.id=m.customer_id LEFT JOIN stocks s ON s.product_id=m.product_id "
            "WHERE m.status='menunggu' ORDER BY m.created_at, m.id"):
        g = kelompok.setdefault(m["kunci"], {"id": m["id"], "barang": m["barang"], "product_id": m["product_id"],
                                             "tersedia": m["tersedia"], "satuan": m["satuan"], "jumlah": Decimal(0),
                                             "nilai": 0 if m["harga"] else None, "orang": []})
        if g["satuan"] == m["satuan"] and g["jumlah"] is not None:
            g["jumlah"] += m["jumlah"]
        else:  # "2 buah" dan "1 set" tidak bisa dijumlahkan
            g["satuan"] = g["jumlah"] = None
        if m["harga"]:
            g["nilai"] = (g["nilai"] or 0) + bulat(m["jumlah"] * m["harga"])
        g["orang"].append({k: m[k] for k in ("id", "created_at", "customer_id", "nama", "nomor_wa", "jumlah", "satuan", "belanja")})
    return sorted(kelompok.values(), key=lambda g: (-len(g["orang"]), -(g["nilai"] or 0), g["id"]))


def teks_hari_ini(conn) -> str:
    """Tambahan di rekap malam, supaya admin tahu barang apa yang dicari hari itu tanpa membuka dashboard."""
    baris = conn.execute("SELECT barang, count(*) AS orang FROM permintaan WHERE created_at >= current_date "
                         "AND status NOT IN ('diabaikan','tidak_jadi') GROUP BY barang ORDER BY orang DESC, barang").fetchall()
    if not baris:
        return ""
    lebih = f", dan {len(baris) - 5} barang lain" if len(baris) > 5 else ""
    return "\nDicari tapi tidak ada: " + ", ".join(f"{b['barang']} ({b['orang']} orang)" for b in baris[:5]) + lebih
