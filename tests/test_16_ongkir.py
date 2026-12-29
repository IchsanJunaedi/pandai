"""Ongkir diisi admin per order, saran dari kiriman sebelumnya, dan pengingat pesanan yang belum disetujui."""
from datetime import datetime, timedelta

import pytest

from app.config import ZONA
from app.jobs import tugas
from app.orders import service as order
from tests import bantu as b
from tests.test_2_bisnis import gagal
from tests.test_3_api import api, kode  # noqa: F401

KAREHKEL, CIBEBER = "Jl. Melati 5, Desa Karehkel, Leuwiliang", "Kp. Baru, Desa Cibeber, Leuwiliang"


def pesan(db, cid, alamat=KAREHKEL, metode="transfer", pengambilan="antar"):
    with db() as c:
        o = order.buat_draf(c, cid, [{"product_id": 1, "jumlah": 10}], metode, pengambilan, alamat)
        order._tandai_ringkasan(c, o["id"])
        order.konfirmasi(c, cid, o["id"])
    return o["id"]


def setujui(db, oid, ongkir=None):
    with db() as c:
        return order.setujui(c, b.ADMIN, oid, ongkir)


def ambil(db, oid):
    with db() as c:
        return c.execute("SELECT * FROM orders WHERE id=%s", (oid,)).fetchone()


def isi_pesan(db, jenis):
    with db() as c:
        return [r["isi"] for r in c.execute("SELECT isi FROM notifications WHERE jenis=%s ORDER BY id", (jenis,))]


def saran(db, cid, alamat=KAREHKEL):
    oid = pesan(db, cid, alamat)
    with db() as c:
        s = order.saran_ongkir(c, order.ambil(c, oid))
        order.tolak(c, b.ADMIN, oid, "tes")
    return s["nominal"], s["sumber"]


def test_angka_admin_yang_ditagih_bukan_sarannya(api, db):  # noqa: F811
    h, oid = api.masuk("admin"), pesan(db, b.customer(db))
    d = api.get(f"/api/orders/{oid}", headers=h).json()
    assert d["saran_ongkir"] == {"nominal": 45000, "sumber": "tarif"} and (d["ongkir_diisi"], d["total"]) == (False, 680000)
    assert "Isi ongkirnya di dashboard" in isi_pesan(db, "order_baru")[0] and KAREHKEL in isi_pesan(db, "order_baru")[0]
    assert kode(api.post(f"/api/orders/{oid}/setujui", headers=h, json={})) == (422, "ongkir_belum_diisi")
    assert kode(api.post(f"/api/orders/{oid}/setujui", headers=h, json={"ongkir": -1})) == (422, "input_tidak_valid")
    assert ambil(db, oid)["status"] == "menunggu_admin"

    r = api.post(f"/api/orders/{oid}/setujui", headers=h, json={"ongkir": 10000}).json()
    assert (r["status"], r["ongkir"], r["total"], r["ongkir_diisi"]) == ("menunggu_bayar", 10000, 690000, True)
    with db() as c:
        assert b.nominal(c, oid) == 690000 + r["kode_unik"]
    assert "Barang Rp680.000 + ongkir Rp10.000 = Rp690.000" in isi_pesan(db, "order_disetujui")[0]
    assert api.get(f"/api/orders/{oid}", headers=h).json()["saran_ongkir"] is None


def test_gratis_ongkir_harus_diisi_nol(db):
    oid = pesan(db, b.customer(db))
    with gagal("ongkir_belum_diisi"):
        setujui(db, oid)
    o = setujui(db, oid, 0)
    assert (o["total"], o["ongkir_diisi"], o["status"]) == (680000, True, "menunggu_bayar")


def test_bon_diantar_disetujui_customer_lagi_sebelum_jadi_utang(db):
    cid = b.customer(db)
    oid = pesan(db, cid, metode="bon")
    assert setujui(db, oid, 25000)["status"] == "draf" and b.stok(db) == (200, 0)
    r = isi_pesan(db, "order_diubah")[0]
    assert "Ongkir: Rp25.000" in r and "Total: Rp705.000" in r and f"SETUJU #{oid}" in r
    with db() as c:
        order.konfirmasi(c, cid, oid)
    o = setujui(db, oid)                                       # ongkirnya sudah ada, tidak ditanya dua kali
    assert (o["status"], o["total"]) == ("disiapkan", 705000) and b.stok(db) == (200, 10)
    assert setujui(db, pesan(db, cid, metode="bon"), 0)["status"] == "disiapkan"       # gratis: totalnya tidak berubah


