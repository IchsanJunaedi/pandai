"""Menyiapkan barang, tugas supir, dan pemeriksaan bukti."""
from datetime import datetime, timedelta

from app.audit import catat
from app.config import ZONA
from app.delivery import estimasi
from app.galat import Galat, tidak_ada
from app.orders.service import batalkan
from app.orders.status import ambil, pindah, wajib_status
from app.payments.service import sudah_lunas
from app.whatsapp import notifikasi


def _sebut(d: dict) -> str:
    return f"barang pengganti order #{d['order_id']}" if d["replacement_id"] else f"order #{d['order_id']}"


def buat_tugas(conn, order_id: int, supir_id: int, jadwal, alamat: str, replacement_id=None) -> str:
    """Jadwal lama yang belum berangkat digantikan. Mengembalikan jadwal dalam bentuk teks WIB."""
    if not conn.execute("SELECT 1 FROM users WHERE id=%s AND role='supir' AND aktif", (supir_id,)).fetchone():
        raise tidak_ada("Supir")
    if jadwal < datetime.now(ZONA) - timedelta(hours=1):  # longgar sedikit, karena admin bisa mengisi "sekarang"
        raise Galat("jadwal_lampau", "Jadwal kirimnya sudah lewat. Pilih waktu yang akan datang.", 422)
    lama = conn.execute("UPDATE deliveries SET status='batal' WHERE order_id=%s AND status='dijadwalkan' "
                        "RETURNING supir_id", (order_id,)).fetchone()
    d = conn.execute("INSERT INTO deliveries (order_id, supir_id, jadwal, status, replacement_id) "
                     "VALUES (%s,%s,%s,'dijadwalkan',%s) RETURNING *",
                     (order_id, supir_id, jadwal, replacement_id)).fetchone()
    waktu = d["jadwal"].astimezone(ZONA).strftime("%d-%m-%Y %H:%M")
    if lama and lama["supir_id"] != supir_id:
        notifikasi.ke_supir(conn, lama["supir_id"], "tugas_batal", f"Tugas kirim {_sebut(d)} dialihkan.")
    notifikasi.ke_supir(conn, supir_id, "tugas_baru" if not lama else "jadwal_berubah",
                        f"Tugas kirim {_sebut(d)}, jadwal {waktu}. Alamat: {alamat}", ("delivery", d["id"]))
    return waktu


def siapkan(conn, admin_id: int, order_id: int, hitung_fisik_sesuai: bool, supir_id=None, jadwal=None) -> dict:
    """Boleh dipanggil lagi selama supir belum berangkat, untuk mengganti supir atau jadwal."""
    o = ambil(conn, order_id)
    wajib_status(o, "disiapkan")
    if not hitung_fisik_sesuai:
        raise Galat("hitung_fisik_beda", "Barang tidak boleh keluar. Lakukan stok opname dulu.")
    if o["pengambilan"] == "antar":
        if not supir_id or not jadwal:
            raise Galat("supir_jadwal_wajib", "Pilih supir dan jadwal untuk order yang diantar.", 422)
        lama = conn.execute("SELECT jadwal FROM deliveries WHERE order_id=%s AND status='dijadwalkan'", (order_id,)).fetchone()
        waktu = buat_tugas(conn, order_id, supir_id, jadwal, o["alamat"])
        if not lama or lama["jadwal"] != jadwal:  # ganti supir saja tidak perlu dikabarkan
            notifikasi.ke_customer(conn, o["customer_id"], "jadwal_kirim", f"Pesanan #{order_id} akan dikirim {waktu} WIB."
                                   if not lama else f"Jadwal kirim pesanan #{order_id} berubah jadi {waktu} WIB.",
                                   ("order", order_id))
    elif not o["siap_pada"]:
        notifikasi.ke_customer(conn, o["customer_id"], "siap_diambil",
                               f"Pesanan #{order_id} sudah siap, tinggal diambil di toko.", ("order", order_id))
    baru = conn.execute("UPDATE orders SET siap_pada=coalesce(siap_pada, now()) WHERE id=%s RETURNING *",
                        (order_id,)).fetchone()
    catat(conn, f"user:{admin_id}", "siapkan", "orders", order_id, None, {"supir_id": supir_id, "jadwal": jadwal})
    return baru


# --- Supir: setiap fungsi memeriksa bahwa tugas itu miliknya ---

def _tugas(conn, supir_id: int, delivery_id: int, *status: str) -> tuple[dict, dict]:
    milik = conn.execute("SELECT order_id FROM deliveries WHERE id=%s AND supir_id=%s",
                         (delivery_id, supir_id)).fetchone()
    if not milik:  # 404, bukan 403, supaya tidak membocorkan tugas supir lain
        raise tidak_ada("Tugas")
    o = ambil(conn, milik["order_id"])
    d = conn.execute("SELECT * FROM deliveries WHERE id=%s FOR UPDATE", (delivery_id,)).fetchone()
    if d["status"] not in status:
        raise Galat("status_tidak_sesuai", f"Tugas berstatus {d['status']}.")
    return o, d


def _ubah(conn, delivery_id: int, status: str, foto=None, catatan=None) -> dict:
    return conn.execute("UPDATE deliveries SET status=%s, foto_path=coalesce(%s, foto_path), "
                        "catatan_gagal=coalesce(%s, catatan_gagal) WHERE id=%s RETURNING *",
                        (status, foto, catatan, delivery_id)).fetchone()


