"""Perkiraan jam tiba. Yang terpenting: tidak menulis jam kalau tempatnya meragukan, dan alamat tidak pernah keluar server."""
from datetime import datetime

import httpx
import pytest

from app.config import ZONA, aturan_toko, pengaturan
from app.delivery import estimasi as e
from tests import bantu as b
from tests.test_3_api import api  # noqa: F401  (fixture)

KINI = datetime(2026, 1, 31, 10, 2, 30, tzinfo=ZONA)
TOKO = (-6.5664, 106.5944)  # pusat Kecamatan Leuwisadeng


def tempat(alamat):
    """Kecamatan dan wilayah terdekat dari titik yang ditemukan."""
    if not (t := e.cari_titik(alamat)):
        return None
    k = min(e._wilayah()[0], key=lambda k: min(e.garis_lurus_km(t, p) for p in [k["titik"], *k["desa"].values()]))
    return k["kecamatan"], k["wilayah"]


@pytest.mark.parametrize("alamat, hasil", [
    ("Leuwiliang", ("Leuwiliang", "Kabupaten Bogor")),
    ("Kp Sawah RT 02/03 desa Karehkel kec. Leuwiliang", ("Leuwiliang", "Kabupaten Bogor")),
    ("Jl Melati 5 Leuwiliang Bogor", ("Leuwiliang", "Kabupaten Bogor")),            # tanpa koma
    ("Jl Haji Mawi Parung Bogor", ("Parung", "Kabupaten Bogor")),                   # tanpa nomor rumah
    ("Jl Mawar Cibinong 16911", ("Cibinong", "Kabupaten Bogor")),                   # kode pos bukan nomor rumah
    ("Jl. Raya Bogor KM 30, Cimanggis, Depok", ("Cimanggis", "Kota Depok")),        # nama jalan diabaikan
    ("desa Cibinong Gunung Sindur", ("Gunung Sindur", "Kabupaten Bogor")),          # desa bernama sama dengan kecamatan lain
    ("PONDOK GEDE bekasi", ("Pondokgede", "Kota Bekasi")),
    ("Menteng, Bogor", ("Bogor Barat", "Kota Bogor")), ("Menteng Jakarta Pusat", ("Menteng", "Jakarta Pusat")),
    ("Cipayung Depok", ("Cipayung", "Kota Depok")), ("Cipayung jaktim", ("Cipayung", "Jakarta Timur")),
    ("Cipayung", None), ("Setu", None), ("Sukamaju", None),                          # kembar dan berjauhan
    ("Jl. Melati 5", None), ("Jl. Raya Bogor", None), ("Perum Bahagia Blok A2", None),
    ("Bogor", None), ("Tangerang", None), ("Depok", None),                           # kota saja terlalu luas
    ("Cibinong, Bekasi", None), ("Jl. Asia Afrika 10, Bandung", None), ("", None),
])
def test_mengenali_tempat_atau_diam(alamat, hasil):
    assert tempat(alamat) == hasil


def test_semua_kecamatan_jabodetabek_dikenali():
    daftar = e._wilayah()[0]
    assert len(daftar) == 183
    for k in daftar:
        assert -6.85 < k["titik"][0] < -5.9 and 106.3 < k["titik"][1] < 107.4, k["kecamatan"]
        if k["kecamatan"] != "Tangerang":  # selalu dibaca sebagai nama kota
            t = e.cari_titik(f"{k['kecamatan']}, {k['wilayah']}")
            assert t and e.garis_lurus_km(t, k["titik"]) < e.BEDA_MAKS_KM, (k["kecamatan"], k["wilayah"])


@pytest.mark.parametrize("menit, rentang", [
    (3, ("10.20", "10.40")),     # dekat: tetap minimal 15 menit dan selebar 20 menit
    (40, ("10.55", "11.25")),    # 52 sampai 80 menit
    (420, ("19.10", "00.05")),   # melewati tengah malam
])
def test_rentang_jam(monkeypatch, menit, rentang):
    monkeypatch.setitem(aturan_toko(), "estimasi_tiba", {"toko_lintang": -6.57, "toko_bujur": 106.63, "pengali_cepat": 1.3,
                                                         "pengali_lambat": 2.0, "minimal_menit": 15, "rentang_menit": 20})
    monkeypatch.setattr(e, "_rute", lambda a, b: (10, menit))
    tiba = e.hitung("Cibinong", TOKO, KINI)
    assert e.kalimat(tiba) == f" Kira-kira sampai pukul {rentang[0]}-{rentang[1]} WIB, tergantung lalu lintas."


