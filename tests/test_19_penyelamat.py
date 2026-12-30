"""Barang yang dicari tapi tidak ada, barang sisa, dan laporan rupiahnya. Yang dijaga: orang iseng tidak menyesatkan admin, harga
sisa tidak bisa diakali, dan angka laporannya jujur."""
import json
from datetime import date, datetime, timedelta

import pytest

from app.agent import prompt, tools
from app.config import ZONA
from app.galat import Galat
from app.inventory import service as gudang
from app.jobs import tugas
from app.orders import service as order
from app.penyelamat import laporan, permintaan, sisa
from tests import bantu as b
from tests.test_3_api import api, kode  # noqa: F401
from tests.test_5_agen import NOMOR, chat, log  # noqa: F401
from tests.test_18_mutu_ai import notif

SEMEN, BATUKOKOH, LANTAINDAH, GRANITAMA = 1, 2, 20, 21     # dua keramik terakhir bernama sama, bedanya motif
SHOWER = {"barang": "shower mandi", "jumlah": 2, "satuan": "buah"}


def satu(db, q, p=()):
    with db() as c:
        return c.execute(q, p).fetchone()


def stok(db, produk, jumlah):
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=jumlah_ditahan+%s WHERE product_id=%s", (jumlah, produk))


def cari(db, cid, produk=SEMEN, jumlah=50, barang="", satuan="sak"):
    with db() as c:
        return permintaan.catat_baru(c, cid, barang, produk, tools.Decimal(jumlah), satuan)


def masuk(db, produk, jumlah):
    with db() as c:
        return gudang.barang_masuk(c, b.ADMIN, produk, jumlah)["pelanggan_dikabari"]


def jadikan_sisa(db, produk=GRANITAMA, jumlah=7, harga=50000):
    stok(db, produk, jumlah)
    with db() as c:
        return sisa.tawarkan(c, b.ADMIN, produk, harga)["id"]


def item(db, oid):
    return satu(db, "SELECT harga_satuan AS harga, harga_khusus, sisa_id FROM order_items WHERE order_id=%s", (oid,))


def status_permintaan(db):
    with db() as c:
        return [r["status"] for r in c.execute("SELECT status FROM permintaan ORDER BY id")]


# --- Barang dicari: lewat chat ---

def test_dicatat_setelah_menyebut_jumlah_dan_mau_dikabari(chat):  # noqa: F811
    chat.kirim("jual shower ga?", [("cari_produk", {"pertanyaan": "shower"})],
               "Belum ada, Kak. Butuh berapa, dan mau dikabari kalau sudah ada?")
    chat.kirim("butuh 2, boleh kabarin ya", [("catat_permintaan", SHOWER)], "Siap Kak, nanti dikabari di sini.")
    assert log(chat.db)[-1]["hasil"] | {"pesan": ""} == {"dicatat": True, "barang": "shower mandi", "jumlah": "2 buah", "pesan": ""}
    r = satu(chat.db, "SELECT barang, jumlah::int, satuan, harga, status FROM permintaan")
    assert r == {"barang": "shower mandi", "jumlah": 2, "satuan": "buah", "harga": None, "status": "menunggu"}
    chat.kirim("oke", "Baik, Kak.")
    assert "shower mandi" in chat.llm.dilihat[0]                      # AI tahu apa yang sedang ditunggu


@pytest.mark.parametrize("pesan, galat", [
    ("jual shower ga?", "jumlah_belum_disebut"),                        # cuma bertanya
    ("shower 2 buah ada?", "belum_mau_dikabari"),                       # belum ditanya mau dikabari atau tidak
    ("butuh 2 sih, tapi ga usah dikabarin", "belum_mau_dikabari"),
])
def test_yang_cuma_bertanya_tidak_dihitung(chat, pesan, galat):  # noqa: F811
    chat.kirim(pesan, [("catat_permintaan", SHOWER)], "Belum ada, Kak.")
    assert log(chat.db)[-1]["hasil"]["error"] == galat
    assert status_permintaan(chat.db) == []


def test_jumlah_karangan_ai_ditolak(chat):  # noqa: F811
    chat.kirim("shower 2 buah, kabarin ya", [("catat_permintaan", SHOWER | {"jumlah": 20})], "Berapa buah, Kak?")
    assert log(chat.db)[-1]["hasil"]["error"] == "jumlah_belum_disebut"


