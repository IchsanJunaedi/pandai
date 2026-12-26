"""Login buatan sendiri: password argon2, token acak yang di database hanya disimpan hash-nya."""
import hashlib
import ipaddress
import secrets
import threading
import time
from datetime import timedelta

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerifyMismatchError

from app.audit import catat
from app.galat import Galat

UMUR_SESI = timedelta(hours=12)
MAKS_GAGAL, JENDELA_DETIK = 5, 900
_hasher = PasswordHasher()
_hash_palsu = _hasher.hash(secrets.token_hex(8))
_gagal: dict[tuple[str, str], list[float]] = {}  # (username, jaringan), di memori; reset saat server restart
_kunci_gagal = threading.Lock()


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def _jaringan(alamat: str) -> str:
    """Satu pelanggan internet IPv6 punya sangat banyak alamat, jadi yang dihitung 64 bit depannya."""
    try:
        ip = ipaddress.ip_address(alamat)
    except ValueError:
        return alamat
    return str(ipaddress.ip_network((ip, 64), strict=False)) if ip.version == 6 else str(ip)


def _hitung_percobaan(kunci: tuple[str, str]) -> None:
    """Dihitung SEBELUM password diperiksa, supaya banyak tebakan yang dikirim serempak tidak lolos dari batas."""
    kini = time.monotonic()
    with _kunci_gagal:
        for lama, waktu in list(_gagal.items()):  # username acak tidak boleh menumpuk di memori
            if kini - waktu[-1] >= JENDELA_DETIK:
                del _gagal[lama]
        riwayat = [t for t in _gagal.get(kunci, []) if kini - t < JENDELA_DETIK]
        if len(riwayat) >= MAKS_GAGAL:
            raise Galat("terlalu_banyak_percobaan", "Terlalu banyak percobaan. Coba lagi 15 menit lagi.", 429)
        _gagal[kunci] = [*riwayat, kini]


def login(conn, username: str, password: str, alamat: str) -> dict:
    # Per username DAN alamat pengirim, supaya orang iseng tidak bisa mengunci admin dari tempat lain.
    kunci = username, _jaringan(alamat)
    _hitung_percobaan(kunci)
    u = conn.execute("SELECT * FROM users WHERE username=%s AND aktif", (username,)).fetchone()
    try:
        # Tetap memverifikasi hash palsu supaya lama respons tidak membocorkan username yang ada.
        cocok = _hasher.verify(u["password_hash"] if u else _hash_palsu, password) and u is not None
    except (VerifyMismatchError, InvalidHashError):
        cocok = False
    if not cocok:
        raise Galat("login_gagal", "Username atau password salah.", 401)
    with _kunci_gagal:
        _gagal.pop(kunci, None)
    token = secrets.token_urlsafe(32)
    s = conn.execute("INSERT INTO sessions (user_id, token_hash, kedaluwarsa) VALUES (%s,%s,now()+%s) "
                     "RETURNING kedaluwarsa", (u["id"], _hash_token(token), UMUR_SESI)).fetchone()
    catat(conn, f"user:{u['id']}", "login", "users", u["id"])
    return {"token": token, "kedaluwarsa": s["kedaluwarsa"], "user": u}


def user_dari_token(conn, token: str) -> dict | None:
    return conn.execute(
        "SELECT u.id, u.username, u.role, u.nama FROM sessions s JOIN users u ON u.id=s.user_id "
        "WHERE s.token_hash=%s AND s.kedaluwarsa > now() AND u.aktif", (_hash_token(token),)).fetchone()


def logout(conn, token: str) -> None:
    s = conn.execute("DELETE FROM sessions WHERE token_hash=%s RETURNING user_id", (_hash_token(token),)).fetchone()
    if s:
        catat(conn, f"user:{s['user_id']}", "logout", "users", s["user_id"])
