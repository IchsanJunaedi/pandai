"""Penggantian barang karena kesalahan toko. Semua keputusan di sini milik admin.

Order asal tetap 'selesai', jadi penjualan, pembayaran, dan bon tidak berubah. Alurnya:
buat (stok pengganti ditahan) -> jadwalkan -> supir berangkat dan kirim bukti -> terima bukti (stok dipotong).
Order selalu dikunci lebih dulu, baru penggantiannya, supaya urutan kunci sama dengan modul lain.
"""
from decimal import Decimal

from app.audit import catat
from app.delivery.service import _pengiriman_terakhir, _ubah, buat_tugas
from app.format import angka
from app.galat import Galat, tidak_ada
from app.inventory import service as stok
from app.orders.status import ambil, wajib_status
from app.whatsapp import notifikasi


def _ambil(conn, id: int, *status: str) -> tuple[dict, dict]:
    r = conn.execute("SELECT order_id FROM replacements WHERE id=%s", (id,)).fetchone()
    if not r:
        raise tidak_ada("Penggantian")
    o = ambil(conn, r["order_id"])
    r = conn.execute("SELECT * FROM replacements WHERE id=%s FOR UPDATE", (id,)).fetchone()
    if r["status"] not in (status or ("diproses",)):
        raise Galat("status_tidak_sesuai", f"Penggantian #{id} berstatus {r['status']}.")
    return o, r


def _kiriman(conn, r: dict) -> dict | None:
    """Kiriman terakhir milik penggantian ini, atau None kalau belum pernah dijadwalkan."""
    d = _pengiriman_terakhir(conn, r["order_id"])
    return d if d and d["replacement_id"] == r["id"] else None


def _satukan(items: list[dict], kunci) -> dict:
    hasil: dict = {}
    for i in items:
        hasil[kunci(i)] = hasil.get(kunci(i), Decimal(0)) + Decimal(str(i["jumlah"]))
    return hasil


def lihat(conn, r: dict) -> dict:
    return {**r, "items": daftar_item(conn, r["id"]), "pengiriman": conn.execute(
        "SELECT * FROM deliveries WHERE replacement_id=%s ORDER BY id", (r["id"],)).fetchall()}


def daftar_item(conn, id: int) -> list[dict]:
    return conn.execute(
        "SELECT i.product_id, p.nama, p.merek, p.satuan, i.jumlah, i.kembali_layak, i.kembali_rusak, oi.harga_satuan "
        "FROM replacement_items i JOIN products p ON p.id=i.product_id JOIN replacements r ON r.id=i.replacement_id "
        "JOIN order_items oi ON oi.order_id=r.order_id AND oi.product_id=i.product_id "
        "WHERE i.replacement_id=%s ORDER BY i.id",
        (id,)).fetchall()


