from fastapi import APIRouter, UploadFile

from app.api import skema as s
from app.auth.akses import Supir
from app.berkas import MAKS_BYTE, hapus, simpan_foto
from app.db import transaksi
from app.delivery import estimasi, penggantian
from app.delivery import service as kirim
from app.orders.nota import daftar_item

router = APIRouter(prefix="/supir/tugas", tags=["Supir"])


@router.get("", response_model=s.Halaman[s.Tugas])
def tugas(supir: Supir, p: s.Paginasi, status: str | None = None):
    """Hanya tugas milik supir yang login."""
    with transaksi() as conn:
        h = s.halaman(conn, p, "SELECT d.*, coalesce(r.alamat, o.alamat) AS alamat, c.nama AS nama_customer, c.nomor_wa AS nomor_customer "
                      "FROM deliveries d JOIN orders o ON o.id=d.order_id LEFT JOIN customers c ON c.id=o.customer_id "
                      "LEFT JOIN replacements r ON r.id=d.replacement_id "
                      "WHERE d.supir_id=%s AND d.status <> 'batal' AND (%s::text IS NULL OR d.status=%s)",
                      (supir["id"], status, status), "jadwal DESC, id DESC")
        for t in h["data"]:
            t["items"] = penggantian.daftar_item(conn, t["replacement_id"]) if t["replacement_id"] else \
                daftar_item(conn, t["order_id"])
        return h


@router.post("/{id}/berangkat", response_model=s.Pengiriman)
def berangkat(id: s.Id, supir: Supir):
    """Customer dikabari, dengan perkiraan jam tiba kalau desa atau kecamatannya dikenali."""
    with transaksi() as conn:
        alamat, toko = kirim.tujuan_sendirian(conn, supir["id"], id), estimasi.titik_toko(conn)
    tiba = estimasi.hitung(alamat, toko)  # di luar transaksi, karena menunggu layanan rute
    with transaksi() as conn:
        return kirim.berangkat(conn, supir["id"], id, tiba)


@router.post("/{id}/bukti", response_model=s.Pengiriman)
def bukti(id: s.Id, foto: UploadFile, supir: Supir):
    """multipart/form-data, field `foto`: JPG, PNG, atau WEBP, maksimal 5 MB."""
    with transaksi() as conn:
        kirim._tugas(conn, supir["id"], id, "dikirim")  # cek dulu sebelum menyimpan file
        path = simpan_foto(foto.file.read(MAKS_BYTE + 1), "kirim")
        try:
            return kirim.kirim_bukti(conn, supir["id"], id, path)
        except Exception:
            hapus(path)  # jangan tinggalkan foto yang tidak tercatat di database
            raise


@router.post("/{id}/gagal", response_model=s.Pengiriman)
def gagal(id: s.Id, isi: s.Alasan, supir: Supir):
    with transaksi() as conn:
        return kirim.lapor_gagal(conn, supir["id"], id, isi.alasan)
