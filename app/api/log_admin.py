"""Log aktivitas admin untuk dashboard: siapa melakukan apa dan kapan. Hanya membaca; tidak ada endpoint yang
mengubah atau menghapus log. Catatannya ditulis app/audit.py dalam transaksi yang sama dengan tindakannya."""
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.api import skema as s
from app.auth.akses import Admin
from app.db import transaksi

router = APIRouter(tags=["Notifikasi dan log"])

# Selalu ditulis bersama catatan lain yang menyebut tindakannya. Disaring supaya satu klik admin tampil satu baris.
PENDAMPING = ["pindah_status", "pembayaran_refund"]

KETERANGAN = {
    "login": "Login",
    "logout": "Logout",
    "setujui_order": "Menyetujui order #{order_id}",
    "tolak_order": "Menolak order #{order_id}",
    "ubah_order": "Mengubah order #{order_id}",
    "batal_order": "Membatalkan order #{order_id}",
    "pembayaran_lunas": "Menandai lunas order #{order_id}",
    "tolak_bukti_bayar": "Menolak bukti bayar order #{order_id}",
    "link_bukti_baru": "Mengirim link bukti bayar baru untuk order #{order_id}",
    "refund": "Mencatat refund order #{order_id}",
    "siapkan": "Menyiapkan barang order #{order_id}",
    "serahkan_order": "Menyerahkan barang order #{order_id} di toko",
    "terima_bukti_kirim": "Menerima bukti kirim order #{order_id}",
    "putuskan_gagal_kirim": "Memutuskan kiriman gagal order #{order_id}",
    "penjualan_kasir": "Mencatat penjualan kasir, order #{order_id}",
    "kirim_nota": "Mengirim nota order #{order_id} ke WhatsApp",
    "buat_penggantian": "Membuat penggantian barang order #{order_id}",
    "jadwalkan_penggantian": "Menjadwalkan kirim barang pengganti order #{order_id}",
    "barang_kembali": "Mencatat barang kembali dari order #{order_id}",
    "selesaikan_penggantian": "Menerima bukti kirim barang pengganti order #{order_id}",
    "tolak_bukti_penggantian": "Menolak bukti kirim barang pengganti order #{order_id}",
    "batal_penggantian": "Membatalkan penggantian barang order #{order_id}",
    "bayar_bon": "Mencatat pembayaran bon order #{order_id}",
    "koreksi_bon": "Mengurangi bon order #{order_id}",
    "setujui_pengingat": "Menyetujui pengingat bon order #{order_id}",
    "tambah_produk": "Menambah produk {nama}",
    "ubah_produk": "Mengubah produk {nama}",
    "ubah_foto_produk": "Mengunggah foto produk {nama}",
    "hapus_foto_produk": "Menghapus foto produk {nama}",
    "stok_masuk": "Mencatat stok masuk {nama}",
    "opname": "Menyamakan stok {nama} dengan hitungan fisik",
    "restok_disetujui": "Menyetujui saran restok {nama}",
    "restok_ditolak": "Menolak saran restok {nama}",
    "tutup_permintaan": "Memutuskan tidak menyediakan {nama}",
    "abaikan_permintaan": "Mengeluarkan satu pencari {nama} dari hitungan",
    "abaikan_lepas": "Mengeluarkan order #{order_id} dari hitungan pesanan tidak jadi",
    "hubungkan_permintaan": "Menghubungkan barang yang dicari ke {nama}",
    "tawarkan_sisa": "Menawarkan barang sisa {nama}",
    "berhenti_sisa": "Berhenti menawarkan barang sisa {nama}",
    "isi_ongkir": "Mengisi ongkir order #{order_id}",
    "ubah_tarif_ongkir": "Mengubah tarif ongkir",
    "ubah_info_toko": "Mengubah info toko",
    "ubah_etalase": "Mengubah pengaturan etalase",
    "ubah_foto_toko": "Mengunggah foto toko",
    "hapus_foto_toko": "Menghapus foto toko",
    "ubah_pelanggan": "Mengubah data pelanggan {nama}",
    "balas_customer": "Membalas pesan pelanggan {nama}",
}

