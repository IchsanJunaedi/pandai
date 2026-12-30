"""Simpan dan baca foto. Jenis file dilihat dari isinya, bukan dari nama atau header."""
import io
import math
import secrets
import threading
from pathlib import Path
from typing import Literal

from PIL import Image, ImageOps

from app.config import FOLDER_UPLOAD
from app.galat import Galat, tidak_ada

MAKS_BYTE = 5 * 1024 * 1024
MAKS_UNGGAH = 15 * 1024 * 1024   # foto asli iPhone bisa lebih dari 5 MB; hasil simpanannya tetap di bawah MAKS_BYTE
MAKS_PIKSEL = 60_000_000         # kamera 48 MP masih masuk
PIKSEL_SIMPAN = 6_000_000
MEREK_HEIF = {b"heic", b"heix", b"heim", b"heis", b"hevc", b"hevx", b"mif1", b"msf1", b"avif"}
_buka_gambar = threading.BoundedSemaphore(2)  # membuka gambar besar memakan memori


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


def _olah(isi: bytes) -> bytes:
    """Buka gambarnya sungguhan lalu simpan ulang sebagai JPEG kecil. Lokasi, data EXIF, dan isi tempelan ikut hilang."""
    with Image.open(io.BytesIO(isi), formats=["JPEG", "PNG", "WEBP"]) as g:
        if g.width * g.height > MAKS_PIKSEL:
            raise Galat("gambar_terlalu_besar", "Resolusi foto terlalu besar. Coba kirim screenshot dari foto itu.", 413)
        # Dibatasi jumlah pikselnya, bukan sisi terpanjang, supaya screenshot panjang tetap terbaca.
        skala = min(1, math.sqrt(PIKSEL_SIMPAN / (g.width * g.height)))
        ukuran = max(1, round(g.width * skala)), max(1, round(g.height * skala))
        g.draft("RGB", ukuran)
        icc = g.info.get("icc_profile") if g.mode == "RGB" else None
        g.load()
        arah = ImageOps.exif_transpose(g)  # foto HP tegak sering tersimpan miring
        if arah.width != arah.height and (arah.width > arah.height) != (g.width > g.height):
            ukuran = ukuran[::-1]
        if arah.mode in ("RGBA", "LA", "PA") or "transparency" in arah.info:
            arah = arah.convert("RGBA")
            latar = Image.new("RGB", arah.size, "white")
            latar.paste(arah, mask=arah.getchannel("A"))
            arah = latar
        hasil = arah.convert("RGB").resize(ukuran, Image.Resampling.LANCZOS)
    keluar = io.BytesIO()
    hasil.info.clear()
    hasil.save(keluar, "JPEG", quality=88, icc_profile=icc)
    return keluar.getvalue()


def _simpan_gambar_bersih(
    isi: bytes,
    folder: str,
    maks_byte: int,
    ekstensi_izin: tuple[str, ...],
    pesan_ditolak: str,
    pesan_rusak: str,
) -> str:
    if len(isi) > maks_byte:
        raise Galat("file_terlalu_besar", f"Ukuran foto maksimal {maks_byte // 1024 ** 2} MB.", 413)
    if isi[4:8] == b"ftyp" and isi[8:12] in MEREK_HEIF:
        raise Galat("format_heic", "Foto ini berformat HEIC, format bawaan iPhone, yang belum bisa kami terima. "
                                   "Buka fotonya, ambil screenshot, lalu unggah screenshot itu.", 415)
    if _ekstensi(isi) not in ekstensi_izin:
        raise Galat("jenis_file_ditolak", pesan_ditolak, 415)
    try:
        with _buka_gambar:
            bersih = _olah(isi)
    except (OSError, ValueError, SyntaxError, Image.DecompressionBombError):
        raise Galat("foto_rusak", pesan_rusak, 415) from None
    return simpan_foto(bersih, folder)


def simpan_bukti(isi: bytes) -> str:
    """Bukti bayar dari halaman upload yang terbuka untuk umum, jadi pemeriksaannya lebih ketat dari simpan_foto."""
    return _simpan_gambar_bersih(
        isi,
        "bukti",
        MAKS_UNGGAH,
        ("jpg", "png"),
        "File ini bukan foto JPG atau PNG. Coba kirim screenshot bukti transfernya.",
        "Fotonya tidak bisa dibuka, mungkin rusak atau belum terunduh penuh. "
        "Coba kirim screenshot bukti transfernya.",
    )


def simpan_gambar_admin(isi: bytes, folder: Literal["produk", "toko"]) -> str:
    """Simpan foto produk atau foto toko dari admin setelah dibersihkan metadata EXIF-nya."""
    return _simpan_gambar_bersih(
        isi,
        folder,
        MAKS_BYTE,
        ("jpg", "png", "webp"),
        "Hanya menerima foto JPG, PNG, atau WEBP.",
        "Fotonya tidak bisa dibuka atau rusak. Coba pilih file gambar lain.",
    )


def hapus(relatif: str) -> None:
    (FOLDER_UPLOAD / relatif).unlink(missing_ok=True)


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
