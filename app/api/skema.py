"""Bentuk request dan response. Dipakai FastAPI untuk validasi dan dokumentasi OpenAPI (/docs)."""
import re
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Any, Generic, Literal, TypeVar

from fastapi import Path, Query
from pydantic import (AwareDatetime, BaseModel, BeforeValidator, ConfigDict, Field, StringConstraints, field_validator,
                      model_validator)

T = TypeVar("T")
Id = Annotated[int, Path(ge=1, le=2**63 - 1)]
IdBody = Annotated[int, Field(ge=1, le=2**63 - 1)]
Rupiah = Annotated[int, Field(ge=0, le=10**12, description="Rupiah, bilangan bulat")]
RupiahPositif = Annotated[int, Field(ge=1, le=10**12, description="Rupiah, bilangan bulat")]
Jumlah = Annotated[Decimal, Field(gt=0, le=10**7, max_digits=11, decimal_places=3)]
Teks = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
StatusOrder = Literal["draf", "menunggu_admin", "menunggu_bayar", "cek_bayar", "disiapkan", "dikirim",
                      "cek_bukti", "selesai", "batal"]


Kunci = Annotated[Annotated[str, StringConstraints(min_length=8, max_length=100)] | None, Field(
    description="Kode acak dari dashboard, satu per transaksi. Kiriman ulang dengan kunci sama hanya tercatat sekali")]


class Masukan(BaseModel):
    model_config = ConfigDict(extra="forbid")  # salah ketik nama field langsung ketahuan


class Halaman(BaseModel, Generic[T]):
    data: list[T]
    halaman: int
    per_halaman: int
    total: int


class ParamHalaman(BaseModel):
    halaman: int = Field(1, ge=1, le=10**6)
    per_halaman: int = Field(20, ge=1, le=100)


Paginasi = Annotated[ParamHalaman, Query()]


def halaman(conn, p: ParamHalaman, query: str, params=(), urut="id DESC") -> dict:
    """query dan urut selalu ditulis di kode, tidak pernah dari input pengguna."""
    total = conn.execute(f"SELECT count(*) n FROM ({query}) q", params).fetchone()["n"]
    data = conn.execute(f"SELECT * FROM ({query}) q ORDER BY {urut} LIMIT %s OFFSET %s",
                        [*params, p.per_halaman, (p.halaman - 1) * p.per_halaman]).fetchall()
    return {"data": data, "halaman": p.halaman, "per_halaman": p.per_halaman, "total": total}


# --- Request ---

class Login(Masukan):
    username: Annotated[str, Field(max_length=100)]
    password: Annotated[str, Field(max_length=200)]


class Alasan(Masukan):
    alasan: Teks


class Item(Masukan):
    product_id: IdBody
    jumlah: Jumlah


class ItemUbah(Item):
    harga: RupiahPositif | None = Field(None, description="Harga khusus per satuan untuk order ini. Kosong = harga toko")


class UbahOrder(Masukan):
    """Isi hanya yang berubah. Customer akan diminta konfirmasi ulang."""
    items: Annotated[list[ItemUbah], Field(min_length=1, max_length=50)] | None = None
    ongkir: Rupiah | None = None
    metode_bayar: Literal["transfer", "bon", "toko"] | None = None
    pengambilan: Literal["antar", "ambil"] | None = None
    alamat: Teks | None = None
    catatan: Teks | None = None


class SetujuiOrder(Masukan):
    ongkir: Rupiah | None = Field(None, description="Wajib untuk order antar yang ongkirnya belum diisi. 0 = gratis")


class BatalOrder(Alasan):
    sudah_cek_mutasi: bool = Field(False, description="Wajib true kalau order sedang menunggu atau dicek bayarnya")


class Lunas(Masukan):
    nominal_masuk: RupiahPositif
    ref_mutasi: Teks = Field(description="Nomor referensi di mutasi rekening. Satu referensi hanya untuk satu order")
    terima_selisih: bool = Field(False, description="true kalau nominal beda tetapi admin tetap menerima")
    catatan: Teks | None = Field(None, description="Wajib kalau terima_selisih")


class Refund(Alasan):
    kesalahan_toko: bool = Field(False, description="Wajib true kalau order sudah lunas")
    nominal_masuk: RupiahPositif | None = Field(None, description="Wajib untuk uang yang masuk setelah order batal")
    ref_mutasi: Teks | None = None


