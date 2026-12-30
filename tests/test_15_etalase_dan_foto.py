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


def test_etalase_terpisah_dari_info_toko_dan_ai(api, db):
    from app import info_toko
    from app.config import aturan_toko

    assert kode(api.get("/api/etalase")) == (401, "belum_login")
    assert kode(api.get("/api/etalase", headers=api.masuk("supir1"))) == (403, "tidak_berhak")
    h = api.masuk("admin")

    est = aturan_toko()["estimasi_tiba"]
    awal = api.get("/api/etalase", headers=h).json()
    assert awal == {
        "penawaran": None,
        "nomor_wa_toko": None,
        "foto_toko": None,
        "lintang": None,
        "bujur": None,
        "diubah_pada": None,
        "koordinat_bawaan": {"lintang": float(est["toko_lintang"]), "bujur": float(est["toko_bujur"])},
    }

    dibuat: list[str] = []
    try:
        r_foto = api.post("/api/etalase/foto", headers=h, files={"foto": ("toko.png", _buat_gambar("PNG", "RGBA"), "image/png")})
        assert r_foto.status_code == 200
        foto1 = r_foto.json()["foto_toko"]
        assert foto1 and foto1.startswith("toko/") and (FOLDER_UPLOAD / foto1).is_file()
        dibuat.append(foto1)

        r_simpan = api.put(
            "/api/etalase",
            headers=h,
            json={
                "penawaran": "  Material lengkap siap antar cepat.  ",
                "nomor_wa_toko": "0812-3456-7890",
                "lintang": -6.55,
                "bujur": 106.60,
            },
        )
        assert r_simpan.status_code == 200
        d = r_simpan.json()
        assert d["penawaran"] == "Material lengkap siap antar cepat."
        assert d["nomor_wa_toko"] == "6281234567890"
        assert d["foto_toko"] == foto1
        assert (d["lintang"], d["bujur"]) == (-6.55, 106.60)
        assert d["diubah_pada"]

        # Info AI tetap kosong dan tidak tercampur key etalase
        ai_info = api.get("/api/info-toko", headers=h).json()
        assert not any(ai_info.values())
        with db() as c:
            teks_ai = info_toko.untuk_ai(c)
        assert "foto_toko" not in teks_ai and "penawaran" not in teks_ai and "6281234567890" not in teks_ai

        # Mengubah info AI tidak menghapus data etalase
        assert api.put("/api/info-toko", headers=h, json={"alamat": "Jl. Raya Jambu No.15"}).status_code == 200
        assert api.get("/api/etalase", headers=h).json()["penawaran"] == "Material lengkap siap antar cepat."
        assert api.get("/api/etalase", headers=h).json()["foto_toko"] == foto1

        # Ganti foto toko: foto lama terhapus di disk
        r_foto2 = api.post("/api/etalase/foto", headers=h, files={"foto": ("toko2.webp", _buat_gambar("WEBP"), "image/webp")})
        assert r_foto2.status_code == 200
        foto2 = r_foto2.json()["foto_toko"]
        assert foto2 and foto2 != foto1 and (FOLDER_UPLOAD / foto2).is_file()
        assert not (FOLDER_UPLOAD / foto1).exists()
        dibuat.append(foto2)

        # Hapus foto toko
        r_del = api.delete("/api/etalase/foto", headers=h)
        assert r_del.status_code == 200
        assert r_del.json()["foto_toko"] is None
        assert r_del.json()["nomor_wa_toko"] == "6281234567890"
        assert not (FOLDER_UPLOAD / foto2).exists()

        # Log admin mencatat keterangan bahasa Indonesia
        logs = api.get("/api/log-admin", headers=h).json()["data"]
        aksi_ket = {x["aksi"]: x["keterangan"] for x in logs}
        assert aksi_ket.get("ubah_etalase") == "Mengubah pengaturan etalase"
        assert aksi_ket.get("ubah_foto_toko") == "Mengunggah foto toko"
        assert aksi_ket.get("hapus_foto_toko") == "Menghapus foto toko"
    finally:
        for rel in dibuat:
            berkas.hapus(rel)


def test_etalase_menolak_input_tidak_valid(api):
    h = api.masuk("admin")
    r_ok = api.post("/api/etalase/foto", headers=h, files={"foto": ("ok.jpg", _buat_gambar("JPEG"), "image/jpeg")})
    foto_awal = r_ok.json()["foto_toko"]
    try:
        for isi in (
            {"lintang": -6.5},
            {"bujur": 106.6},
            {"lintang": 95, "bujur": 106.6},
            {"lintang": -6.5, "bujur": 190},
            {"nomor_wa_toko": "abc123"},
            {"nomor_wa_toko": "123"},
            {"penawaran": "x" * 201},
            {"ekstra": 1},
        ):
            assert kode(api.put("/api/etalase", headers=h, json=isi)) == (422, "input_tidak_valid"), isi

        assert kode(api.post("/api/etalase/foto", headers=h, files={"foto": ("a.txt", b"bukan", "text/plain")})) == (
            415,
            "jenis_file_ditolak",
        )
        assert kode(
            api.post(
                "/api/etalase/foto",
                headers=h,
                files={"foto": ("besar.jpg", b"\xff\xd8\xff\xe0" + b"0" * berkas.MAKS_BYTE, "image/jpeg")},
            )
        ) == (413, "file_terlalu_besar")
        assert api.get("/api/etalase", headers=h).json()["foto_toko"] == foto_awal
    finally:
        if foto_awal:
            berkas.hapus(foto_awal)


