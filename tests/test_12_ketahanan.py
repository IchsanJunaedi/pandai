"""Celah keamanan dan kasus tepi yang ditemukan saat audit. Tiap tes gagal pada kode sebelum diperbaiki."""
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest
from fastapi.testclient import TestClient

from app import main
from app.auth import service as auth
from app.config import pengaturan
from app.galat import Galat
from app.whatsapp import media
from tests.test_3_api import api, kode  # noqa: F401  (api = fixture)


# --- Keamanan ---

def test_tebakan_password_serempak_tetap_dibatasi(api):
    def coba(i):
        return api.post("/api/auth/login", json={"username": "admin", "password": f"salah{i}"}).status_code
    with ThreadPoolExecutor(15) as p:
        hasil = list(p.map(coba, range(20)))
    assert hasil.count(401) == auth.MAKS_GAGAL and hasil.count(429) == 15


def test_username_acak_tidak_menumpuk_di_memori(api, monkeypatch):
    for i in range(4):
        api.post("/api/auth/login", json={"username": f"acak{i}", "password": "x"})
    assert len(auth._gagal) == 4
    kini = auth.time.monotonic()
    monkeypatch.setattr(auth.time, "monotonic", lambda: kini + auth.JENDELA_DETIK + 1)
    api.post("/api/auth/login", json={"username": "lain", "password": "x"})
    assert set(auth._gagal) == {"lain"}


def test_isian_yang_ditolak_database_jadi_422(api):
    h = api.masuk("admin")
    assert kode(api.post("/api/auth/login", json={"username": "a\0b", "password": "x"})) == (422, "input_tidak_valid")
    assert kode(api.get("/api/produk?cari=%00", headers=h)) == (422, "input_tidak_valid")
    assert kode(api.get(f"/api/orders?customer_id={10**20}", headers=h)) == (422, "input_tidak_valid")


@pytest.mark.parametrize("url", ["/api/auth/login", "/webhook/fonnte/rahasia-tes"])
def test_isi_tanpa_content_length_berhenti_dibaca(api, url):
    terkirim = []

    async def terima():
        terkirim.append(1)
        return {"type": "http.request", "body": b" " * 1024 * 1024, "more_body": True}  # tidak pernah habis
    keluar = []

    async def kirim(m):
        keluar.append(m)
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http", "path": url,
             "raw_path": url.encode(), "query_string": b"", "root_path": "", "client": ("127.0.0.1", 1), "server": ("x", 80),
             "headers": [(b"host", b"x"), (b"content-type", b"application/json")]}
    import asyncio
    asyncio.run(main.app(scope, terima, kirim))
    assert keluar[0]["status"] == 413 and b"file_terlalu_besar" in keluar[1]["body"]
    assert len(terkirim) <= main.MAKS_REQUEST // 1024 ** 2 + 1


def test_simulasi_tertutup_kalau_server_publik(api, monkeypatch):
    url = "/api/simulasi/pesan?nomor=" + pengaturan().admin_wa
    assert api.get(url).status_code == 200
    monkeypatch.setattr(pengaturan(), "public_base_url", "https://toko.example")
    assert api.get(url).status_code == 404
    assert api.post("/api/simulasi/chat", json={"nomor": "6281234567890", "pesan": "halo"}).status_code == 404


def test_unduhan_memakai_alamat_yang_sudah_diperiksa(monkeypatch):
    """Nama domain hanya dicari sekali, jadi jawabannya tidak bisa diganti ke alamat internal di antara dua pencarian."""
    dicari, dibuka = [], []

    def cari(host, *_, **__):
        dicari.append(host)
        return [(0, 0, 0, "", ("93.184.216.34" if len(dicari) == 1 else "127.0.0.1", 443))]
    monkeypatch.setattr(media.socket, "getaddrinfo", cari)
    asli = httpx.Client

    def jawab(r):
        dibuka.append((str(r.url), r.headers["host"], r.extensions["sni_hostname"]))
        return httpx.Response(200, content=b"foto")
    monkeypatch.setattr(media.httpx, "Client", lambda **k: asli(transport=httpx.MockTransport(jawab), **k))
    assert media.unduh("https://foto.example/a.jpg?x=1") == b"foto"
    assert dibuka == [("https://93.184.216.34/a.jpg?x=1", "foto.example", "foto.example")] and dicari == ["foto.example"]


@pytest.mark.parametrize("url", ["https://", "https://x:abc/a", "bukan url"])
def test_url_lampiran_rusak_ditolak(url):
    with pytest.raises(Galat):
        media.unduh(url)


def test_rahasia_webhook_pendek_ditolak(monkeypatch):
    for k, v in {"wa_mode": "fonnte", "fonnte_token": "T", "webhook_secret": "pendek", "admin_wa": "62812"}.items():
        monkeypatch.setattr(pengaturan(), k, v)
    with pytest.raises(RuntimeError, match="terlalu pendek"):
        main._periksa_pengaturan()
    monkeypatch.setattr(pengaturan(), "webhook_secret", "x" * 16)
    main._periksa_pengaturan()