class Siapkan(Masukan):
    hitung_fisik_sesuai: bool = Field(description="Admin sudah menghitung barang dan jumlahnya cocok")
    supir_id: IdBody | None = Field(None, description="Wajib untuk order antar")
    jadwal: AwareDatetime | None = Field(None, description="Wajib untuk order antar, contoh 2026-01-31T09:00:00+07:00")


class Serahkan(Masukan):
    uang_diterima: Rupiah | None = Field(None, description="Wajib untuk metode bayar toko")


class KeputusanGagal(Alasan):
    aksi: Literal["kirim_ulang", "batal"]
    barang_sudah_dicek: bool = Field(False, description="Wajib true untuk batal, karena stok akan dilepas")


class PenggantianBaru(Alasan):
    items: Annotated[list[Item], Field(min_length=1, max_length=50)] = Field(description="Barang rusak atau salah yang diganti")
    kesalahan_toko: bool = Field(False, description="Wajib true; penggantian hanya untuk kesalahan toko")


class JadwalPenggantian(Masukan):
    hitung_fisik_sesuai: bool = Field(description="Admin sudah menghitung barang pengganti dan jumlahnya cocok")
    supir_id: IdBody
    jadwal: AwareDatetime
    alamat: Teks | None = Field(None, description="Wajib kalau order asalnya tidak diantar")


class ItemKembali(Item):
    kondisi: Literal["layak", "rusak"]


class BarangKembali(Masukan):
    items: Annotated[list[ItemKembali], Field(min_length=1, max_length=50)]


class BatalPenggantian(Alasan):
    barang_sudah_dicek: bool = Field(False, description="Wajib true kalau barang pengganti sempat dibawa supir")


class ProdukBaru(Masukan):
    nama: Teks
    merek: Teks
    kategori: Teks
    spesifikasi: Annotated[str, Field(max_length=2000)] = ""
    kegunaan: Annotated[str, Field(max_length=2000)] = ""
    satuan: Teks
    berat_kg: Jumlah | None = None
    harga: RupiahPositif
    stok_minimum: Annotated[Decimal, Field(ge=0, le=10**7, decimal_places=3)] = Decimal(0)


class ProdukUbah(Masukan):
    nama: Teks | None = None
    merek: Teks | None = None
    kategori: Teks | None = None
    spesifikasi: Annotated[str, Field(max_length=2000)] | None = None
    kegunaan: Annotated[str, Field(max_length=2000)] | None = None
    satuan: Teks | None = None
    berat_kg: Jumlah | None = None
    harga: RupiahPositif | None = None
    aktif: bool | None = None
    stok_minimum: Annotated[Decimal, Field(ge=0, le=10**7, decimal_places=3)] | None = None


class TarifOngkirBaru(Masukan):
    """Batas atasnya mencegah salah ketik nol dan angka yang tidak muat di database."""
    dasar: Annotated[int, Field(ge=0, le=10**7, description="Rupiah per kiriman")]
    per_kg: Annotated[int, Field(ge=0, le=10**5, description="Rupiah per kg barang")]


class TarifOngkir(BaseModel):
    dasar: int
    per_kg: int
    diubah_pada: datetime | None = Field(description="null = belum pernah diatur admin, masih tarif bawaan")


IsianInfo = Annotated[str, StringConstraints(strip_whitespace=True, max_length=300)] | None


class InfoTokoBaru(Masukan):
    """Formulir lengkap: isian yang kosong atau tidak dikirim dianggap belum diisi."""
    alamat: IsianInfo = None
    jam_buka: IsianInfo = Field(None, description="Contoh: Senin-Sabtu 07.00-16.00, Minggu tutup")
    jadwal_antar: IsianInfo = Field(None, description="Contoh: pesan sebelum jam 10 diantar hari itu")
    wilayah_antar: IsianInfo = None
    beli_eceran: IsianInfo = Field(None, description="Contoh: paku boleh seperempat kilo")
    retur: IsianInfo = Field(None, description="Aturan mengembalikan sisa barang")
    uang_muka: IsianInfo = Field(None, description="Boleh DP atau tidak, dan syaratnya")
    harga_grosir: IsianInfo = None
    pesan_barang: IsianInfo = Field(None, description="Bisa memesankan barang yang tidak ada di toko atau tidak")
    isi_angkutan: IsianInfo = Field(None, description="Contoh: satu pikap pasir sekitar 1 m3")