def buat(conn, admin_id: int, order_id: int, items: list[dict], alasan: str, kesalahan_toko: bool) -> dict:
    """Barang pengganti sama dengan yang dipesan dan langsung ditahan dari stok tersedia."""
    o = ambil(conn, order_id)
    wajib_status(o, "selesai")
    if not kesalahan_toko:
        raise Galat("bukan_kesalahan_toko", "Penggantian barang hanya untuk kesalahan toko.")
    if conn.execute("SELECT 1 FROM payments WHERE order_id=%s AND status='refund'", (order_id,)).fetchone():
        raise Galat("sudah_refund", "Order ini sudah direfund, jadi tidak bisa diganti juga.")
    if conn.execute("SELECT 1 FROM replacements WHERE order_id=%s AND status='diproses'", (order_id,)).fetchone():
        raise Galat("penggantian_berjalan", "Masih ada penggantian yang berjalan untuk order ini.")
    dipesan = {i["product_id"]: i for i in conn.execute(
        "SELECT i.product_id, i.jumlah, p.nama, p.satuan FROM order_items i JOIN products p ON p.id=i.product_id "
        "WHERE i.order_id=%s", (order_id,))}
    r = conn.execute("INSERT INTO replacements (order_id, alasan, alamat, dibuat_oleh) VALUES (%s,%s,%s,%s) RETURNING *",
                     (order_id, alasan, o["alamat"], admin_id)).fetchone()
    for pid, jumlah in _satukan(items, lambda i: i["product_id"]).items():
        p = dipesan.get(pid)
        if not p:
            raise Galat("bukan_barang_order", f"Produk {pid} tidak ada di order #{order_id}.", 422)
        if jumlah > p["jumlah"]:
            raise Galat("melebihi_order", f"{p['nama']} di order ini hanya {angka(p['jumlah'])} {p['satuan']}.", 422)
        if p["satuan"] not in stok.SATUAN_BOLEH_PECAHAN and jumlah != jumlah.to_integral_value():
            raise Galat("jumlah_tidak_valid", f"{p['nama']} dihitung per {p['satuan']} utuh.", 422)
        conn.execute("INSERT INTO replacement_items (replacement_id, product_id, jumlah) VALUES (%s,%s,%s)",
                     (r["id"], pid, jumlah))
    stok.tahan(conn, r["id"], "penggantian")
    catat(conn, f"user:{admin_id}", "buat_penggantian", "replacements", r["id"], None,
          {"order_id": order_id, "alasan": alasan, "items": items})
    notifikasi.ke_customer(conn, o["customer_id"], "penggantian_disetujui",
                           f"Mohon maaf atas kendala di order #{order_id}. Admin menyetujui penggantian barang. "
                           "Jadwal kirimnya akan kami kabari.", ("penggantian", r["id"]))
    return lihat(conn, r)


def jadwalkan(conn, admin_id: int, id: int, hitung_fisik_sesuai: bool, supir_id: int, jadwal, alamat=None) -> dict:
    """Boleh dipanggil lagi sebelum supir berangkat, atau setelah kiriman gagal."""
    o, r = _ambil(conn, id)
    if not hitung_fisik_sesuai:
        raise Galat("hitung_fisik_beda", "Barang tidak boleh keluar. Lakukan stok opname dulu.")
    d = _kiriman(conn, r)
    if d and d["status"] not in ("dijadwalkan", "gagal"):
        raise Galat("status_tidak_sesuai", f"Kiriman penggantian ini berstatus {d['status']}.")
    alamat = alamat or r["alamat"]
    if not alamat:
        raise Galat("alamat_kosong", "Isi alamat, karena order asalnya tidak diantar.", 422)
    r = conn.execute("UPDATE replacements SET alamat=%s WHERE id=%s RETURNING *", (alamat, id)).fetchone()
    waktu = buat_tugas(conn, o["id"], supir_id, jadwal, alamat, id)
    catat(conn, f"user:{admin_id}", "jadwalkan_penggantian", "replacements", id, None,
          {"supir_id": supir_id, "jadwal": jadwal, "alamat": alamat})
    notifikasi.ke_customer(conn, o["customer_id"], "penggantian_dijadwalkan",
                           f"Barang pengganti order #{o['id']} dijadwalkan dikirim {waktu}.", ("penggantian", id))
    return lihat(conn, r)


def barang_kembali(conn, admin_id: int, id: int, items: list[dict]) -> dict:
    """Dicatat setelah barangnya benar-benar sampai di toko. Layak: masuk stok lagi. Rusak: hanya dicatat."""
    _, r = _ambil(conn, id, "diproses", "selesai")
    ada = {i["product_id"]: i for i in daftar_item(conn, id)}
    # Diurutkan per produk supaya urutan kunci stok sama dengan modul lain.
    for (pid, kondisi), jumlah in sorted(_satukan(items, lambda i: (i["product_id"], i["kondisi"])).items()):
        p = ada.get(pid)
        if not p:
            raise Galat("bukan_barang_order", f"Produk {pid} tidak ada di penggantian #{id}.", 422)
        if p["satuan"] not in stok.SATUAN_BOLEH_PECAHAN and jumlah != jumlah.to_integral_value():
            raise Galat("jumlah_tidak_valid", f"{p['nama']} dihitung per {p['satuan']} utuh.", 422)
        p[f"kembali_{kondisi}"] += jumlah
        if p["kembali_layak"] + p["kembali_rusak"] > p["jumlah"]:
            raise Galat("melebihi_penggantian", f"{p['nama']} yang diganti hanya {angka(p['jumlah'])} {p['satuan']}.", 422)
        conn.execute("UPDATE replacement_items SET kembali_layak=%s, kembali_rusak=%s "
                     "WHERE replacement_id=%s AND product_id=%s", (p["kembali_layak"], p["kembali_rusak"], id, pid))
        if kondisi == "layak":
            stok.barang_masuk(conn, admin_id, pid, jumlah, "retur", f"Kembali dari order #{r['order_id']}",
                              ("penggantian", id))
    catat(conn, f"user:{admin_id}", "barang_kembali", "replacements", id, None, {"items": items})
    return lihat(conn, r)


