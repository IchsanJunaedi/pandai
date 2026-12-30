"""Barang yang dicari tetapi tidak ada, barang sisa, dan laporan rupiahnya. Semua khusus admin."""
from datetime import date, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.api import skema as s
from app.auth.akses import Admin
from app.config import ZONA
from app.db import transaksi
from app.penyelamat import laporan, lepas, permintaan, sisa

router = APIRouter(tags=["Penyelamat jualan"])


class Pencari(BaseModel):
    id: int
    created_at: datetime
    customer_id: int
    nama: str | None
    nomor_wa: str
    jumlah: float
    satuan: str
    belanja: int = Field(description="Jumlah pesanan selesai orang ini. 0 = belum pernah belanja, jadi permintaannya belum teruji")


class BarangDicari(BaseModel):
    id: int = Field(description="Salah satu nomor permintaan di kelompok ini, dipakai untuk memutuskan semuanya")
    barang: str
    product_id: int | None = Field(description="null = belum dijual toko")
    tersedia: float | None
    satuan: str | None
    jumlah: float | None = Field(description="null kalau satuannya berbeda-beda")
    nilai: int | None = Field(description="Perkiraan rupiah dengan harga toko. null = belum dijual, jadi belum ada harganya")
    orang: list[Pencari]


class Dikabari(BaseModel):
    dikabari: int = Field(description="Jumlah pelanggan yang dikirimi pesan")


class HubungkanBarang(s.Masukan):
    product_id: s.IdBody


class BarangSisa(BaseModel):
    id: int
    created_at: datetime
    product_id: int
    nama: str
    merek: str
    satuan: str
    harga_biasa: int
    harga: int = Field(description="Harga terendah dari admin. AI selalu memakai angka ini, tidak pernah di bawahnya")
    tersedia: float


class LamaTidakLaku(BaseModel):
    product_id: int
    nama: str
    merek: str
    satuan: str
    harga_biasa: int
    tersedia: float
    nilai: int = Field(description="Stok kali harga jual")
    terakhir_laku: datetime | None


class SemuaSisa(BaseModel):
    ditawarkan: list[BarangSisa]
    lama_tidak_laku: list[LamaTidakLaku]


class SisaBaru(s.Masukan):
    product_id: s.IdBody
    harga: s.RupiahPositif


class Hasil(BaseModel):
    pesanan: int
    nilai: int


class Dicari(BaseModel):
    orang: int
    barang: int
    nilai: int
    tanpa_harga: int = Field(description="Barang yang belum dijual, jadi tidak ikut di nilai")


class PalingDicari(BaseModel):
    barang: str
    orang: int


class Alasan(BaseModel):
    alasan: str
    pesanan: int
    nilai: int


class TidakJadi(BaseModel):
    pesanan: int
    nilai: int
    alasan: list[Alasan] = Field(description="Yang paling sering di atas")


class PesananLepas(BaseModel):
    id: int
    pada: datetime
    order_id: int
    alasan: str = Field(description="tidak_menjawab dan belum_disebut diisi sistem, sisanya dibaca AI dari chat")
    kata: str | None = Field(description="Tulisan pelanggan apa adanya, supaya admin bisa menilai sendiri")
    barang: str
    total: int
    customer_id: int
    nama: str | None
    nomor_wa: str
    belanja: int = Field(description="Jumlah pesanan selesai orang ini")
    lepas: int = Field(description="Berapa kali orang ini tidak jadi memesan")


class LaporanPenyelamat(BaseModel):
    dari: date
    sampai: date
    dicari: Dicari
    jadi_beli: Hasil = Field(description="Dibeli oleh yang menunggu, setelah dikabari")
    sisa: Hasil = Field(description="Barang sisa yang terjual dengan harga sisa")
    jadi_ditanya: Hasil = Field(description="Disetujui pelanggan setelah ditanya lagi. Tidak termasuk yang sudah dihitung di atas")
    tidak_jadi: TidakJadi
    diselamatkan: int = Field(description="jadi_beli + sisa + jadi_ditanya. Hanya pesanan yang disetujui admin dan tidak batal")
    paling_dicari: list[PalingDicari]


@router.get("/permintaan", response_model=list[BarangDicari])
def daftar_permintaan(_: Admin):
    """Barang yang masih ditunggu, lengkap dengan orangnya."""
    with transaksi() as conn:
        return permintaan.daftar(conn)


@router.post("/permintaan/{id}/tutup", response_model=Dikabari)
def tutup_permintaan(id: s.Id, admin: Admin):
    """Barangnya tidak akan disediakan. Semua yang menunggu barang itu dikabari."""
    with transaksi() as conn:
        return permintaan.tutup(conn, admin["id"], id)


@router.post("/permintaan/{id}/abaikan", response_model=Dikabari)
def abaikan_permintaan(id: s.Id, admin: Admin):
    """Keluarkan satu orang dari hitungan, misalnya karena tidak serius. Orangnya tidak dikabari."""
    with transaksi() as conn:
        return permintaan.abaikan(conn, admin["id"], id)


@router.post("/permintaan/{id}/hubungkan", response_model=Dikabari)
def hubungkan_permintaan(id: s.Id, isi: HubungkanBarang, admin: Admin):
    """Barangnya sekarang sudah dijual. Kalau stoknya sudah ada, yang menunggu langsung dikabari."""
    with transaksi() as conn:
        return permintaan.hubungkan(conn, admin["id"], id, isi.product_id)


@router.get("/barang-sisa", response_model=SemuaSisa)
def daftar_sisa(_: Admin):
    with transaksi() as conn:
        return {"ditawarkan": sisa.daftar(conn), "lama_tidak_laku": sisa.lama_tidak_laku(conn)}


@router.post("/barang-sisa", response_model=BarangSisa, status_code=201)
def tawarkan_sisa(isi: SisaBaru, admin: Admin):
    """Izinkan AI menawarkan barang ini dengan harga tetap, hanya kalau jumlahnya pas. Dipakai juga untuk mengganti harganya."""
    with transaksi() as conn:
        return sisa.tawarkan(conn, admin["id"], isi.product_id, isi.harga)


@router.post("/barang-sisa/{id}/berhenti", status_code=204)
def berhenti_sisa(id: s.Id, admin: Admin):
    with transaksi() as conn:
        sisa.berhenti(conn, admin["id"], id)


@router.get("/pesanan-lepas", response_model=list[PesananLepas])
def daftar_lepas(_: Admin, hari: Annotated[int, Query(ge=1, le=90)] = 7):
    """Pesanan yang tidak jadi beserta alasannya. Paling banyak 100 yang terbaru."""
    with transaksi() as conn:
        return lepas.daftar(conn, hari)


@router.post("/pesanan-lepas/{id}/abaikan", status_code=204)
def abaikan_lepas(id: s.Id, admin: Admin):
    """Keluarkan dari hitungan, misalnya karena iseng. Pelanggannya tidak dikabari."""
    with transaksi() as conn:
        lepas.abaikan(conn, admin["id"], id)


@router.get("/laporan-penyelamat", response_model=LaporanPenyelamat)
def laporan_penyelamat(_: Admin, hari: Annotated[int, Query(ge=1, le=90)] = 7):
    """Beberapa hari terakhir, termasuk hari ini. Laporan yang sama dikirim ke WhatsApp admin tiap Senin pagi."""
    kini = datetime.now(ZONA).date()
    with transaksi() as conn:
        return laporan.hitung(conn, kini - timedelta(days=hari - 1), kini)