class InfoToko(InfoTokoBaru):
    diubah_pada: datetime | None = Field(description="null = belum pernah diisi")
    lokasi_terbaca: str | None = Field(description="Tempat yang terbaca dari alamat, dipakai menghitung jarak kirim")


class Koordinat(BaseModel):
    lintang: float
    bujur: float


class EtalaseBaru(Masukan):
    penawaran: Annotated[str, StringConstraints(strip_whitespace=True, max_length=200)] | None = None
    nomor_wa_toko: Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)] | None = None
    lintang: float | None = Field(None, ge=-90, le=90, allow_inf_nan=False)
    bujur: float | None = Field(None, ge=-180, le=180, allow_inf_nan=False)

    @field_validator("penawaran", mode="after")
    @classmethod
    def _kosong_ke_none(cls, v: str | None) -> str | None:
        return v or None

    @field_validator("nomor_wa_toko", mode="after")
    @classmethod
    def _normalkan_wa(cls, v: str | None) -> str | None:
        if not v:
            return None
        angka = re.sub(r"[+\s\-()]", "", v)
        if angka.startswith("0"):
            angka = "62" + angka[1:]
        if not re.fullmatch(r"\d{8,15}", angka):
            raise ValueError("Nomor WhatsApp harus berisi 8-15 digit angka.")
        return angka

    @model_validator(mode="after")
    def _cek_koordinat(self):
        if (self.lintang is None) != (self.bujur is None):
            raise ValueError("Lintang dan bujur harus diisi bersamaan atau dikosongkan bersamaan.")
        return self


class Etalase(BaseModel):
    penawaran: str | None = None
    nomor_wa_toko: str | None = None
    foto_toko: str | None = None
    lintang: float | None = None
    bujur: float | None = None
    diubah_pada: datetime | None = None
    koordinat_bawaan: Koordinat | None = None


class StokMasuk(Item):
    jenis: Literal["masuk", "retur"] = "masuk"
    catatan: Teks | None = None


class Opname(Masukan):
    product_id: IdBody
    jumlah_hitung: Annotated[Decimal, Field(ge=0, le=10**7, decimal_places=3)]
    alasan: Teks


class Penjualan(Masukan):
    items: Annotated[list[Item], Field(min_length=1, max_length=50)]
    uang_diterima: Rupiah | None = None
    metode_bayar: Literal["toko", "transfer", "bon"] = "toko"
    pengambilan: Literal["ambil", "antar"] = "ambil"
    ongkir: Rupiah | None = None
    alamat: Teks | None = None
    customer_id: IdBody | None = None
    nama_customer: Teks | None = None
    nomor_wa: Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)] | None = None
    ref_mutasi: Teks | None = None
    nominal_dp: RupiahPositif | None = None
    kunci: Kunci = None


class KirimNota(Masukan):
    nomor_wa: Annotated[str, StringConstraints(strip_whitespace=True, max_length=30)] | None = None


class BayarBon(Masukan):
    jumlah: RupiahPositif
    kunci: Kunci = None


class KoreksiBon(Alasan):
    jumlah: RupiahPositif
    kesalahan_toko: bool = Field(False, description="Wajib true")


class UbahPelanggan(Masukan):
    nama: Teks | None = None
    limit_bon: Rupiah | None = None


class Balasan(Masukan):
    pesan: Teks


# --- Response ---

class Error(BaseModel):
    class Isi(BaseModel):
        kode: str
        pesan: str
        detail: Any = None
    error: Isi


class UserKeluar(BaseModel):
    id: int
    username: str
    role: Literal["admin", "supir"]
    nama: str


class HasilLogin(BaseModel):
    token: str
    kedaluwarsa: datetime
    user: UserKeluar


class Order(BaseModel):
    id: int
    created_at: datetime
    customer_id: int | None
    sumber: str
    status: StatusOrder
    metode_bayar: str
    pengambilan: str
    alamat: str | None
    ongkir: int
    ongkir_diisi: bool = Field(description="false = admin belum mengisi ongkirnya, jadi total baru berisi harga barang")
    total: int = Field(description="Barang + ongkir, belum termasuk kode_unik")
    kode_unik: int | None
    batas_waktu: datetime | None
    perlu_cek_mutasi: bool
    alasan_batal: str | None
    disetujui_pada: datetime | None
    siap_pada: datetime | None
    selesai_pada: datetime | None