def _pindah(conn, o: dict, d: dict, ke: str, supir_id: int) -> None:
    """Kiriman barang pengganti tidak mengubah status order asal, yang memang sudah selesai."""
    if d["replacement_id"]:
        catat(conn, f"user:{supir_id}", f"kiriman_{ke}", "replacements", d["replacement_id"], None, {"delivery_id": d["id"]})
    else:
        pindah(conn, o, ke, f"user:{supir_id}")


def tujuan_sendirian(conn, supir_id: int, delivery_id: int) -> str | None:
    """Alamat tugas ini, atau None kalau supir masih membawa kiriman lain: jam tibanya tidak bisa diperkirakan."""
    r = conn.execute(
        "SELECT coalesce(r.alamat, o.alamat) AS alamat FROM deliveries d JOIN orders o ON o.id=d.order_id "
        "LEFT JOIN replacements r ON r.id=d.replacement_id WHERE d.id=%s AND d.supir_id=%s AND d.status='dijadwalkan' "
        "AND NOT EXISTS (SELECT 1 FROM deliveries x WHERE x.supir_id=d.supir_id AND x.status='dikirim')",
        (delivery_id, supir_id)).fetchone()
    return r and r["alamat"]


def berangkat(conn, supir_id: int, delivery_id: int, tiba=None) -> dict:
    """tiba: rentang jam dari estimasi.hitung(), dihitung pemanggil sebelum transaksi ini."""
    o, d = _tugas(conn, supir_id, delivery_id, "dijadwalkan")
    _pindah(conn, o, d, "dikirim", supir_id)
    sebut = _sebut(d).replace("order #", "pesanan #")
    notifikasi.ke_customer(conn, o["customer_id"], "dikirim",
                           f"{sebut[0].upper()}{sebut[1:]} sedang di jalan.{estimasi.kalimat(tiba)}", ("order", o["id"]))
    conn.execute("UPDATE deliveries SET tiba_dari=%s, tiba_sampai=%s WHERE id=%s", (*(tiba or (None, None)), delivery_id))
    return _ubah(conn, delivery_id, "dikirim")


def kirim_bukti(conn, supir_id: int, delivery_id: int, foto_path: str) -> dict:
    o, d = _tugas(conn, supir_id, delivery_id, "dikirim")
    _pindah(conn, o, d, "cek_bukti", supir_id)
    notifikasi.ke_admin(conn, "cek_bukti", f"Bukti kirim {_sebut(d)} masuk, mohon diperiksa.",
                        o["customer_id"], ("order", o["id"]), foto_path)
    return _ubah(conn, delivery_id, "bukti_masuk", foto=foto_path)


def lapor_gagal(conn, supir_id: int, delivery_id: int, catatan: str) -> dict:
    o, d = _tugas(conn, supir_id, delivery_id, "dikirim")
    _pindah(conn, o, d, "cek_bukti", supir_id)
    sebut = _sebut(d)
    notifikasi.ke_admin(conn, "gagal_kirim", f"{sebut[0].upper()}{sebut[1:]} gagal kirim: {catatan}", o["customer_id"], ("order", o["id"]))
    return _ubah(conn, delivery_id, "gagal", catatan=catatan)


# --- Admin memeriksa ---

def _pengiriman_terakhir(conn, order_id: int) -> dict:
    return conn.execute("SELECT * FROM deliveries WHERE order_id=%s ORDER BY id DESC LIMIT 1 FOR UPDATE",
                        (order_id,)).fetchone()


def terima_bukti(conn, admin_id: int, order_id: int) -> dict:
    o = ambil(conn, order_id)
    wajib_status(o, "cek_bukti")
    d = _pengiriman_terakhir(conn, order_id)
    if d["status"] != "bukti_masuk":
        raise Galat("kiriman_gagal", "Supir melaporkan gagal kirim, jadi order tidak bisa diselesaikan.")
    _ubah(conn, d["id"], "diterima")
    o = pindah(conn, o, "selesai", f"user:{admin_id}")
    catat(conn, f"user:{admin_id}", "terima_bukti_kirim", "orders", order_id)
    notifikasi.ke_customer(conn, o["customer_id"], "order_selesai",
                           f"Pesanan #{order_id} sudah sampai. Terima kasih, Kak. Kalau ada yang kurang atau tidak sesuai, kabari di sini ya.",
                           ("order", order_id))
    return o


def putuskan_gagal(conn, admin_id: int, order_id: int, aksi: str, alasan: str, barang_sudah_dicek: bool) -> dict:
    """aksi: kirim_ulang atau batal. Order lunas hanya boleh kirim ulang."""
    o = ambil(conn, order_id)
    wajib_status(o, "cek_bukti")
    d = _pengiriman_terakhir(conn, order_id)
    if aksi == "batal":
        if sudah_lunas(conn, order_id):
            raise Galat("sudah_lunas", "Order lunas yang gagal kirim harus dikirim ulang.")
        if not barang_sudah_dicek:
            raise Galat("barang_belum_dicek", "Stok baru dilepas setelah barang yang kembali dicek.")
    _ubah(conn, d["id"], "gagal", catatan=alasan if not d["catatan_gagal"] else None)
    catat(conn, f"user:{admin_id}", "putuskan_gagal_kirim", "orders", order_id, None, {"keputusan": aksi, "alasan": alasan})
    if aksi == "batal":
        return batalkan(conn, o, f"user:{admin_id}", alasan)
    # siap_pada dikosongkan: hitung fisik dan jadwal harus dikonfirmasi lagi
    o = pindah(conn, o, "disiapkan", f"user:{admin_id}", siap_pada=None)
    notifikasi.ke_customer(conn, o["customer_id"], "kirim_ulang",
                           f"Maaf Kak, pesanan #{order_id} belum berhasil dikirim. Jadwal barunya nanti dikabari.", ("order", order_id))
    return o
