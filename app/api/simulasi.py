from typing import Annotated

from fastapi import APIRouter, Depends, Form, UploadFile
from pydantic import BaseModel, Field

from app import simulasi
from app.berkas import MAKS_BYTE
from app.config import pengaturan
from app.galat import Galat

router = APIRouter(prefix="/simulasi", tags=["Simulasi WhatsApp"], dependencies=[Depends(simulasi.wajib_tidak_publik)])
Nomor = Annotated[str, Field(pattern=r"^62\d{8,13}$", examples=["6281234567890"])]


class Pesan(BaseModel):
    nomor: Nomor
    pesan: Annotated[str, Field(max_length=2000)]


class Keluar(BaseModel):
    id: int
    jenis: str
    isi: str


def _bukan_owner(nomor: str) -> None:
    """Endpoint ini tanpa login, sedangkan chat owner bisa mengubah stok. Untuk mencobanya pakai python -m app.simulasi."""
    if nomor == pengaturan().admin_wa:
        raise Galat("nomor_owner", "Nomor owner tidak bisa dicoba dari sini.", 403)


@router.post("/chat", response_model=list[Keluar])
def chat(isi: Pesan):
    """Berpura-pura menjadi customer. Tanpa login, dan mati (404) kalau WA_MODE=fonnte atau PUBLIC_BASE_URL berisi alamat https."""
    _bukan_owner(isi.nomor)
    return simulasi.kirim(isi.nomor, isi.pesan)


@router.post("/foto", response_model=list[Keluar])
def foto(nomor: Annotated[Nomor, Form()], foto: UploadFile, keterangan: Annotated[str, Form(max_length=500)] = ""):
    _bukan_owner(nomor)
    return simulasi.kirim(nomor, keterangan, foto.file.read(MAKS_BYTE + 1))


@router.get("/pesan", response_model=list[Keluar])
def pesan(nomor: Nomor, setelah_id: int = 0):
    """Semua pesan yang akan diterima nomor ini, termasuk tagihan dan kabar status."""
    return simulasi.pesan_keluar(nomor, setelah_id)