class ItemKeluar(BaseModel):
    product_id: int
    nama: str
    merek: str
    satuan: str
    jumlah: float
    harga_satuan: int
    harga_khusus: bool = Field(False, description="Harga yang disepakati admin untuk order ini, bukan harga toko")


class PelangganRingkas(BaseModel):
    id: int
    nomor_wa: str
    nama: str | None


class Pelanggan(PelangganRingkas):
    alamat: str | None
    limit_bon: int
    tunggakan: int
    jumlah_order: int


class PesanChat(BaseModel):
    id: str = Field(description="Unik di seluruh riwayat, misalnya masuk-12 atau keluar-30")
    waktu: datetime
    pengirim: Literal["customer", "ai", "admin", "sistem"] = Field(
        description="ai = balasan bot; sistem = pesan otomatis seperti tagihan dan kabar kirim")
    jenis: str = Field(description="customer: teks, foto, suara, lain. Selain itu jenis notifikasinya, misalnya order_disetujui")
    isi: str
    lampiran: str | None = Field(description="Path untuk /api/files, atau URL dari penyedia WhatsApp")
    status_kirim: str | None = Field(description="antre, mengirim, terkirim, simulasi, gagal. Kosong untuk pesan customer")


class RingkasanBon(BaseModel):
    limit_bon: int
    tunggakan: int
    lewat_jatuh_tempo: int
    belum_selesai: int = Field(description="Total order bon lain yang masih berjalan, belum jadi utang")
    lewat_limit: int = Field(description="Kelebihan dari limit kalau order ini ikut dihitung. 0 = masih dalam limit")


class Pembayaran(BaseModel):
    nominal: int
    nominal_masuk: int | None
    status: str
    bukti_path: str | None = Field(description="Buka lewat GET /api/files/{path}")
    link_kedaluwarsa: datetime | None = Field(description="Batas berlaku link upload bukti; null kalau tanpa link")
    link_percobaan: int = Field(description="Jumlah upload lewat link saat ini, termasuk yang gagal")
    ref_mutasi: str | None
    diverifikasi_oleh: int | None
    lunas_pada: datetime | None
    refund_pada: datetime | None
    catatan: str | None


class Pengiriman(BaseModel):
    id: int
    supir_id: int
    replacement_id: int | None = Field(description="Terisi kalau ini kiriman barang pengganti")
    jadwal: datetime
    status: str
    foto_path: str | None
    catatan_gagal: str | None
    tiba_dari: datetime | None = Field(description="Awal perkiraan jam tiba, dihitung saat supir berangkat. Bisa null")
    tiba_sampai: datetime | None = Field(description="Akhir perkiraan jam tiba")


class Riwayat(BaseModel):
    created_at: datetime
    aktor: str
    aksi: str
    sebelum: Any
    sesudah: Any


class Rencana(BaseModel):
    id: int
    created_at: datetime
    diubah_pada: datetime
    customer_id: int
    nama_customer: str | None
    nomor_customer: str
    tujuan: str
    status: Literal["aktif", "selesai", "dihentikan"]
    versi: int = Field(description="Naik setiap kali rencana disusun ulang")
    luas_m2: Decimal | None
    jenis_bata: str | None
    budget: int | None = Field(description="Sudah termasuk ongkir")
    order_id: int | None
    status_order: str | None = Field(description="Status order saat ini; draf tetap menunggu SETUJU dan admin")


class LangkahRencana(BaseModel):
    versi: int
    urutan: int
    jenis: str
    alasan: str = Field(description="Ditulis AI saat menyusun rencana")
    status: Literal["menunggu", "selesai", "gagal", "diubah"] = Field(description="Ditulis sistem dari hasil langkahnya")
    hasil: Any = Field(description="Hasil langkah; null kalau belum pernah dijalankan")
    alasan_ubah: str | None
    dijalankan_pada: datetime | None
    agent_log_id: int | None = Field(description="Bukti pemanggilan tool, lihat GET /api/log-agen")


