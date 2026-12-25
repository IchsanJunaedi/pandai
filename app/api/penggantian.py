"""Penggantian barang karena kesalahan toko (khusus admin)."""
from fastapi import APIRouter

from app.api import skema as s
from app.auth.akses import Admin
from app.db import transaksi
from app.delivery import penggantian as ganti

router = APIRouter(tags=["Penggantian barang (admin)"])


@router.get("/penggantian", response_model=s.Halaman[s.Penggantian])
def daftar(_: Admin, p: s.Paginasi, status: str | None = None, order_id: int | None = None):
    with transaksi() as conn:
        h = s.halaman(conn, p, "SELECT * FROM replacements WHERE (%s::text IS NULL OR status=%s) "
                      "AND (%s::bigint IS NULL OR order_id=%s)", (status, status, order_id, order_id))
        h["data"] = [ganti.lihat(conn, r) for r in h["data"]]
        return h


@router.post("/orders/{id}/penggantian", response_model=s.Penggantian, status_code=201)
def buat(id: s.Id, isi: s.PenggantianBaru, admin: Admin):
    """Untuk order selesai. Stok barang pengganti langsung ditahan."""
    with transaksi() as conn:
        return ganti.buat(conn, admin["id"], id, **isi.model_dump())


@router.post("/penggantian/{id}/jadwalkan", response_model=s.Penggantian)
def jadwalkan(id: s.Id, isi: s.JadwalPenggantian, admin: Admin):
    """Jadwal kirim ulang. Boleh diulang sebelum supir berangkat atau setelah kiriman gagal."""
    with transaksi() as conn:
        return ganti.jadwalkan(conn, admin["id"], id, **isi.model_dump())


@router.post("/penggantian/{id}/barang-kembali", response_model=s.Penggantian)
def barang_kembali(id: s.Id, isi: s.BarangKembali, admin: Admin):
    """Barang lama yang sudah sampai di toko. `layak` menambah stok, `rusak` hanya dicatat."""
    with transaksi() as conn:
        return ganti.barang_kembali(conn, admin["id"], id, [i.model_dump() for i in isi.items])


@router.post("/penggantian/{id}/bukti/terima", response_model=s.Penggantian)
def terima_bukti(id: s.Id, admin: Admin):
    """Penggantian selesai dan stoknya dipotong."""
    with transaksi() as conn:
        return ganti.terima_bukti(conn, admin["id"], id)


@router.post("/penggantian/{id}/bukti/gagal", response_model=s.Penggantian)
def tolak_bukti(id: s.Id, isi: s.Alasan, admin: Admin):
    with transaksi() as conn:
        return ganti.tolak_bukti(conn, admin["id"], id, isi.alasan)


@router.post("/penggantian/{id}/batal", response_model=s.Penggantian)
def batal(id: s.Id, isi: s.BatalPenggantian, admin: Admin):
    with transaksi() as conn:
        return ganti.batal(conn, admin["id"], id, isi.alasan, isi.barang_sudah_dicek)
