from typing import Annotated

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse

from app.api.skema import HasilLogin, Login, UserKeluar
from app.auth import service
from app.auth.akses import Admin, Pengguna, token_masuk
from app.berkas import lokasi_aman
from app.db import transaksi
from app.galat import tidak_ada

router = APIRouter()


@router.post("/auth/login", tags=["Akun"], response_model=HasilLogin)
def login(isi: Login, req: Request):
    """Kirim token di header `Authorization: Bearer <token>`. Berlaku 12 jam."""
    with transaksi() as conn:
        return service.login(conn, isi.username, isi.password, req.client.host if req.client else "")


@router.post("/auth/logout", tags=["Akun"], status_code=204)
def logout(_: Pengguna, token: Annotated[str, Depends(token_masuk)]):
    with transaksi() as conn:
        service.logout(conn, token)


@router.get("/auth/me", tags=["Akun"], response_model=UserKeluar)
def saya(user: Pengguna):
    return user


@router.get("/supir", tags=["Akun"], response_model=list[UserKeluar])
def daftar_supir(_: Admin):
    """Pilihan supir untuk aksi siapkan."""
    with transaksi() as conn:
        return conn.execute("SELECT id, username, role, nama FROM users WHERE role='supir' AND aktif ORDER BY nama").fetchall()


@router.get("/files/{path:path}", tags=["File"], response_class=FileResponse)
def file(path: str, user: Pengguna):
    """Admin boleh membuka semua foto; supir hanya foto tugasnya sendiri."""
    if user["role"] != "admin":
        with transaksi() as conn:
            if not conn.execute("SELECT 1 FROM deliveries WHERE foto_path=%s AND supir_id=%s",
                                (path, user["id"])).fetchone():
                raise tidak_ada("File")
    return FileResponse(lokasi_aman(path), headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "private"})
