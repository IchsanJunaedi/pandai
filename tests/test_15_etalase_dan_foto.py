import io
import secrets

import pytest
from PIL import Image

from app import berkas
from app.config import FOLDER_UPLOAD
from app.galat import Galat
from tests.test_3_api import api, kode  # noqa: F401


def _buat_gambar(fmt: str, mode: str = "RGB", exif: bytes | None = None) -> bytes:
    buf = io.BytesIO()
    img = Image.new(mode, (32, 24), (10, 120, 80, 128) if "A" in mode else (10, 120, 80))
    kwargs = {"exif": exif} if exif else {}
    img.save(buf, format=fmt, **kwargs)
    return buf.getvalue()


def test_simpan_gambar_admin_konversi_jpg_png_webp_dan_tolak_rusak():
    exif = Image.Exif()
    exif[0x010F] = "Kamera Rahasia"
    sampel = [
        ("produk", _buat_gambar("JPEG", "RGB", exif.tobytes())),
        ("produk", _buat_gambar("PNG", "RGBA")),
        ("toko", _buat_gambar("WEBP", "RGBA")),
    ]
    dibuat = []
    try:
        for folder, data in sampel:
            rel = berkas.simpan_gambar_admin(data, folder)
            dibuat.append(rel)
            assert rel.startswith(f"{folder}/") and rel.endswith(".jpg")
            with Image.open(FOLDER_UPLOAD / rel) as hasil:
                assert hasil.format == "JPEG"
                assert hasil.mode == "RGB"
                assert len(hasil.getexif()) == 0
    finally:
        for rel in dibuat:
            berkas.hapus(rel)

    for isi, kode_err, status in [
        (b"bukan gambar", "jenis_file_ditolak", 415),
        (b"\xff\xd8\xff\xe0rusak", "foto_rusak", 415),
        (b"\x00\x00\x00\x18ftypheic" + b"0" * 32, "format_heic", 415),
        (b"\xff\xd8\xff\xe0" + b"0" * berkas.MAKS_BYTE, "file_terlalu_besar", 413),
    ]:
        with pytest.raises(Galat) as err:
            berkas.simpan_gambar_admin(isi, "produk")
        assert (err.value.status, err.value.kode) == (status, kode_err)


def test_publik_files_hanya_izinkan_produk_dan_toko(api):
    token = secrets.token_hex(8)
    rel_ok = [f"produk/tes-{token}.jpg", f"toko/tes-{token}.jpg"]
    rel_privat = [f"bukti/tes-{token}.jpg", f"kirim/tes-{token}.jpg", f"chat/tes-{token}.jpg"]
    isi = _buat_gambar("JPEG")
    try:
        for rel in rel_ok + rel_privat:
            tujuan = FOLDER_UPLOAD / rel
            tujuan.parent.mkdir(parents=True, exist_ok=True)
            tujuan.write_bytes(isi)

        for rel in rel_ok:
            r = api.get(f"/api/publik/files/{rel}")
            assert r.status_code == 200
            assert r.content == isi
            assert r.headers["x-content-type-options"] == "nosniff"
            assert "public" in r.headers["cache-control"]

        for jalur in [*rel_privat, f"produk/../{rel_privat[0]}", "../.env", "%2e%2e/.env", "produk/../../.env", ".gitkeep", ""]:
            r = api.get(f"/api/publik/files/{jalur}")
            assert r.status_code == 404 and "POSTGRES" not in r.text
    finally:
        for rel in rel_ok + rel_privat:
            berkas.hapus(rel)
