"""Link upload bukti bayar: halaman publik, jadi yang diuji terutama apa yang TIDAK boleh terjadi."""
import io
import logging
import os
import re
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from app.berkas import MAKS_BYTE, MAKS_UNGGAH, lokasi_aman
from app.config import FOLDER_UPLOAD, Pengaturan, pengaturan
from app.orders import service as order
from app.payments import link
from app.payments import service as bayar
from app.whatsapp import webhook
from tests import bantu as b

DASAR = "https://toko.example"


def gambar(format="JPEG", ukuran=(300, 500), isi=None, **k) -> bytes:
    keluar = io.BytesIO()
    (isi or Image.new("RGB", ukuran, "white")).save(keluar, format, **k)
    return keluar.getvalue()


@pytest.fixture
def web(db, monkeypatch):
    from app.main import app
    monkeypatch.setattr(pengaturan(), "public_base_url", DASAR)
    sebelum = set((FOLDER_UPLOAD / "bukti").glob("*"))
    k = TestClient(app)
    k.db = db
    k.foto_baru = lambda: set((FOLDER_UPLOAD / "bukti").glob("*")) - sebelum
    k.kirim = lambda jalur, isi, nama="a.jpg": k.post(jalur, files={"foto": (nama, isi)})
    yield k
    for f in k.foto_baru():
        f.unlink()


def pesan(db, jenis):
    with db() as c:
        return [r["isi"] for r in c.execute("SELECT isi FROM notifications WHERE jenis=%s ORDER BY id", (jenis,))]


def jalur(db, jenis="order_disetujui"):
    return re.search(re.escape(DASAR) + r"(/bayar/[\w-]{43})(?!\S)", pesan(db, jenis)[-1])[1]


def bukti(db, oid):
    with db() as c:
        return c.execute("SELECT * FROM payments WHERE order_id=%s", (oid,)).fetchone()


def admin(web):
    t = web.post("/api/auth/login", json={"username": "admin", "password": "admin-tes"}).json()["token"]
    return {"Authorization": f"Bearer {t}"}


def test_dari_tagihan_sampai_lunas(web):
    oid = b.disetujui(web.db, b.customer(web.db))
    url, nominal = jalur(web.db), bukti(web.db, oid)["nominal"]
    r = web.get(url)
    assert r.status_code == 200 and f"Pesanan #{oid}" in r.text and f"Rp{nominal:,}".replace(",", ".") in r.text
    assert "6281111111111" not in r.text and "Jl." not in r.text and "Semen" not in r.text
    assert r.headers["cache-control"] == "no-store" and r.headers["referrer-policy"] == "no-referrer"

    r = web.kirim(url, gambar())
    assert r.status_code == 200 and "sedang dicek admin" in r.text and "<form" not in r.text
    p = bukti(web.db, oid)
    assert b.status(web.db, oid) == "cek_bayar" and p["status"] == "bukti_masuk"      # BUKAN lunas
    assert p["bukti_path"].startswith("bukti/") and len(pesan(web.db, "cek_pembayaran")) == 1

    h = admin(web)
    assert web.get(f"/api/files/{p['bukti_path']}").status_code == 401
    assert web.get(f"/uploads/{p['bukti_path']}").status_code == 404
    assert web.get(f"/api/files/{p['bukti_path']}", headers=h).status_code == 200
    detail = web.get(f"/api/orders/{oid}", headers=h)
    assert detail.json()["pembayaran"]["link_percobaan"] == 1 and "link_hash" not in detail.text
    r = web.post(f"/api/orders/{oid}/pembayaran/lunas", headers=h, json={"nominal_masuk": nominal, "ref_mutasi": "R1"})
    assert r.json()["status"] == "disiapkan"
    assert web.get(url).status_code == 404 and web.kirim(url, gambar()).status_code == 404


def test_ditolak_lalu_unggah_ulang_dengan_link_baru(web):
    oid = b.disetujui(web.db, b.customer(web.db))
    lama = jalur(web.db)
    web.kirim(lama, gambar())
    r = web.post(f"/api/orders/{oid}/pembayaran/tolak", headers=admin(web), json={"alasan": "Foto buram"})
    assert r.json()["status"] == "menunggu_bayar" and "Foto buram" in pesan(web.db, "pembayaran_ditolak")[0]
    baru = jalur(web.db, "pembayaran_ditolak")
    assert baru != lama and web.get(lama).status_code == 404
    web.kirim(baru, gambar("PNG"), "a.png")
    assert b.status(web.db, oid) == "cek_bayar"