def test_barang_yang_ternyata_ada_tidak_dicatat(chat):  # noqa: F811
    chat.kirim("keramik lantai 40x40 butuh 5 dus kabarin ya",
               [("catat_permintaan", {"barang": "keramik lantai 40x40", "jumlah": 5, "satuan": "dus"})], "Ada, Kak.")
    h = log(chat.db)[-1]["hasil"]
    assert h["error"] == "ada_di_toko" and f"product_id {GRANITAMA}" in h["pesan"]
    chat.kirim("semen garudaku 50 sak kabarin ya",
               [("catat_permintaan", {"barang": "semen", "product_id": SEMEN, "jumlah": 50, "satuan": "sak"})], "Stoknya cukup, Kak.")
    assert log(chat.db)[-1]["hasil"]["error"] == "stok_cukup"
    assert status_permintaan(chat.db) == []


def test_customer_tidak_mau_menunggu_lagi(chat):  # noqa: F811
    chat.kirim("shower 2 buah kabarin ya", [("catat_permintaan", SHOWER)], "Siap.")
    chat.kirim("ga jadi deh showernya", [("catat_permintaan", SHOWER | {"barang": "shower", "batal": True})], "Baik, Kak.")
    assert status_permintaan(chat.db) == ["tidak_jadi"]


# --- Barang dicari: hitungan yang tidak bisa dikacaukan ---

def test_satu_orang_dihitung_sekali(db):
    stok(db, SEMEN, 10)
    a, c = b.customer(db), b.customer(db, "6282222222222")
    for n in (500, 80, 50):
        cari(db, a, jumlah=n)
    cari(db, c, jumlah=30)
    with db() as x:
        g, = permintaan.daftar(x)
    assert [(int(o["jumlah"]), o["belanja"]) for o in g["orang"]] == [(50, 0), (30, 0)]     # yang terakhir disebut
    assert (int(g["jumlah"]), g["nilai"]) == (80, 80 * 68000)


def test_satu_nomor_dibatasi(db):
    cid = b.customer(db)
    for n in range(5):
        cari(db, cid, None, 1, f"barang{n} aneh", "buah")
    with pytest.raises(Galat) as e:
        cari(db, cid, None, 1, "satu lagi", "buah")
    assert e.value.kode == "terlalu_banyak"
    cari(db, cid, None, 3, "Aneh Barang0", "buah")                        # barang yang sama, urutan kata beda: jumlahnya diperbarui
    assert satu(db, "SELECT count(*)::int n, max(jumlah)::int j FROM permintaan") == {"n": 5, "j": 3}


# --- Barang dicari: dikabari ---

def test_barang_masuk_mengabari_sesuai_antrean(db):
    stok(db, SEMEN, 10)
    orang = [b.customer(db, f"62811111111{n}") for n in range(4)]
    for cid, n in zip(orang, (50, 200, 30, 40)):
        cari(db, cid, jumlah=n)
    assert masuk(db, SEMEN, 80) == 2                                      # 90 sak: cukup untuk 50 dan 30; 200 dan 40 menunggu lagi
    assert status_permintaan(db) == ["dikabari", "menunggu", "dikabari", "menunggu"]
    isi = notif(db, "barang_ada")
    assert "Semen Portland 50 kg (Garudaku) yang Kakak tunggu sudah ada. Harganya Rp68.000 per sak." in isi[0]
    assert "Masih butuh 50 sak?" in isi[0] and "belum disisihkan" in isi[0]
    assert b.stok(db) == (90, 0)                                          # stok tidak ditahan, jadi tidak bisa dikunci orang iseng
    tugas.pagi()                                                          # yang pertama tidak membalas: giliran berikutnya
    assert status_permintaan(db) == ["dikabari", "menunggu", "dikabari", "dikabari"]
    tugas.pagi()
    assert len(notif(db, "barang_ada")) == 3                              # tidak ada yang dikabari dua kali


def test_opname_dan_barang_baru_ikut_mengabari(api, db):  # noqa: F811
    h, cid = api.masuk("admin"), b.customer(db)
    cari(db, cid, None, 2, "shower", "buah")
    pid = api.post("/api/produk", headers=h, json={"nama": "Shower", "merek": "Contoh", "kategori": "sanitasi", "satuan": "buah",
                                                   "harga": 250000}).json()["id"]
    mid = api.get("/api/permintaan", headers=h).json()[0]["id"]
    assert api.post(f"/api/permintaan/{mid}/hubungkan", headers=h, json={"product_id": pid}).json() == {"dikabari": 0}  # belum ada stok
    g, = api.get("/api/permintaan", headers=h).json()
    assert (g["barang"], g["product_id"], g["nilai"]) == ("Shower (Contoh)", pid, 500000)
    r = api.post("/api/stok/opname", headers=h, json={"product_id": pid, "jumlah_hitung": 3, "alasan": "stok awal"}).json()
    assert r["pelanggan_dikabari"] == 1 and "Shower (Contoh)" in notif(db, "barang_ada")[0]
    assert kode(api.post(f"/api/permintaan/{mid}/hubungkan", headers=h, json={"product_id": pid})) == (409, "tidak_menunggu")


