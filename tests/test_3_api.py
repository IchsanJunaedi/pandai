from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient

from app.config import FOLDER_UPLOAD
from app.db.seed import PRODUK
from tests import bantu as b

JPG = b"\xff\xd8\xff\xe0" + b"0" * 100


@pytest.fixture
def api(db):
    from app.auth import service
    from app.main import app
    service._gagal.clear()
    klien = TestClient(app)

    def masuk(username):
        pw = "admin-tes" if username == "admin" else "supir-tes"
        t = klien.post("/api/auth/login", json={"username": username, "password": pw}).json()["token"]
        return {"Authorization": f"Bearer {t}"}
    klien.masuk = masuk
    return klien


def kode(r):
    return r.status_code, r.json()["error"]["kode"]


def test_login_logout_dan_kedaluwarsa(api, db):
    assert kode(api.get("/api/auth/me")) == (401, "belum_login")
    assert kode(api.post("/api/auth/login", json={"username": "admin", "password": "salah"})) == (401, "login_gagal")
    h = api.masuk("admin")
    saya = api.get("/api/auth/me", headers=h).json()
    assert saya["role"] == "admin" and "password_hash" not in saya
    with db() as c:
        token = h["Authorization"].split()[1]
        assert c.execute("SELECT count(*) n FROM sessions WHERE token_hash=%s", (token,)).fetchone()["n"] == 0
        c.execute("UPDATE sessions SET kedaluwarsa=now() - interval '1 second'")
    assert kode(api.get("/api/auth/me", headers=h)) == (401, "sesi_tidak_valid")
    h = api.masuk("admin")
    assert api.post("/api/auth/logout", headers=h).status_code == 204
    assert api.get("/api/auth/me", headers=h).status_code == 401


def test_login_dibatasi(api):
    for _ in range(5):
        api.post("/api/auth/login", json={"username": "admin", "password": "x"})
    assert kode(api.post("/api/auth/login", json={"username": "admin", "password": "admin-tes"})) == \
        (429, "terlalu_banyak_percobaan")


def test_semua_endpoint_dijaga(api):
    """Setiap rute /api selain login dan beranda publik menolak tanpa token; rute admin menolak supir."""
    supir = api.masuk("supir1")
    jumlah = 0
    for path, isi in api.get("/openapi.json").json()["paths"].items():
        if not path.startswith("/api") or path in ("/api/auth/login", "/api/publik/beranda", "/api/publik/files/{path}") or path.startswith("/api/simulasi"):
            continue
        for metode in isi:
            url = path.replace("{id}", "1").replace("{path}", "x.jpg")
            assert api.request(metode, url).status_code == 401, (metode, path)
            if not path.startswith(("/api/auth", "/api/supir/tugas", "/api/files")):
                assert api.request(metode, url, headers=supir, json={}).status_code == 403, (metode, path)
            jumlah += 1
    assert jumlah > 30
    assert api.get("/api/supir/tugas", headers=api.masuk("admin")).status_code == 403


def test_alur_lewat_api_sampai_selesai(api, db):
    admin, s1, s2 = api.masuk("admin"), api.masuk("supir1"), api.masuk("supir2")
    oid = b.terkonfirmasi(db, b.customer(db))
    assert api.get("/api/orders?status=menunggu_admin", headers=admin).json()["total"] == 1
    assert kode(api.post(f"/api/orders/{oid}/setujui", headers=admin)) == (422, "ongkir_belum_diisi")
    assert api.post(f"/api/orders/{oid}/setujui", headers=admin, json={"ongkir": 45000}).json()["status"] == "menunggu_bayar"
    assert kode(api.post(f"/api/orders/{oid}/setujui", headers=admin)) == (409, "status_tidak_sesuai")
    d = api.get(f"/api/orders/{oid}", headers=admin).json()
    assert d["pembayaran"]["nominal"] == d["total"] + d["kode_unik"]
    r = api.post(f"/api/orders/{oid}/pembayaran/lunas", headers=admin,
                 json={"nominal_masuk": d["pembayaran"]["nominal"], "ref_mutasi": "A1"})
    assert r.json()["status"] == "disiapkan"
    jadwal = (datetime.now(timezone.utc) + timedelta(hours=2)).isoformat()
    supir = api.get("/api/supir", headers=admin).json()[0]["id"]
    api.post(f"/api/orders/{oid}/siapkan", headers=admin,
             json={"hitung_fisik_sesuai": True, "supir_id": supir, "jadwal": jadwal}).raise_for_status()

    pemilik, lain = (s1, s2) if api.get("/api/supir/tugas", headers=s1).json()["total"] else (s2, s1)
    tid = api.get("/api/supir/tugas", headers=pemilik).json()["data"][0]["id"]
    assert api.get("/api/supir/tugas", headers=lain).json()["data"] == []
    for aksi, isi in (("berangkat", {}), ("bukti", {"files": {"foto": ("a.jpg", JPG)}}), ("gagal", {"json": {"alasan": "x"}})):
        assert api.post(f"/api/supir/tugas/{tid}/{aksi}", headers=lain, **isi).status_code == 404

    api.post(f"/api/supir/tugas/{tid}/berangkat", headers=pemilik).raise_for_status()
    foto = {"foto": ("../../jahat.php", b"<?php", "image/jpeg")}
    assert kode(api.post(f"/api/supir/tugas/{tid}/bukti", headers=pemilik, files=foto)) == (415, "jenis_file_ditolak")
    besar = {"foto": ("a.jpg", JPG + b"0" * 5 * 1024 * 1024)}
    assert kode(api.post(f"/api/supir/tugas/{tid}/bukti", headers=pemilik, files=besar)) == (413, "file_terlalu_besar")
    path = api.post(f"/api/supir/tugas/{tid}/bukti", headers=pemilik, files={"foto": ("a.jpg", JPG)}).json()["foto_path"]
    try:
        assert api.get(f"/api/files/{path}", headers=pemilik).content == JPG
        assert api.get(f"/api/files/{path}", headers=admin).status_code == 200
        assert api.get(f"/api/files/{path}", headers=lain).status_code == 404
        assert api.get(f"/api/files/{path}").status_code == 401
        assert api.post(f"/api/orders/{oid}/bukti/terima", headers=admin).json()["status"] == "selesai"
    finally:
        (FOLDER_UPLOAD / path).unlink()
    assert "LUNAS" in api.get(f"/api/orders/{oid}/nota", headers=admin).json()["nota"]