# entitas_id menunjuk ke tabel yang berbeda-beda, jadi nomor order dan nama barang atau pelanggannya dicari di sini.
LOG = """
SELECT a.id, a.created_at, u.id AS user_id, u.nama AS admin, a.aksi, a.entitas, a.entitas_id, a.sebelum, a.sesudah,
  CASE a.entitas WHEN 'orders' THEN a.entitas_id ELSE coalesce(bayar.order_id, ganti.order_id, bon.order_id) END AS order_id,
  coalesce(p.nama || ' (' || p.merek || ')', cari.barang, c.nama, c.nomor_wa) AS nama
FROM audit_logs a
JOIN users u ON u.role='admin' AND a.aktor = 'user:' || u.id
LEFT JOIN payments bayar ON a.entitas='payments' AND bayar.id=a.entitas_id
LEFT JOIN replacements ganti ON a.entitas='replacements' AND ganti.id=a.entitas_id
LEFT JOIN reminders ingat ON a.entitas='reminders' AND ingat.id=a.entitas_id
LEFT JOIN debts bon ON bon.id = CASE a.entitas WHEN 'debts' THEN a.entitas_id ELSE ingat.debt_id END
LEFT JOIN restock_suggestions restok ON a.entitas='restock_suggestions' AND restok.id=a.entitas_id
LEFT JOIN permintaan cari ON a.entitas='permintaan' AND cari.id=a.entitas_id
LEFT JOIN barang_sisa sisa ON a.entitas='barang_sisa' AND sisa.id=a.entitas_id
LEFT JOIN products p ON p.id = CASE WHEN a.entitas IN ('products','stocks') THEN a.entitas_id
  ELSE coalesce(restok.product_id, sisa.product_id) END
LEFT JOIN notifications n ON a.entitas='notifications' AND n.id=a.entitas_id
LEFT JOIN customers c ON c.id = CASE a.entitas WHEN 'customers' THEN a.entitas_id ELSE n.customer_id END
WHERE a.aksi <> ALL(%s) AND (%s::bigint IS NULL OR u.id=%s) AND (%s::text IS NULL OR a.aksi=%s)
  AND (%s::date IS NULL OR a.created_at >= %s::date) AND (%s::date IS NULL OR a.created_at < %s::date + 1)
"""


class LogAdmin(BaseModel):
    id: int
    created_at: datetime
    user_id: int
    admin: str = Field(description="Nama admin yang melakukan")
    aksi: str = Field(description="Kode tindakan, misalnya setujui_order")
    keterangan: str = Field(description="Kalimat siap tampil, misalnya: Menyetujui order #12")
    order_id: int | None = Field(description="Terisi kalau tindakannya menyangkut order, untuk tautan ke detail order")
    entitas: str
    entitas_id: int
    sebelum: Any = Field(description="Nilai sebelum diubah, atau null")
    sesudah: Any = Field(description="Nilai sesudah diubah atau rinciannya (alasan, nominal, dan lainnya), atau null")


@router.get("/log-admin", response_model=s.Halaman[LogAdmin])
def log_admin(_: Admin, p: s.Paginasi, user_id: int | None = None, aksi: str | None = None,
              dari: date | None = None, sampai: date | None = None):
    """Semua tindakan admin, terbaru dulu. `dari` dan `sampai` memakai tanggal WIB dan keduanya ikut dihitung."""
    with transaksi() as conn:
        h = s.halaman(conn, p, LOG, (PENDAMPING, user_id, user_id, aksi, aksi, dari, dari, sampai, sampai))
    for x in h["data"]:
        x["keterangan"] = KETERANGAN.get(x["aksi"], x["aksi"].replace("_", " ").capitalize()).format_map(x)
    return h