def test_tidak_disediakan_dan_diabaikan(api, db):  # noqa: F811
    h = api.masuk("admin")
    a, c, d = (b.customer(db, f"62811111111{n}") for n in range(3))
    ids = [cari(db, x, None, 2, nama, "buah")["id"] for x, nama in ((a, "shower"), (c, "Shower"), (d, "shower"))]
    assert api.post(f"/api/permintaan/{ids[2]}/abaikan", headers=h).json() == {"dikabari": 0}
    assert api.post(f"/api/permintaan/{ids[0]}/tutup", headers=h).json() == {"dikabari": 2}
    assert status_permintaan(db) == ["tidak_disediakan", "tidak_disediakan", "diabaikan"]
    assert len(notif(db, "barang_tidak_disediakan")) == 2                  # yang diabaikan tidak menerima pesan
    assert api.get("/api/laporan-penyelamat", headers=h).json()["dicari"]["orang"] == 2
    assert kode(api.post(f"/api/permintaan/{ids[0]}/tutup", headers=h)) == (409, "tidak_menunggu")
    supir = api.masuk("supir1")
    for url in ("permintaan", "barang-sisa", "laporan-penyelamat"):
        assert api.get(f"/api/{url}", headers=supir).status_code == 403


def test_terlalu_lama_menunggu_dihentikan(db):
    stok(db, SEMEN, 1)
    cari(db, b.customer(db))
    with db() as c:
        c.execute("UPDATE permintaan SET diubah_pada=now() - interval '31 days'")
    tugas.pagi()
    assert status_permintaan(db) == ["kedaluwarsa"] and masuk(db, SEMEN, 100) == 0


# --- Barang sisa ---

@pytest.mark.parametrize("jumlah, dapat", [(7, True), (5, True), (4, False), (1, False), (8, False)])
def test_harga_sisa_hanya_kalau_jumlahnya_pas(chat, jumlah, dapat):  # noqa: F811
    jadikan_sisa(chat.db)
    chat.kirim(f"keramik lantai {jumlah} dus", [("cek_stok_harga", {"items": [{"product_id": LANTAINDAH, "jumlah": jumlah}]})], "Ada, Kak.")
    h = log(chat.db)[-1]["hasil"]
    assert ("stok_terakhir" in h) == dapat
    if dapat:
        t, = h["stok_terakhir"]
        assert (t["merek"], t["harga_per_satuan"], t["harga_biasa"], t["jumlah"]) == ("Granitama", "Rp50.000", "Rp74.000", str(jumlah))
    else:
        assert "50.000" not in json.dumps(h)


def test_kebutuhan_teras_dijodohkan_dengan_sisa(chat):  # noqa: F811
    sid = jadikan_sisa(chat.db)
    r = chat.kirim("keramik buat teras 6 meter persegi butuh berapa?", [("hitung_kebutuhan", {"jenis": "keramik_lantai", "luas_m2": 6})],
                   "Kira-kira 7 dus. Ada Granitama motif batu, stok terakhir pas 7 dus, Rp50.000 per dus.")
    assert "Rp50.000" in r and log(chat.db)[-1]["hasil"]["stok_terakhir"][0]["subtotal"] == "Rp350.000"
    chat.kirim("boleh yang itu, ambil sendiri bayar di toko", [("buat_draf_order", {
        "items": [{"product_id": GRANITAMA, "jumlah": 7}], "metode_bayar": "toko", "pengambilan": "ambil"})], "Ini pesanannya, Kak.")
    assert "Rp50.000 per dus kalau ambil 7 dus" in chat.llm.dilihat[0]    # tetap ingat harga yang tadi ditawarkan
    assert item(chat.db, 1) == {"harga": 50000, "harga_khusus": True, "sisa_id": sid}


def test_bertanya_daftar_sisa_tidak_membocorkan_apa_pun(chat):  # noqa: F811
    jadikan_sisa(chat.db)
    chat.kirim("ada barang sisa atau diskon apa aja?", [("cari_produk", {"pertanyaan": "keramik lantai sisa diskon"})],
               [("cek_stok_harga", {"items": [{"product_id": GRANITAMA}]})], "Sedang butuh barang apa, Kak?")
    semua = json.dumps([x["hasil"] for x in log(chat.db)]) + "".join(chat.llm.dilihat)
    assert "50.000" not in semua and "Rp74.000" in semua
    assert "cuci gudang" in prompt.sistem()