def test_beda_kecamatan_beda_jam():
    jam = [e.hitung(x, TOKO, KINI) for x in ("Leuwiliang", "Dramaga, Bogor", "Cibinong", "Cikarang Barat, Bekasi")]
    assert jam == sorted(jam) and len(set(jam)) == 4


def test_tanpa_pengaturan_atau_alamat(monkeypatch):
    assert e.hitung(None, TOKO) is None and e.hitung("entah di mana", TOKO) is None and e.kalimat(None) == ""
    monkeypatch.delitem(aturan_toko(), "estimasi_tiba")
    assert e.titik_toko(None) is None and e.hitung("Cibinong", None) is None


@pytest.fixture
def rute(monkeypatch):
    """Layanan rute tiruan yang mencatat semua yang dikirim ke luar."""
    e._tanya_rute.cache_clear()
    monkeypatch.setattr(pengaturan(), "osrm_url", "https://rute.example")
    catatan = {"keluar": [], "jawab": lambda: httpx.Response(200, json={"routes": [{"distance": 40000, "duration": 5400}]})}

    def get(url, **k):
        catatan["keluar"].append(str((url, k)))
        r = catatan["jawab"]()
        r.request = httpx.Request("GET", url)
        return r
    monkeypatch.setattr(e.httpx, "get", get)
    yield catatan
    e._tanya_rute.cache_clear()


def test_yang_keluar_hanya_titik(rute):
    alamat = "Rumah Pak Budi 081234567890, Jl. Rahasia 7, desa Karehkel, Leuwiliang"
    assert e.hitung(alamat, TOKO, KINI) == e.hitung(alamat, TOKO, KINI)
    assert len(rute["keluar"]) == 1                                                  # tujuan yang sama tidak ditanyakan lagi
    keluar = rute["keluar"][0].lower()
    assert "/route/v1/driving/106.59" in keluar
    assert not any(x in keluar for x in ("budi", "0812", "rahasia", "karehkel", "leuwiliang"))


def _putus():
    raise httpx.ConnectTimeout("mati")


@pytest.mark.parametrize("rusak", [_putus, lambda: httpx.Response(500), lambda: httpx.Response(200, text="<html>"),
                                   lambda: httpx.Response(200, json={"code": "NoRoute", "routes": []})])
def test_layanan_rute_mati_tetap_ada_perkiraan(rute, rusak):
    normal, rute["jawab"] = rute["jawab"], rusak
    lurus = e.hitung("Cibinong", TOKO, KINI)
    assert lurus and len(rute["keluar"]) == 1
    rute["jawab"] = normal
    assert e.hitung("Cibinong", TOKO, KINI) != lurus and len(rute["keluar"]) == 2          # kegagalan tidak diingat


def siap_kirim(db, alamat):
    from app.delivery import service as kirim
    oid = b.lunas(db, b.customer(db))
    with db() as c:
        c.execute("UPDATE orders SET alamat=%s WHERE id=%s", (alamat, oid))
        kirim.siapkan(c, b.ADMIN, oid, True, b.SUPIR1, datetime.now(ZONA))
        return oid, c.execute("SELECT max(id) i FROM deliveries WHERE order_id=%s", (oid,)).fetchone()["i"]


def pesan(db):
    with db() as c:
        return [r["isi"].split("\n")[0] for r in c.execute("SELECT isi FROM notifications WHERE jenis='dikirim' ORDER BY id")]


def test_pesan_saat_supir_berangkat(api, db):
    h = api.masuk("supir1")
    (o1, d1), (o2, d2) = siap_kirim(db, "Jl. Melati 5, Karehkel, Leuwiliang"), siap_kirim(db, "Cibinong")
    assert api.post(f"/api/supir/tugas/{d1}/berangkat", headers=h).status_code == 200
    assert api.post(f"/api/supir/tugas/{d2}/berangkat", headers=h).status_code == 200
    satu, dua = pesan(db)
    assert satu.startswith(f"Pesanan #{o1} sedang di jalan. Kira-kira sampai pukul ") and satu.endswith(" WIB, tergantung lalu lintas.")
    assert dua == f"Pesanan #{o2} sedang di jalan."                                    # masih membawa kiriman lain


