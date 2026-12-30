"""Hasil kerja AI dan saran restok dari penjualan. Yang dijaga: angkanya jujur, dan tidak meramal dari data yang terlalu sedikit."""
from datetime import datetime, timedelta

import pytest

from app.config import ZONA
from app.inventory import service as gudang
from app.jobs import tugas
from app.orders import service as order
from app.whatsapp import notifikasi
from tests import bantu as b
from tests.test_3_api import api, kode  # noqa: F401

SIANG = datetime.now(ZONA).replace(hour=0, minute=0, second=0, microsecond=0) - timedelta(days=1) + timedelta(hours=10)


# --- Hasil kerja AI ---

def chat(db, cid, *isi, waktu=SIANG):
    """isi: (arah, detik sejak waktu)."""
    with db() as c:
        for arah, detik in isi:
            c.execute("INSERT INTO chat_messages (customer_id, arah, isi, created_at) VALUES (%s,%s,'x',%s)",
                      (cid, arah, waktu + timedelta(seconds=detik)))


def tanya_admin(db, cid, dibalas_menit=None, waktu=SIANG):
    with db() as c:
        n = notifikasi.ke_admin(c, "diteruskan", "tanya", cid)
        c.execute("UPDATE notifications SET created_at=%s, dibalas_pada=%s WHERE id=%s",
                  (waktu, dibalas_menit and waktu + timedelta(minutes=dibalas_menit), n))


def kinerja(api, hari=7):  # noqa: F811
    return api.get(f"/api/kinerja-ai?hari={hari}", headers=api.masuk("admin")).json()


def test_tanpa_chat_tidak_mengarang_angka(api, db):  # noqa: F811
    r = kinerja(api)
    assert (r["percakapan"], r["detik_ai"], r["admin"], r["pesanan"]["masuk"]) == (
        0, None, {"pertanyaan": 0, "dibalas": 0, "detik": None}, 0)
    assert kode(api.get("/api/kinerja-ai?hari=0", headers=api.masuk("admin")))[0] == 422
    assert api.get("/api/kinerja-ai", headers=api.masuk("supir1")).status_code == 403


def test_percakapan_dan_kecepatan(api, db):  # noqa: F811
    a, c2, c3 = (b.customer(db, f"62811000000{n}") for n in range(3))
    chat(db, a, ("masuk", 0), ("keluar", 10), ("masuk", 60), ("keluar", 80))
    chat(db, a, ("masuk", 0), ("keluar", 30), waktu=SIANG - timedelta(days=1))               # hari lain = percakapan lain
    chat(db, c2, ("masuk", 0), ("masuk", 5), ("keluar", 500), ("keluar", 900))               # beruntun: tidak dipakai mengukur
    chat(db, c3, ("masuk", 0), ("keluar", 20), waktu=SIANG + timedelta(hours=11))            # jam 21
    chat(db, c3, ("masuk", 0), ("keluar", 9999), waktu=SIANG - timedelta(days=20))
    tanya_admin(db, c2, dibalas_menit=30), tanya_admin(db, c2, dibalas_menit=10), tanya_admin(db, c2)
    with db() as c:                                            # pesan otomatis ke admin tanpa pertanyaan customer tidak dihitung
        notifikasi.ke_admin(c, "order_baru", "x", a)
    r = kinerja(api)
    assert (r["percakapan"], r["dijawab_sendiri"], r["ditanyakan"], r["pesan"], r["pesan_luar_jam"]) == (4, 3, 1, 6, 1)
    assert r["detik_ai"] == 20 and r["admin"] == {"pertanyaan": 3, "dibalas": 2, "detik": 1200}
    assert kinerja(api, 30)["percakapan"] == 5


@pytest.mark.parametrize("jam, luar", [(6, 1), (7, 0), (16, 0), (17, 1)])
def test_batas_jam_kerja(api, db, jam, luar):  # noqa: F811
    chat(db, b.customer(db), ("masuk", 59), waktu=SIANG.replace(hour=jam))
    assert kinerja(api)["pesan_luar_jam"] == luar


def test_keputusan_admin_atas_pesanan(api, db):  # noqa: F811
    cid = b.customer(db)
    b.lunas(db, cid, jumlah=1)                                                               # langsung
    bon = b.disetujui(db, cid, metode="bon", pengambilan="ambil", jumlah=2)                  # langsung, selesai
    diubah, ditolak, _ = (b.terkonfirmasi(db, cid, jumlah=1) for _ in range(3))              # yang ketiga belum diputuskan
    b.draf(db, cid)                                                                          # belum disetujui customer
    with db() as c:
        from app.delivery import service as kirim
        kirim.siapkan(c, b.ADMIN, bon, True), order.serahkan(c, b.ADMIN, bon, None)
        order.ubah(c, b.ADMIN, diubah, catatan="x"), order.konfirmasi(c, cid, diubah), order.setujui(c, b.ADMIN, diubah, 0)
        order.tolak(c, b.ADMIN, ditolak, "jauh")
        order.penjualan_langsung(c, b.ADMIN, [{"product_id": 1, "jumlah": 1}], 100_000)      # kasir bukan hasil AI
    assert kinerja(api)["pesanan"] == {"masuk": 5, "langsung": 2, "diubah": 1, "ditolak": 1, "belum": 1,
                                       "selesai": 1, "nilai_selesai": 136_000}


