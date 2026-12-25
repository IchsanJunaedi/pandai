from datetime import date, datetime

from fastapi import APIRouter
from pydantic import BaseModel, Field

from app.auth.akses import Admin
from app.config import ZONA
from app.db import transaksi
from app.reports import service

router = APIRouter(tags=["Laporan"])


class Penjualan(BaseModel):
    jumlah_order: int
    total: int
    kasir: int
    whatsapp: int
    ongkir: int


class UangMasuk(BaseModel):
    transfer: int
    toko: int
    pelunasan_bon: int
    total: int
    kode_unik: int = Field(description="Selisih dari kode unik, sudah termasuk di transfer")
    selisih_lain: int = Field(description="Selisih nominal yang diterima admin secara manual")


class RekapBon(BaseModel):
    baru: int
    sisa_semua: int = Field(description="Kondisi saat ini, bukan pada tanggal rekap")
    lewat_jatuh_tempo: int


class StokMenipis(BaseModel):
    product_id: int
    nama: str
    merek: str
    satuan: str
    tersedia: float
    stok_minimum: float


class KirimanTertunda(BaseModel):
    order_id: int
    status: str
    jadwal: datetime | None


class Rekap(BaseModel):
    tanggal: date
    penjualan: Penjualan
    uang_masuk: UangMasuk
    refund: int
    bon: RekapBon
    stok_menipis: list[StokMenipis] = Field(description="Kondisi saat ini")
    kiriman_tertunda: list[KirimanTertunda] = Field(description="Kondisi saat ini")


@router.get("/rekap", response_model=Rekap)
def rekap(_: Admin, tanggal: date | None = None):
    """Tanpa tanggal berarti hari ini (WIB)."""
    with transaksi() as conn:
        return service.rekap(conn, tanggal or datetime.now(ZONA).date())