@pytest.mark.parametrize("path", ["../.env", "%2e%2e/.env", "..%2f.env", "/etc/passwd", "%2Fetc%2Fpasswd",
                                  "bukti/../../.env", ".gitkeep", "", "a%00b"])
def test_path_traversal(api, path):
    r = api.get(f"/api/files/{path}", headers=api.masuk("admin"))
    assert r.status_code == 404 and "POSTGRES" not in r.text


def test_paginasi_dan_error_seragam(api):
    h = api.masuk("admin")
    penuh, sisa = divmod(len(PRODUK), 50)
    r = api.get(f"/api/produk?per_halaman=50&halaman={penuh + 1}", headers=h).json()
    assert (len(r["data"]), r["total"]) == (sisa, len(PRODUK))
    assert kode(api.get("/api/produk?per_halaman=1000", headers=h)) == (422, "input_tidak_valid")
    assert kode(api.get("/api/orders/999", headers=h)) == (404, "tidak_ditemukan")
    assert kode(api.get("/api/tidak-ada", headers=h)) == (404, "http_error")
    assert api.get("/api/produk?cari=%25", headers=h).json()["total"] == 0


def test_produk_stok_kasir_pelanggan(api, db):
    h = api.masuk("admin")
    baru = {"nama": "Sekop", "merek": "Tancap", "kategori": "alat", "satuan": "buah", "harga": 50000}
    pid = api.post("/api/produk", headers=h, json=baru).json()["id"]
    assert kode(api.post("/api/produk", headers=h, json=baru)) == (409, "produk_sudah_ada")
    assert api.patch(f"/api/produk/{pid}", headers=h, json={"harga": 55000, "stok_minimum": 2}).json()["harga"] == 55000
    assert api.patch(f"/api/produk/{pid}", headers=h, json={"harga": 1.5}).status_code == 422
    assert api.patch(f"/api/produk/{pid}", headers=h, json={"harga": -1}).status_code == 422
    api.post("/api/stok/masuk", headers=h, json={"product_id": pid, "jumlah": 5}).raise_for_status()
    assert api.post("/api/stok/opname", headers=h, json={"product_id": pid, "jumlah_hitung": 4}).status_code == 422
    r = api.post("/api/stok/opname", headers=h, json={"product_id": pid, "jumlah_hitung": 4, "alasan": "rusak"})
    assert r.json()["jumlah_fisik"] == 4
    r = api.post("/api/kasir/penjualan", headers=h, json={"items": [{"product_id": pid, "jumlah": 1}], "uang_diterima": 60000})
    assert r.status_code == 201 and r.json()["kembalian"] == 5000
    cid = b.customer(db)
    assert api.patch(f"/api/pelanggan/{cid}", headers=h, json={"limit_bon": 2000000}).json()["limit_bon"] == 2000000


def test_cors(api):
    h = {"Origin": "http://localhost:3000", "Access-Control-Request-Method": "GET"}
    assert api.options("/api/orders", headers=h).headers["access-control-allow-origin"] == "http://localhost:3000"
    assert "access-control-allow-origin" not in api.options("/api/orders", headers={**h, "Origin": "http://jahat.test"}).headers