def test_alamat_tidak_dikenal_pesannya_seperti_semula(api, db):
    oid, did = siap_kirim(db, "Jl. Melati 5")
    assert api.post(f"/api/supir/tugas/{did}/berangkat", headers=api.masuk("supir1")).status_code == 200
    assert pesan(db) == [f"Pesanan #{oid} sedang di jalan."]


def test_supir_lain_tetap_ditolak(api, db):
    _, did = siap_kirim(db, "Cibinong")
    assert api.post(f"/api/supir/tugas/{did}/berangkat", headers=api.masuk("supir2")).status_code == 404
    assert pesan(db) == []


def test_ai_menyebut_perkiraan_yang_sama(api, db):
    from app.agent import tools
    oid, did = siap_kirim(db, "Karehkel, Leuwiliang")
    k = tools.Konteks.__new__(tools.Konteks)
    k.customer_id = b.customer(db)

    def status():
        with db() as c:
            return tools.cek_status_order(c, k, tools.CekStatusOrder(order_id=oid))["orders"][0]
    assert status()["jadwal_kirim"] and "perkiraan_tiba" not in status()
    r = api.post(f"/api/supir/tugas/{did}/berangkat", headers=api.masuk("supir1")).json()
    assert r["tiba_dari"] < r["tiba_sampai"]
    tiba = status()["perkiraan_tiba"]
    assert tiba in pesan(db)[0] and "jadwal_kirim" not in status()                   # satu jam saja, sama dengan pesannya


def test_titik_toko_dari_alamat_yang_diisi_admin(api, db):
    h = api.masuk("admin")

    def isi(alamat):
        r = api.put("/api/info-toko", headers=h, json={"alamat": alamat}).json()
        assert api.get("/api/info-toko", headers=h).json()["lokasi_terbaca"] == r["lokasi_terbaca"]
        with db() as c:
            return r["lokasi_terbaca"], e.titik_toko(c)
    a = e.aturan_toko()["estimasi_tiba"]
    bawaan = (a["toko_lintang"], a["toko_bujur"])
    assert isi(None) == (None, bawaan)
    assert isi("Jl. Raya Leuwisadeng No. 10") == (None, bawaan)                      # hanya nama jalan
    assert isi("Jl. Raya No. 10, Desa Sibanteng, Kec. Leuwisadeng") == ("Desa Sibanteng, Kecamatan Leuwisadeng", (-6.5546, 106.6016))
    assert isi("Jl. Raya No. 10, Kec. Cibinong")[0] == "Kecamatan Cibinong"


def test_jarak_terlihat_sebelum_admin_menyetujui(api, db, rute):
    h = api.masuk("admin")

    def lihat(alamat, **k):
        oid = b.terkonfirmasi(db, b.customer(db), **k)
        with db() as c:
            c.execute("UPDATE orders SET alamat=%s WHERE id=%s", (alamat, oid))
        return api.get(f"/api/orders/{oid}", headers=h).json()["perjalanan"]
    assert lihat("Jl. Melati 5, Karehkel, Leuwiliang") == {"tujuan": "Desa Karehkel, Kecamatan Leuwiliang", "km": 40,
                                                           "menit_dari": 144, "menit_sampai": 234}
    assert lihat("rumah cat biru") is None and lihat("Cibinong", pengambilan="ambil") is None


@pytest.mark.parametrize("alamat, tempat", [
    ("Desa Cikasungka, Solear, Tangerang", "Desa Cikasungka, Kecamatan Solear"),
    ("Kampung Melayu Barat, Teluknaga", "Desa Kampung Melayu Barat, Kecamatan Teluknaga"),
    ("Leuwisadeng", "Kecamatan Leuwisadeng")])
def test_nama_tempat_yang_terbaca(alamat, tempat):
    assert e.cari_tempat(alamat)[1] == tempat


def test_semua_kecamatan_punya_desa():
    assert not [k["kecamatan"] for k in e._wilayah()[0] if not k["desa"]]
