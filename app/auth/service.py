"""Login buatan sendiri: password argon2, token acak yang di database hanya disimpan hash-nya."""
import hashlib
import secrets
import time
from collections import defaultdict
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

from app.galat import Galat

UMUR_SESI = timedelta(hours=12)
MAKS_GAGAL, JENDELA_DETIK = 5, 900
_hasher = PasswordHasher()
_hash_palsu = _hasher.hash(secrets.token_hex(8))
_gagal: dict[str, list[float]] = defaultdict(list)  # di memori; reset saat server restart


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def login(conn, username: str, password: str) -> dict:
    kini = time.monotonic()
    riwayat = _gagal[username] = [t for t in _gagal[username] if kini - t < JENDELA_DETIK]
    if len(riwayat) >= MAKS_GAGAL:
        raise Galat("terlalu_banyak_percobaan", "Terlalu banyak percobaan. Coba lagi 15 menit lagi.", 429)
    u = conn.execute("SELECT * FROM users WHERE username=%s AND aktif", (username,)).fetchone()
    try:
        # Tetap memverifikasi hash palsu supaya lama respons tidak membocorkan username yang ada.
        cocok = _hasher.verify(u["password_hash"] if u else _hash_palsu, password) and u is not None
    except (VerifyMismatchError, InvalidHashError):
        cocok = False
    if not cocok:
        riwayat.append(kini)
        raise Galat("login_gagal", "Username atau password salah.", 401)
    _gagal.pop(username, None)
    token = secrets.token_urlsafe(32)
    s = conn.execute("INSERT INTO sessions (user_id, token_hash, kedaluwarsa) VALUES (%s,%s,now()+%s) "
                     "RETURNING kedaluwarsa", (u["id"], _hash_token(token), UMUR_SESI)).fetchone()
    return {"token": token, "kedaluwarsa": s["kedaluwarsa"], "user": u}


def user_dari_token(conn, token: str) -> dict | None:
    return conn.execute(
        "SELECT u.id, u.username, u.role, u.nama FROM sessions s JOIN users u ON u.id=s.user_id "
        "WHERE s.token_hash=%s AND s.kedaluwarsa > now() AND u.aktif", (_hash_token(token),)).fetchone()


def logout(conn, token: str) -> None:
    conn.execute("DELETE FROM sessions WHERE token_hash=%s", (_hash_token(token),))