def test_link_mati_dijawab_sama(web):
    cid = b.customer(web.db)
    oid = b.disetujui(web.db, cid)
    url = jalur(web.db)
    with web.db() as c:
        c.execute("UPDATE payments SET link_kedaluwarsa=now() - interval '1 second'")
    kedaluwarsa = web.get(url)
    with web.db() as c:
        c.execute("UPDATE payments SET link_kedaluwarsa=now() + interval '1 hour'")
        order.batal_oleh_customer(c, cid, oid, terapkan=True)
    batal, asal = web.get(url), web.get("/bayar/" + "x" * 43)
    assert kedaluwarsa.status_code == batal.status_code == asal.status_code == 404
    assert kedaluwarsa.text == batal.text == asal.text
    assert web.kirim(url, gambar()).status_code == 404 and not web.foto_baru()


def test_link_hanya_untuk_ordernya(web):
    a = b.disetujui(web.db, b.customer(web.db))
    url_a = jalur(web.db)
    lain = b.disetujui(web.db, b.customer(web.db, "6282222222222"))
    assert jalur(web.db) != url_a and f"#{lain}" not in web.get(url_a).text
    web.kirim(url_a, gambar())
    assert b.status(web.db, a) == "cek_bayar" and b.status(web.db, lain) == "menunggu_bayar"


def test_token_tidak_disimpan_apa_adanya(web):
    oid = b.disetujui(web.db, b.customer(web.db))
    token = jalur(web.db).split("/")[-1]
    assert token not in str(bukti(web.db, oid))
    r = logging.LogRecord("x", 20, "", 0, "%s %s", ("GET", f"/bayar/{token}"), None)
    webhook.SamarkanSecret().filter(r)
    assert token not in r.getMessage() and token not in webhook.samarkan_jalur(f"/bayar/{token}")


HEIC = b"\x00\x00\x00\x24ftypheic\x00\x00\x00\x00mif1heic" + b"0" * 200


@pytest.mark.parametrize("isi, kode, teks", [
    (HEIC, 415, "HEIC"),
    (HEIC.replace(b"ftypheic", b"ftypmif1"), 415, "screenshot"),
    (b"<script>alert(1)</script>", 415, "bukan foto JPG atau PNG"),
    (b"\xff\xd8\xff" + b"bukan gambar" * 20, 415, "tidak bisa dibuka"),
    (gambar(ukuran=(900, 900), isi=Image.effect_noise((900, 900), 90))[:9000], 415, "tidak bisa dibuka"),
    (gambar("GIF"), 415, "bukan foto JPG atau PNG"),
    (gambar("WEBP"), 415, "bukan foto JPG atau PNG"),
    (gambar("PNG", (8000, 8000)), 413, "Resolusi foto terlalu besar"),
    (b"", 422, "Pilih foto"),
    (b"\xff\xd8\xff" + b"0" * (MAKS_UNGGAH + 100_000), 413, "maksimal 15 MB")])
def test_file_ditolak_dengan_pesan_jelas(web, isi, kode, teks):
    oid = b.disetujui(web.db, b.customer(web.db))
    r = web.kirim(jalur(web.db), isi, "IMG_0001.jpg")
    assert r.status_code == kode and teks in r.text and "<form" in r.text     # bisa langsung mencoba lagi
    assert r.headers["content-type"].startswith("text/html")
    assert b.status(web.db, oid) == "menunggu_bayar" and not web.foto_baru() and not pesan(web.db, "cek_pembayaran")


def test_tanpa_multipart(web):
    b.disetujui(web.db, b.customer(web.db))
    assert web.post(jalur(web.db), content=b"abc").status_code == 422
    assert web.post(jalur(web.db), content=b"abc", headers={"content-type": "multipart/form-data"}).status_code == 422


def test_foto_iphone_mpo_miring_dan_berlokasi(web):
    """JPEG iPhone: berisi dua gambar (MPO), tersimpan rebah dengan tanda putar, dan membawa lokasi."""
    utama = Image.new("RGB", (400, 300), "white")
    utama.paste("red", (0, 0, 60, 300))
    exif = Image.Exif()
    exif[0x0112], exif[0x010F] = 6, "Apple"
    exif.get_ifd(0x8825)[1] = "S"
    isi = gambar("MPO", isi=utama, save_all=True, append_images=[Image.new("RGB", (40, 30))], exif=exif)
    assert Image.open(io.BytesIO(isi)).format == "MPO" and b"Apple" in isi
    oid = b.disetujui(web.db, b.customer(web.db))
    web.kirim(jalur(web.db), isi, "IMG_0001.JPG")
    path = lokasi_aman(bukti(web.db, oid)["bukti_path"])
    with Image.open(path) as g:
        assert g.format == "JPEG" and g.size == (300, 400) and not g.getexif()
        assert g.getpixel((150, 10))[1] < 60 and g.getpixel((150, 390))[1] > 200   # sisi merah kini di atas
    assert b"Apple" not in path.read_bytes()