def test_unggah_ganti_dan_hapus_foto_produk(api, db):
    h = api.masuk("admin")
    supir = api.masuk("supir1")
    dibuat: list[str] = []
    try:
        assert kode(api.post("/api/produk/999999/foto", headers=h, files={"foto": ("a.png", _buat_gambar("PNG"), "image/png")})) == (
            404,
            "tidak_ditemukan",
        )
        assert kode(api.delete("/api/produk/999999/foto", headers=h)) == (404, "tidak_ditemukan")
        assert kode(api.post("/api/produk/1/foto", headers=supir, files={"foto": ("a.png", _buat_gambar("PNG"), "image/png")})) == (
            403,
            "tidak_berhak",
        )
        assert kode(api.post("/api/produk/1/foto", headers=h, files={"foto": ("a.txt", b"jahat", "text/plain")})) == (
            415,
            "jenis_file_ditolak",
        )

        r1 = api.post("/api/produk/1/foto", headers=h, files={"foto": ("p1.png", _buat_gambar("PNG", "RGBA"), "image/png")})
        assert r1.status_code == 200
        foto1 = r1.json()["foto_path"]
        assert foto1 and foto1.startswith("produk/") and (FOLDER_UPLOAD / foto1).is_file()
        dibuat.append(foto1)
        assert api.get(f"/api/publik/files/{foto1}").status_code == 200

        # Daftar produk admin ikut mengembalikan foto_path
        daftar = api.get("/api/produk?cari=Semen+Portland+50+kg&per_halaman=10", headers=h).json()["data"]
        p1 = next(x for x in daftar if x["id"] == 1)
        assert p1["foto_path"] == foto1

        # Ganti foto: path baru berbeda dan file lama dihapus
        r2 = api.post("/api/produk/1/foto", headers=h, files={"foto": ("p2.jpg", _buat_gambar("JPEG"), "image/jpeg")})
        assert r2.status_code == 200
        foto2 = r2.json()["foto_path"]
        assert foto2 and foto2 != foto1 and (FOLDER_UPLOAD / foto2).is_file()
        assert not (FOLDER_UPLOAD / foto1).exists()
        dibuat.append(foto2)

        # Hapus foto produk
        r_del = api.delete("/api/produk/1/foto", headers=h)
        assert r_del.status_code == 200 and r_del.json()["foto_path"] is None
        assert not (FOLDER_UPLOAD / foto2).exists()

        logs = api.get("/api/log-admin", headers=h).json()["data"]
        by_aksi = {x["aksi"]: x["keterangan"] for x in logs}
        assert by_aksi["ubah_foto_produk"].startswith("Mengunggah foto produk ")
        assert by_aksi["hapus_foto_produk"].startswith("Menghapus foto produk ")
    finally:
        for rel in dibuat:
            berkas.hapus(rel)


def test_beranda_publik_sembunyikan_angka_stok_dan_sertakan_etalase(api, db):
    h = api.masuk("admin")
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=200, jumlah_ditahan=0, stok_minimum=40 WHERE product_id=1")
        c.execute("UPDATE stocks SET jumlah_fisik=10, jumlah_ditahan=0, stok_minimum=40 WHERE product_id=2")
        c.execute("UPDATE stocks SET jumlah_fisik=0, jumlah_ditahan=0 WHERE product_id=3")
        c.execute("UPDATE products SET aktif=false WHERE id=4")

    from app.config import aturan_toko
    est = aturan_toko()["estimasi_tiba"]
    # Koordinat fallback ke config_toko.toml bila etalase belum diisi
    awal = api.get("/api/publik/beranda").json()
    assert awal["nama_toko"] == "TB Sinar Jaya"
    assert awal["koordinat"] == {"lintang": float(est["toko_lintang"]), "bujur": float(est["toko_bujur"])}
    assert "ringkasan" not in awal

    assert api.put(
        "/api/info-toko",
        headers=h,
        json={"alamat": "Jl. Raya Jambu No.15", "jam_buka": "07.00-16.00", "wilayah_antar": "Leuwisadeng"},
    ).status_code == 200
    assert api.put(
        "/api/etalase",
        headers=h,
        json={"penawaran": "Kirim cepat hari ini", "nomor_wa_toko": "081299990000", "lintang": -6.554, "bujur": 106.601},
    ).status_code == 200

    res = api.get("/api/publik/beranda").json()
    assert res["penawaran"] == "Kirim cepat hari ini"
    assert res["nomor_wa"] == "6281299990000"
    assert res["alamat"] == "Jl. Raya Jambu No.15"
    assert res["jam_buka"] == "07.00-16.00"
    assert res["wilayah_antar"] == "Leuwisadeng"
    assert res["koordinat"] == {"lintang": -6.554, "bujur": 106.601}
    assert "ringkasan" not in res

    by_id = {p["id"]: p for p in res["produk"]}
    assert 4 not in by_id
    assert by_id[1]["status"] == "tersedia"
    assert by_id[2]["status"] == "terbatas"
    assert by_id[3]["status"] == "habis"
    for item in res["produk"]:
        assert set(item) == {"id", "nama", "merek", "kategori", "satuan", "harga", "foto_path", "status"}

    terbatas = api.get("/api/publik/beranda?status=terbatas").json()["produk"]
    assert any(p["id"] == 2 for p in terbatas) and all(p["status"] == "terbatas" for p in terbatas)
    assert api.get("/api/publik/beranda?cari=%25").json()["produk"] == []
    assert kode(api.get("/api/publik/beranda?status=tidak_valid")) == (422, "input_tidak_valid")