def terima_bukti(conn, admin_id: int, id: int) -> dict:
    o, r = _ambil(conn, id)
    d = _kiriman(conn, r)
    if not d or d["status"] != "bukti_masuk":
        raise Galat("belum_ada_bukti", "Belum ada foto bukti kirim yang bisa diterima.")
    _ubah(conn, d["id"], "diterima")
    stok.potong(conn, id, admin_id, "penggantian")
    r = conn.execute("UPDATE replacements SET status='selesai', selesai_pada=now() WHERE id=%s RETURNING *", (id,)).fetchone()
    catat(conn, f"user:{admin_id}", "selesaikan_penggantian", "replacements", id, {"status": "diproses"}, {"status": "selesai"})
    notifikasi.ke_customer(conn, o["customer_id"], "penggantian_selesai",
                           f"Barang pengganti order #{o['id']} sudah diterima. Terima kasih!", ("penggantian", id))
    return lihat(conn, r)


def tolak_bukti(conn, admin_id: int, id: int, alasan: str) -> dict:
    """Foto tidak membuktikan barang sampai. Setelah ini jadwalkan lagi atau batalkan."""
    _, r = _ambil(conn, id)
    d = _kiriman(conn, r)
    if not d or d["status"] != "bukti_masuk":
        raise Galat("belum_ada_bukti", "Belum ada foto bukti kirim yang bisa ditolak.")
    _ubah(conn, d["id"], "gagal", catatan=alasan)
    catat(conn, f"user:{admin_id}", "tolak_bukti_penggantian", "replacements", id, None, {"alasan": alasan})
    return lihat(conn, r)


def batal(conn, admin_id: int, id: int, alasan: str, barang_sudah_dicek: bool) -> dict:
    """Stok pengganti dilepas. Kalau barangnya sempat dibawa supir, harus sudah kembali dan dicek."""
    o, r = _ambil(conn, id)
    d = _kiriman(conn, r)
    if d and d["status"] in ("dikirim", "bukti_masuk"):
        raise Galat("status_tidak_sesuai", f"Kiriman penggantian ini berstatus {d['status']}.")
    pernah_keluar = conn.execute("SELECT 1 FROM deliveries WHERE replacement_id=%s AND status='gagal'", (id,)).fetchone()
    if pernah_keluar and not barang_sudah_dicek:
        raise Galat("barang_belum_dicek", "Stok baru dilepas setelah barang yang kembali dicek.")
    if d and d["status"] == "dijadwalkan":
        _ubah(conn, d["id"], "batal")
        notifikasi.ke_supir(conn, d["supir_id"], "tugas_batal", f"Tugas kirim barang pengganti order #{o['id']} dibatalkan.")
    stok.lepas(conn, id, "penggantian")
    r = conn.execute("UPDATE replacements SET status='batal', alasan_batal=%s WHERE id=%s RETURNING *", (alasan, id)).fetchone()
    catat(conn, f"user:{admin_id}", "batal_penggantian", "replacements", id, {"status": "diproses"},
          {"status": "batal", "alasan": alasan})
    notifikasi.ke_customer(conn, o["customer_id"], "penggantian_batal",
                           f"Penggantian barang order #{o['id']} dibatalkan. Alasan: {alasan}", ("penggantian", id))
    return lihat(conn, r)