def test_foto_besar_dikecilkan(web):
    ukuran = (3600, 2700)
    isi = gambar(isi=Image.frombytes("RGB", ukuran, os.urandom(ukuran[0] * ukuran[1] * 3)), quality=80)
    assert MAKS_BYTE < len(isi) < MAKS_UNGGAH
    oid = b.disetujui(web.db, b.customer(web.db))
    assert "sedang dicek" in web.kirim(jalur(web.db), isi).text
    path = lokasi_aman(bukti(web.db, oid)["bukti_path"])
    assert path.stat().st_size <= MAKS_BYTE
    with Image.open(path) as g:
        assert g.width * g.height <= 6_010_000


def test_png_transparan_jadi_putih(web):
    oid = b.disetujui(web.db, b.customer(web.db))
    web.kirim(jalur(web.db), gambar("PNG", isi=Image.new("RGBA", (50, 80), (0, 0, 0, 0))))
    with Image.open(lokasi_aman(bukti(web.db, oid)["bukti_path"])) as g:
        assert g.getpixel((25, 40))[0] > 240


def test_percobaan_dibatasi_lalu_admin_kirim_link_baru(web):
    oid = b.disetujui(web.db, b.customer(web.db))
    url = jalur(web.db)
    assert [web.kirim(url, b"xx").status_code for _ in range(link.MAKS_PERCOBAAN)] == [415] * link.MAKS_PERCOBAAN
    assert web.kirim(url, gambar()).status_code == 429 and b.status(web.db, oid) == "menunggu_bayar"

    assert web.post(f"/api/orders/{oid}/pembayaran/link").status_code == 401
    h = admin(web)
    assert web.post(f"/api/orders/{oid}/pembayaran/link", headers=h).status_code == 200
    baru = jalur(web.db, "link_bukti")
    assert web.get(url).status_code == 404
    web.kirim(baru, gambar())
    assert b.status(web.db, oid) == "cek_bayar"
    assert web.post(f"/api/orders/{oid}/pembayaran/link", headers=h).json()["error"]["kode"] == "status_tidak_sesuai"


def test_unggah_bersamaan_hanya_satu_diterima(web):
    oid = b.disetujui(web.db, b.customer(web.db))
    url = jalur(web.db)
    with ThreadPoolExecutor(5) as ex:
        kode = [r.status_code for r in ex.map(lambda _: web.kirim(url, gambar()), range(5))]
    assert set(kode) == {200} and b.status(web.db, oid) == "cek_bayar"
    assert len(web.foto_baru()) == 1 and len(pesan(web.db, "cek_pembayaran")) == 1


def test_membuka_link_tidak_mengubah_apa_pun(web):
    oid = b.disetujui(web.db, b.customer(web.db))
    sebelum = bukti(web.db, oid)
    for _ in range(3):
        web.get(jalur(web.db))
    assert bukti(web.db, oid) == sebelum


def test_tanpa_public_base_url_seperti_semula(db):
    oid = b.disetujui(db, b.customer(db))
    assert "kirim foto buktinya ke sini" in pesan(db, "order_disetujui")[0] and bukti(db, oid)["link_hash"] is None
    with b_gagal("link_belum_diatur"), db() as c:
        link.kirim_ulang(c, b.ADMIN, oid)
    with db() as c:
        bayar.terima_bukti(c, oid, "bukti/x.jpg")
        bayar.tolak_bukti(c, b.ADMIN, oid, "Buram")
    assert "Kirim lagi bukti yang benar ke sini" in pesan(db, "pembayaran_ditolak")[0]


def b_gagal(kode):
    from app.galat import Galat
    return pytest.raises(Galat, check=lambda e: e.kode == kode)


def test_alamat_dasar_wajib_https():
    assert Pengaturan(public_base_url=" https://a.example/ ").public_base_url == "https://a.example"
    with pytest.raises(ValidationError):
        Pengaturan(public_base_url="http://a.example")
