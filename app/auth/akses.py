"""Dependency FastAPI untuk memeriksa login dan role."""
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.auth.service import user_dari_token
from app.db import transaksi
from app.galat import Galat

_bearer = HTTPBearer(auto_error=False)


def token_masuk(kredensial: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)]) -> str:
    if not kredensial:
        raise Galat("belum_login", "Login dulu.", 401)
    return kredensial.credentials


def pengguna(token: Annotated[str, Depends(token_masuk)]) -> dict:
    with transaksi() as conn:
        user = user_dari_token(conn, token)
    if not user:
        raise Galat("sesi_tidak_valid", "Sesi tidak valid atau kedaluwarsa. Login lagi.", 401)
    return user


def _wajib(role: str):
    def cek(user: Annotated[dict, Depends(pengguna)]) -> dict:
        if user["role"] != role:
            raise Galat("tidak_berhak", f"Hanya untuk {role}.", 403)
        return user
    return cek


Pengguna = Annotated[dict, Depends(pengguna)]
Admin = Annotated[dict, Depends(_wajib("admin"))]
Supir = Annotated[dict, Depends(_wajib("supir"))]