def test_ambil_sendiri_tanpa_ongkir(db):
    oid = pesan(db, b.customer(db), pengambilan="ambil")
    with gagal("tanpa_ongkir"):
        setujui(db, oid, 5000)
    assert setujui(db, oid)["total"] == 680000


def test_saran_ongkir_dari_kiriman_sebelumnya(db):
    a, langganan, baru = (b.customer(db, f"62811000000{n}") for n in range(3))
    assert saran(db, a) == (45000, "tarif")
    for cid, ongkir in ((a, 25000), (a, 25000), (langganan, 10000)):
        setujui(db, pesan(db, cid), ongkir)
    assert saran(db, langganan) == (10000, "pelanggan")        # harga khususnya tidak terbawa ke orang lain
    assert saran(db, baru) == (25000, "daerah")
    assert saran(db, baru, "Gang 3, karehkel leuwiliang") == (25000, "daerah")
    assert saran(db, baru, CIBEBER) == (45000, "tarif")
    assert saran(db, baru, "dekat masjid") == (45000, "tarif")
    setujui(db, pesan(db, a), 30000)
    assert saran(db, a) == (30000, "pelanggan")


def test_ubah_order_tidak_membuat_ongkir_gratis_atau_salah_alamat(db):
    cid = b.customer(db)
    oid = pesan(db, cid)

    def ubah(**isi):
        with db() as c:
            o = order.ubah(c, b.ADMIN, oid, **isi)
            order.konfirmasi(c, cid, oid)
        return o["ongkir"], o["ongkir_diisi"], o["total"]
    assert ubah(catatan="tes") == (0, False, 680000)
    assert "Ongkir: dihitung admin" in isi_pesan(db, "order_diubah")[-1]
    assert ubah(ongkir=20000) == (20000, True, 700000)
    assert ubah(catatan="lagi") == (20000, True, 700000)
    assert ubah(alamat=CIBEBER) == (0, False, 680000)          # ongkir Karehkel tidak dipakai untuk Cibeber
    assert ubah(pengambilan="ambil") == (0, True, 680000)
    assert ubah(pengambilan="antar", alamat=CIBEBER) == (0, False, 680000)


def test_admin_diingatkan_sekali_dan_hanya_di_jam_kerja(db):
    cid = b.customer(db)
    siang = datetime.now(ZONA).replace(hour=10, minute=0) + timedelta(days=1)
    satu, dua = pesan(db, cid), pesan(db, cid, CIBEBER)
    with db() as c:
        c.execute("UPDATE orders SET dikonfirmasi_pada=%s", (siang - timedelta(minutes=29),))
    tugas.ingatkan_setuju(siang)
    tugas.ingatkan_setuju(siang.replace(hour=17)), tugas.ingatkan_setuju(siang.replace(hour=6) + timedelta(days=1))
    assert isi_pesan(db, "ingat_setuju") == []
    tugas.ingatkan_setuju(siang + timedelta(minutes=1)), tugas.ingatkan_setuju(siang + timedelta(minutes=10))
    r = isi_pesan(db, "ingat_setuju")
    assert len(r) == 1 and r[0].startswith("2 pesanan") and f"#{satu}" in r[0] and f"#{dua}" in r[0]

    with db() as c:                                            # dikonfirmasi ulang setelah diubah: menunggu dari awal lagi
        order.ubah(c, b.ADMIN, satu, ongkir=20000)
        order.konfirmasi(c, cid, satu)
        c.execute("UPDATE orders SET dikonfirmasi_pada=%s WHERE id=%s", (siang + timedelta(minutes=20), satu))
    tugas.ingatkan_setuju(siang + timedelta(minutes=50))
    assert len(isi_pesan(db, "ingat_setuju")) == 2 and f"#{dua}" not in isi_pesan(db, "ingat_setuju")[1]


@pytest.mark.parametrize("metode", ["transfer", "bon"])
def test_harga_khusus_tetap_berlaku_saat_ongkir_diisi(db, metode):
    cid = b.customer(db)
    oid = pesan(db, cid, metode=metode)
    with db() as c:
        order.ubah(c, b.ADMIN, oid, items=[{"product_id": 1, "jumlah": 10, "harga": 60000}])
        order.konfirmasi(c, cid, oid)
    assert setujui(db, oid, 15000)["total"] == 615000