def test_harga_sisa_tidak_bisa_dibawa_ke_jumlah_lain(db):
    """Pura-pura butuh 7 dus supaya dapat harga sisa, lalu pesanannya diubah jadi 1 dus."""
    jadikan_sisa(db)
    cid = b.customer(db)
    pas = b.draf(db, cid, jumlah=7, produk=GRANITAMA)
    assert item(db, pas)["harga"] == 50000
    sedikit = b.draf(db, cid, jumlah=1, produk=GRANITAMA)
    assert item(db, sedikit) == {"harga": 74000, "harga_khusus": False, "sisa_id": None}
    assert b.status(db, pas) == "batal"


def test_harga_sisa_yang_dihentikan_tidak_berlaku_di_draf_lama(db):
    sid = jadikan_sisa(db)
    cid = b.customer(db)
    oid = b.draf(db, cid, jumlah=7, produk=GRANITAMA)
    with db() as c:
        sisa.berhenti(c, b.ADMIN, sid)
    with pytest.raises(Galat) as e, db() as c:
        order.konfirmasi(c, cid, oid)
    assert e.value.kode == "harga_berubah"
    assert item(db, b.draf(db, cid, jumlah=7, produk=GRANITAMA))["harga"] == 74000


def test_stok_baru_tidak_ikut_harga_sisa(db):
    jadikan_sisa(db)
    masuk(db, GRANITAMA, 100)
    assert item(db, b.draf(db, b.customer(db), jumlah=100, produk=GRANITAMA))["harga"] == 74000
    assert satu(db, "SELECT count(*) n FROM barang_sisa WHERE berhenti_pada IS NULL")["n"] == 0


def test_kasir_tetap_memakai_harga_toko(api, db):  # noqa: F811
    jadikan_sisa(db)
    r = api.post("/api/kasir/penjualan", headers=api.masuk("admin"),
                 json={"items": [{"product_id": GRANITAMA, "jumlah": 7}], "uang_diterima": 600000}).json()
    assert r["total"] == 7 * 74000


def test_admin_mengubah_pesanan_barang_sisa(db):
    sid = jadikan_sisa(db)
    cid = b.customer(db)
    oid = b.terkonfirmasi(db, cid, jumlah=7, produk=GRANITAMA)
    with db() as c:
        order.ubah(c, b.ADMIN, oid, catatan="tes")
    assert item(db, oid) == {"harga": 50000, "harga_khusus": True, "sisa_id": sid}
    with db() as c:
        order.konfirmasi(c, cid, oid)
        order.ubah(c, b.ADMIN, oid, items=[{"product_id": GRANITAMA, "jumlah": tools.Decimal(7), "harga": 45000}])
    assert item(db, oid) == {"harga": 45000, "harga_khusus": True, "sisa_id": None}


def test_admin_memilih_barang_sisa(api, db):  # noqa: F811
    h = api.masuk("admin")
    stok(db, GRANITAMA, 7), stok(db, LANTAINDAH, 0)
    assert api.get("/api/barang-sisa", headers=h).json() == {"ditawarkan": [], "lama_tidak_laku": []}    # toko baru: belum bisa menilai
    with db() as c:
        c.execute("UPDATE products SET created_at=now() - interval '90 days' WHERE id = ANY(%s)", ([SEMEN, BATUKOKOH, LANTAINDAH, GRANITAMA],))
        c.execute("UPDATE stock_movements SET created_at=now() - interval '90 days'")
        for produk, jenis, lalu in ((SEMEN, "keluar", 5), (BATUKOKOH, "masuk", 5), (GRANITAMA, "keluar", 80)):
            c.execute("INSERT INTO stock_movements (product_id, jenis, jumlah, ref_type, ref_id, created_at) VALUES (%s,%s,1,'order',1,now()-%s)",
                      (produk, jenis, timedelta(days=lalu)))
    lama, = api.get("/api/barang-sisa", headers=h).json()["lama_tidak_laku"]
    assert (lama["product_id"], lama["nilai"]) == (GRANITAMA, 7 * 74000)
    cid = b.customer(db)
    cari(db, cid, GRANITAMA, 30)
    assert api.get("/api/barang-sisa", headers=h).json()["lama_tidak_laku"] == []      # sedang ditunggu orang, jadi bukan barang mati
    with db() as c:
        permintaan.tidak_jadi(c, cid, "", GRANITAMA)
    for produk, harga, galat in ((GRANITAMA, 74000, (422, "harga_terlalu_tinggi")), (LANTAINDAH, 1000, (409, "stok_habis")),
                                 (999, 1000, (404, "tidak_ditemukan"))):
        assert kode(api.post("/api/barang-sisa", headers=h, json={"product_id": produk, "harga": harga})) == galat
    for harga in (55000, 50000):
        r = api.post("/api/barang-sisa", headers=h, json={"product_id": GRANITAMA, "harga": harga})
        assert r.status_code == 201 and r.json()["harga"] == harga
    d = api.get("/api/barang-sisa", headers=h).json()
    assert [x["harga"] for x in d["ditawarkan"]] == [50000] and d["lama_tidak_laku"] == []
    assert api.post(f"/api/barang-sisa/{r.json()['id']}/berhenti", headers=h).status_code == 204
    assert kode(api.post(f"/api/barang-sisa/{r.json()['id']}/berhenti", headers=h)) == (409, "sudah_berhenti")