class RencanaDetail(Rencana):
    catatan: str
    langkah: list[LangkahRencana] = Field(description="Semua versi, urut versi lalu urutan")


class Perjalanan(BaseModel):
    """Perkiraan dari toko ke desa atau kecamatan tujuan."""
    tujuan: str = Field(description="Tempat yang terbaca dari alamat, misalnya Desa Karehkel, Kecamatan Leuwiliang")
    km: int
    menit_dari: Annotated[int, BeforeValidator(round)]
    menit_sampai: Annotated[int, BeforeValidator(round)]


class SaranOngkir(BaseModel):
    nominal: int
    sumber: Literal["pelanggan", "daerah", "tarif"] = Field(
        description="Ongkir terakhir pelanggan ini, yang paling sering ke daerah itu, atau tarif di pengaturan")


class UtangOrder(BaseModel):
    jumlah: int
    sisa: int
    jatuh_tempo: date


class OrderDetail(Order):
    items: list[ItemKeluar]
    customer: PelangganRingkas | None
    bon: RingkasanBon | None = Field(description="Bahan keputusan admin untuk metode bon")
    utang: UtangOrder | None = Field(description="Bon yang tercatat untuk order ini. Sisanya dipakai di nota")
    pembayaran: Pembayaran | None
    pengiriman: list[Pengiriman]
    riwayat: list[Riwayat]
    saran_ongkir: SaranOngkir | None = Field(description="Angka awal untuk admin. null kecuali order antar yang menunggu admin")
    perjalanan: Perjalanan | None = Field(description="Untuk order antar yang belum selesai. null = daerahnya tidak terbaca")


class OrderDiserahkan(Order):
    kembalian: int


class HasilKasir(OrderDiserahkan):
    nota: str


class Nota(BaseModel):
    nota: str


class ItemPenggantian(BaseModel):
    product_id: int
    nama: str
    merek: str
    satuan: str
    jumlah: float
    kembali_layak: float
    kembali_rusak: float


class Penggantian(BaseModel):
    id: int
    created_at: datetime
    order_id: int
    alasan: str
    alamat: str | None
    status: Literal["diproses", "selesai", "batal"]
    selesai_pada: datetime | None
    alasan_batal: str | None
    items: list[ItemPenggantian]
    pengiriman: list[Pengiriman]


class Tugas(Pengiriman):
    order_id: int
    alamat: str | None
    nama_customer: str | None
    nomor_customer: str | None
    items: list[ItemKeluar]


class Produk(BaseModel):
    id: int
    nama: str
    merek: str
    kategori: str
    spesifikasi: str
    kegunaan: str
    satuan: str
    berat_kg: float | None
    harga: int
    aktif: bool
    foto_path: str | None = None
    jumlah_fisik: float
    jumlah_ditahan: float
    tersedia: float
    stok_minimum: float


class Stok(BaseModel):
    product_id: int
    jumlah_fisik: float
    jumlah_ditahan: float
    stok_minimum: float
    pelanggan_dikabari: int = Field(0, description="Pelanggan yang menunggu barang ini dan baru saja dikabari")


class Bon(BaseModel):
    id: int
    created_at: datetime
    customer_id: int
    nomor_wa: str
    nama: str | None
    order_id: int
    jumlah: int
    sisa: int
    jatuh_tempo: date


class Pengingat(BaseModel):
    id: int
    created_at: datetime
    debt_id: int
    isi_draf: str
    status: str


class SaranRestok(BaseModel):
    id: int
    created_at: datetime
    product_id: int
    jumlah_saran: float
    status: str
    terjual: float | None = Field(description="Terjual selama hari_data. null = data penjualan belum cukup, saran memakai batas minimal")
    hari_data: int | None
    sisa_hari: int | None = Field(description="Perkiraan habis dalam sekian hari, dihitung saat saran dibuat atau diperbarui pagi itu")


class Notifikasi(BaseModel):
    id: int
    created_at: datetime
    tujuan: str
    jenis: str
    isi: str
    status_kirim: str
    percobaan: int
    galat: str | None
    customer_id: int | None
    ref_type: str | None
    ref_id: int | None
    lampiran: str | None
    dibalas_pada: datetime | None


class LogAgen(BaseModel):
    id: int
    created_at: datetime
    customer_id: int | None
    tool: str
    argumen: Any
    hasil: Any
    durasi: int
