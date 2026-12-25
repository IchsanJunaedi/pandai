"""Simpan dan baca foto. Jenis file dilihat dari isinya, bukan dari nama atau header."""
import secrets
from pathlib import Path

from app.config import FOLDER_UPLOAD
from app.galat import Galat, tidak_ada

MAKS_BYTE = 5 * 1024 * 1024


def _ekstensi(isi: bytes) -> str | None:
    if isi.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if isi.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if isi[:4] == b"RIFF" and isi[8:12] == b"WEBP":
        return "webp"
    return None


def simpan_foto(isi: bytes, folder: str) -> str:
    """Mengembalikan path relatif, misalnya 'bukti/ab12.jpg'. Nama file asli tidak dipakai."""
    if len(isi) > MAKS_BYTE:
        raise Galat("file_terlalu_besar", "Ukuran foto maksimal 5 MB.", 413)
    if not (eks := _ekstensi(isi)):
        raise Galat("jenis_file_ditolak", "Hanya menerima foto JPG, PNG, atau WEBP.", 415)
    relatif = f"{folder}/{secrets.token_hex(16)}.{eks}"
    tujuan = FOLDER_UPLOAD / relatif
    tujuan.parent.mkdir(parents=True, exist_ok=True)
    tujuan.write_bytes(isi)
    return relatif


def lokasi_aman(relatif: str) -> Path:
    """Cegah path traversal: hasil akhirnya harus tetap di dalam uploads/."""
    akar = FOLDER_UPLOAD.resolve()
    try:
        p = (akar / relatif).resolve()
    except (ValueError, OSError):
        raise tidak_ada("File") from None
    if not p.is_relative_to(akar) or not p.is_file() or p.name.startswith("."):
        raise tidak_ada("File")
    return p