# --- Saran restok ---

def jual(db, produk, *penjualan):
    """penjualan: (hari yang lalu, jumlah). Stok tidak ikut diubah, supaya tiap tes menentukan sendiri."""
    with db() as c:
        for n, (lalu, jumlah) in enumerate(penjualan):
            c.execute("INSERT INTO stock_movements (product_id, jenis, jumlah, ref_type, ref_id, created_at) "
                      "VALUES (%s,'keluar',%s,'order',%s, now() - %s)", (produk, -jumlah, produk * 100 + n, timedelta(days=lalu)))


def stok(db, produk, jumlah, minimum):
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=%s, stok_minimum=%s WHERE product_id=%s", (jumlah, minimum, produk))


def saran(db):
    with db() as c:
        gudang.buat_saran_restok(c)
        return {r["product_id"]: (int(r["jumlah_saran"]), r["terjual"] and int(r["terjual"]), r["hari_data"], r["sisa_hari"])
                for r in c.execute("SELECT * FROM restock_suggestions WHERE status='draf'")}


@pytest.fixture
def cukup(db):
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=1000, stok_minimum=10")
    return db


def test_laris_disarankan_sebelum_di_bawah_minimal(cukup):
    jual(cukup, 1, (29, 100), (15, 100), (2, 100))                                           # 10 per hari
    stok(cukup, 1, 45, 10)
    assert saran(cukup) == {1: (105, 300, 30, 4)}                                            # 14 hari x 10 + 10 - 45
    stok(cukup, 1, 70, 10)
    assert saran(cukup) == {}                                                                # masih cukup 7 hari


def test_jarang_laku_tidak_ditumpuk(cukup):
    jual(cukup, 1, (29, 1), (15, 1), (2, 1))
    stok(cukup, 1, 8, 10)
    assert saran(cukup) == {1: (4, 3, 30, 80)}                                               # bukan 12 seperti aturan 2x minimal


def test_data_sedikit_memakai_batas_minimal(cukup):
    jual(cukup, 2, (29, 1))                                                                  # toko sudah jualan 30 hari
    jual(cukup, 1, (3, 400), (1, 400))                                                       # baru dua pembeli
    stok(cukup, 1, 20, 10), stok(cukup, 2, 4, 10)
    assert saran(cukup) == {2: (16, None, None, None)}


def test_pembulatan_tidak_menambah_satu(cukup):
    jual(cukup, 8, (27, 1500), (15, 1500), (2, 1500))
    stok(cukup, 8, 0, 300)
    assert saran(cukup)[8] == (2550, 4500, 28, 0)
    stok(cukup, 8, 1125, 300)                                                                # tepat 7 hari: belum perlu
    assert saran(cukup) == {}


def test_toko_baru_buka_belum_meramal(cukup):
    jual(cukup, 1, (3, 100), (2, 100), (1, 100))
    stok(cukup, 1, 50, 10)
    assert saran(cukup) == {}
    jual(cukup, 3, (6, 1))                                                                   # sekarang sudah 7 hari
    assert saran(cukup)[1][1:3] == (300, 7)


def test_penggantian_dan_penjualan_lama_tidak_dihitung(cukup):
    jual(cukup, 1, (60, 900), (20, 10), (10, 10), (5, 10))
    with cukup() as c:
        c.execute("INSERT INTO stock_movements (product_id, jenis, jumlah, ref_type, ref_id) VALUES (1,'keluar',-500,'penggantian',1)")
    stok(cukup, 1, 5, 10)
    assert saran(cukup)[1] == (19, 30, 30, 5)


def test_kabar_pagi_menyebut_yang_paling_mendesak(cukup):
    jual(cukup, 1, (29, 100), (15, 100), (2, 100)), jual(cukup, 2, (29, 100), (15, 100), (2, 100))
    stok(cukup, 1, 45, 10), stok(cukup, 2, 0, 10), stok(cukup, 3, 1, 10)
    tugas.pagi()
    with cukup() as c:
        isi = [r["isi"] for r in c.execute("SELECT isi FROM notifications WHERE jenis='stok_menipis'")]
    assert len(isi) == 1 and isi[0].startswith("3 barang perlu dibeli lagi") and "habis kira-kira 4 hari lagi" in isi[0]
    assert isi[0].index("tidak cukup untuk hari ini") < isi[0].index("4 hari lagi") and isi[0].count("\n- ") == 2