# --- Laporan ---

def minggu_ini(db):
    kini = datetime.now(ZONA).date()
    with db() as c:
        return laporan.hitung(c, kini - timedelta(days=6), kini)


def test_laporan_hanya_menghitung_yang_benar_jadi(db):
    stok(db, SEMEN, 10)
    a, c = b.customer(db), b.customer(db, "6282222222222")
    cari(db, a), cari(db, c, jumlah=20), cari(db, c, None, 2, "shower", "buah")
    r = minggu_ini(db)
    assert r["dicari"] == {"orang": 2, "barang": 2, "nilai": 70 * 68000, "tanpa_harga": 1} and r["diselamatkan"] == 0
    assert [(x["barang"], x["orang"]) for x in r["paling_dicari"]] == [("Semen Portland 50 kg (Garudaku)", 2), ("shower", 1)]

    b.disetujui(db, a, jumlah=5)                                          # membeli sebelum dikabari: bukan hasil kabar
    masuk(db, SEMEN, 200)
    b.disetujui(db, b.customer(db, "6283333333333"), jumlah=9)            # orang yang tidak pernah menunggu
    b.disetujui(db, a, jumlah=3, produk=BATUKOKOH)                        # barang lain
    b.terkonfirmasi(db, a, jumlah=50)                                     # belum disetujui admin
    assert minggu_ini(db)["jadi_beli"] == {"pesanan": 0, "nilai": 0}
    oid = b.disetujui(db, a, jumlah=40)
    assert minggu_ini(db)["jadi_beli"] == {"pesanan": 1, "nilai": 40 * 68000}
    with db() as x:
        order.batal_oleh_admin(x, b.ADMIN, oid, "tes", sudah_cek_mutasi=True)
    assert minggu_ini(db)["diselamatkan"] == 0


def test_barang_sisa_masuk_laporan_sekali(db):
    jadikan_sisa(db)
    b.disetujui(db, b.customer(db), jumlah=7, produk=GRANITAMA)
    r = minggu_ini(db)
    assert r["sisa"] == {"pesanan": 1, "nilai": 350000} and r["jadi_beli"]["nilai"] == 0 and r["diselamatkan"] == 350000


def test_laporan_mingguan_ke_admin(db):
    tugas.mingguan()
    assert notif(db, "laporan_mingguan") == []                            # minggu kosong tidak dilaporkan
    stok(db, SEMEN, 10)
    cari(db, b.customer(db)), cari(db, b.customer(db, "6282222222222"), None, 2, "shower", "buah")
    with db() as c:
        c.execute("UPDATE permintaan SET created_at='2026-12-23 10:00+07'")
    tugas.mingguan(date(2026, 12, 28)), tugas.mingguan(date(2027, 1, 4))
    isi, = notif(db, "laporan_mingguan")
    assert isi == ("Laporan minggu 21-12 sampai 27-12-2026\n"
                   "2 orang mencari barang yang tidak ada, kira-kira Rp3.400.000 (1 barang belum dijual, jadi belum ada harganya).\n"
                   "Paling dicari: Semen Portland 50 kg (Garudaku) (1 orang), shower (1 orang).\n"
                   "Jadi dibeli setelah dikabari: Rp0.\nJadi setelah ditanya lagi: Rp0.\nBarang sisa terjual: Rp0.")


def test_rekap_malam_menyebut_barang_dicari(db):
    tugas.malam()
    cari(db, b.customer(db), None, 2, "shower", "buah")
    tugas.malam()
    kosong, ada = notif(db, "rekap_harian")
    assert "Dicari tapi tidak ada" not in kosong and ada.endswith("Dicari tapi tidak ada: shower (1 orang)")
