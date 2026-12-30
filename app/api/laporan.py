from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Query
from pydantic import BaseModel, Field

from app.auth.akses import Admin
from app.config import ZONA
from app.db import transaksi
from app.reports import kinerja, service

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
    koreksi: int = Field(description="Bon yang dikurangi hari itu karena kesalahan toko")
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


class Ringkasan(BaseModel):
    order_menunggu_admin: int = Field(description="Perlu disetujui atau ditolak: /orders?status=menunggu_admin")
    bukti_bayar_perlu_dicek: int = Field(description="/orders?status=cek_bayar")
    bukti_kirim_perlu_dicek: int = Field(description="/orders?status=cek_bukti")
    order_perlu_cek_mutasi: int = Field(description="Lewat batas bayar: /orders?perlu_cek_mutasi=true")
    pertanyaan_belum_dibalas: int = Field(description="/notifikasi?belum_dibalas=true")
    penggantian_diproses: int = Field(description="/penggantian?status=diproses")
    pengingat_menunggu: int = Field(description="Draf pengingat bon: /pengingat?status=draf")
    restok_menunggu: int = Field(description="Saran restok: /restok?status=draf")
    stok_menipis: int = Field(description="Produk aktif saja, sama dengan stok_menipis di /rekap")
    pesan_gagal_terkirim: int = Field(description="/notifikasi?status_kirim=gagal")


@router.get("/ringkasan", response_model=Ringkasan)
def ringkasan(_: Admin):
    """Angka untuk beranda dashboard: apa saja yang menunggu admin saat ini."""
    with transaksi() as conn:
        return service.ringkasan(conn)


class JawabanAdmin(BaseModel):
    pertanyaan: int = Field(description="Pertanyaan atau foto customer yang diteruskan ke admin")
    dibalas: int
    detik: float | None = Field(description="Nilai tengah waktu admin membalas; null kalau belum ada yang dibalas")


class PesananAI(BaseModel):
    masuk: int = Field(description="Pesanan WhatsApp yang sudah disetujui customer. Jumlah dari langsung, diubah, ditolak, dan belum")
    langsung: int = Field(description="Disetujui admin tanpa mengubah barang, harga, atau alamatnya")
    diubah: int
    ditolak: int
    belum: int = Field(description="Belum diputuskan, atau batal sebelum diputuskan")
    selesai: int
    nilai_selesai: int


class KinerjaAI(BaseModel):
    hari: int
    jam_kerja: list[int] = Field(description="Jam mulai dan selesai, dipakai untuk pesan_luar_jam")
    percakapan: int = Field(description="Satu customer dalam satu hari dihitung satu percakapan")
    dijawab_sendiri: int = Field(description="Percakapan yang tidak ada pertanyaannya ke admin")
    ditanyakan: int
    pesan: int
    pesan_luar_jam: int
    detik_ai: float | None = Field(description="Nilai tengah waktu dari pesan customer sampai balasannya siap dikirim")
    admin: JawabanAdmin
    pesanan: PesananAI


@router.get("/kinerja-ai", response_model=KinerjaAI)
def kinerja_ai(_: Admin, hari: Annotated[int, Query(ge=1, le=90)] = 7):
    """Hasil kerja AI selama beberapa hari terakhir, termasuk hari ini."""
    with transaksi() as conn:
        return kinerja.hitung(conn, hari)
