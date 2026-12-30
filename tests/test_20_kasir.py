"""Kasir: tunai, transfer, dan DP, baik dibawa langsung maupun diantar supir."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import pytest

from app.config import ZONA
from app.debts import service as bon
from app.delivery import service as kirim
from app.orders import service as order
from app.penyelamat import laporan as penyelamat, permintaan
from app.reports import service as laporan
from tests import bantu as b
from tests.test_2_bisnis import gagal
from tests.test_3_api import api, kode  # noqa: F401  (api = fixture)

BARANG = [{"product_id": 1, "jumlah": 2}]  # 2 x Rp68.000
WA = "6281300000001"
ANTAR = {"pengambilan": "antar", "alamat": "Jl. Raya Leuwiliang 5", "ongkir": 20_000, "nomor_wa": WA}


def jual(db, **k):
    with db() as c:
        return order.penjualan_langsung(c, b.ADMIN, BARANG, **k)


def satu(db, q, *a):
    with db() as c:
        return c.execute(q, a).fetchone()


def sampai(db, oid):
    did = b.dikirim(db, oid)
    with db() as c:
        kirim.kirim_bukti(c, b.SUPIR1, did, "kirim/a.jpg")
        return kirim.terima_bukti(c, b.ADMIN, oid)


@pytest.mark.parametrize("bayar, masuk", [
    ({"metode_bayar": "toko", "uang_diterima": 200_000}, {"toko": 156_000, "transfer": 0}),
    ({"metode_bayar": "transfer"}, {"toko": 0, "transfer": 156_000}),
])
def test_dibayar_di_kasir_lalu_diantar(api, db, bayar, masuk):  # noqa: F811
    h = api.masuk("admin")
    r = api.post("/api/kasir/penjualan", headers=h, json={"items": BARANG, **ANTAR, **bayar})
    assert r.status_code == 201, r.text
    o = r.json()
    assert (o["status"], o["total"], o["ongkir"]) == ("disiapkan", 156_000, 20_000) and "LUNAS" in o["nota"]
    assert o["kembalian"] == (44_000 if "uang_diterima" in bayar else 0)
    assert b.stok(db) == (200, 2)                                         # ditahan, belum keluar dari toko
    assert sampai(db, o["id"])["status"] == "selesai" and b.stok(db) == (198, 0)
    with db() as c:
        uang = laporan.rekap(c, datetime.now(ZONA).date())["uang_masuk"]
    assert {k: uang[k] for k in masuk} == masuk and uang["total"] == 156_000


def test_dp_diantar_sisanya_jadi_bon_sekali(db):
    o = jual(db, metode_bayar="bon", nominal_dp=50_000, **ANTAR)
    assert "sudah dibayar Rp50.000, sisa Rp106.000" in o["nota"]
    with db() as c:
        r = bon.ringkasan(c, o["customer_id"])
    assert (r["tunggakan"], r["belum_selesai"]) == (106_000, 0)           # tidak dihitung dua kali
    sampai(db, o["id"])
    d = satu(db, "SELECT count(*) n, sum(sisa)::bigint sisa FROM debts")
    assert (d["n"], d["sisa"]) == (1, 106_000)


def test_dp_batal_tidak_ditagih_dan_admin_diingatkan(api, db):  # noqa: F811
    o = jual(db, metode_bayar="bon", nominal_dp=50_000, **ANTAR)
    with db() as c:
        c.execute("UPDATE debts SET jatuh_tempo=current_date")
        bon.buat_draf_pengingat(c)
        order.batal_oleh_admin(c, b.ADMIN, o["id"], "Pembeli tidak jadi")
    with db() as c:
        assert bon.ringkasan(c, o["customer_id"])["tunggakan"] == 0 and bon.buat_draf_pengingat(c) == 0
    assert satu(db, "SELECT count(*) n FROM reminders")["n"] == 0 and b.stok(db) == (200, 0)
    assert api.get("/api/bon?belum_lunas=false", headers=api.masuk("admin")).json()["data"] == []  # bukan bon yang lunas
    assert "(BATAL)" in api.get(f"/api/orders/{o['id']}/nota", headers=api.masuk("admin")).json()["nota"]
    isi = satu(db, "SELECT isi FROM notifications WHERE jenis='dp_dikembalikan'")["isi"]
    assert "Rp50.000" in isi and "dikembalikan" in isi
    assert "DP Rp50.000" in satu(db, "SELECT isi FROM notifications WHERE jenis='order_batal' AND tujuan=%s", WA)["isi"]


def test_dibawa_langsung(db):
    tf = jual(db, metode_bayar="transfer", ref_mutasi=" TRX-1 ")
    dp = jual(db, metode_bayar="bon", nominal_dp=36_000, nomor_wa="0813-0000-0001", nama_customer="Bu Yanti")
    assert tf["status"] == dp["status"] == "selesai" and b.stok(db) == (196, 0)
    assert satu(db, "SELECT ref_mutasi r FROM payments WHERE order_id=%s", tf["id"])["r"] == "TRX-1"
    assert satu(db, "SELECT nomor_wa n FROM customers WHERE id=%s", dp["customer_id"])["n"] == WA
    assert satu(db, "SELECT sisa FROM debts WHERE order_id=%s", dp["id"])["sisa"] == 100_000


@pytest.mark.parametrize("isi, galat", [
    ({"metode_bayar": "toko", "uang_diterima": 150_000, **ANTAR}, "uang_kurang"),   # ongkir ikut dihitung
    ({"metode_bayar": "transfer", **ANTAR, "alamat": " "}, "alamat_wajib"),
    ({"metode_bayar": "transfer", **ANTAR, "nomor_wa": None}, "pelanggan_wajib"),
    ({"metode_bayar": "bon", "nominal_dp": 10_000}, "pelanggan_wajib"),
    ({"metode_bayar": "bon", "nominal_dp": 136_000, "nomor_wa": WA}, "dp_terlalu_besar"),
    ({"metode_bayar": "transfer", "nomor_wa": "bukan nomor"}, "nomor_tidak_valid"),
])
def test_isian_salah_ditolak_tanpa_sisa(db, isi, galat):
    with gagal(galat):
        jual(db, **isi)
    assert satu(db, "SELECT count(*) n FROM orders")["n"] == 0 and b.stok(db) == (200, 0)


@pytest.mark.parametrize("isi", [
    {"metode_bayar": "toko", "uang_diterima": 200_000, **ANTAR},
    {"metode_bayar": "transfer", **ANTAR},
    {"metode_bayar": "bon", "nominal_dp": 50_000, **ANTAR},
])
def test_klik_berkali_kali_tercatat_sekali(db, isi):
    with ThreadPoolExecutor(4) as p:
        r = list(p.map(lambda _: jual(db, **isi, kunci="kunci-kasir-9"), range(4)))
    assert len({x["id"] for x in r}) == 1 and len({(x["kembalian"], x["nota"]) for x in r}) == 1
    assert b.stok(db) == (200, 2) and satu(db, "SELECT count(*) n FROM customers")["n"] == 1
    beda = {"alamat": "Cibungbulang", "ongkir": 5_000, "nomor_wa": "6281300000002"}
    for k, v in beda.items():
        with gagal("kunci_dipakai"):
            jual(db, **{**isi, k: v}, kunci="kunci-kasir-9")


def test_nota_dikirim_ke_nomor_yang_benar(api, db):  # noqa: F811
    h = api.masuk("admin")
    o = jual(db, metode_bayar="transfer")                                 # tanpa nomor
    alamat = f"/api/orders/{o['id']}/nota/kirim"
    assert kode(api.post(alamat, headers=h, json={})) == (409, "nomor_kosong")
    assert kode(api.post(alamat, headers=h, json={"nomor_wa": "abc"})) == (409, "nomor_tidak_valid")
    assert api.post(alamat, headers=h, json={"nomor_wa": "0813 0000 0001"}).json()["tujuan"] == WA
    n = satu(db, "SELECT tujuan, isi FROM notifications WHERE jenis='nota'")
    assert n["tujuan"] == WA and "Rp136.000" in n["isi"]
    dp = jual(db, metode_bayar="bon", nominal_dp=36_000, nomor_wa=WA)
    assert api.get(f"/api/orders/{dp['id']}", headers=h).json()["utang"]["sisa"] == 100_000


def test_beli_di_kasir_setelah_dikabari_ikut_laporan(db):
    """Yang menunggu barang sering datang langsung ke toko, bukan membalas chat."""
    cid = b.customer(db, WA)
    with db() as c:
        c.execute("INSERT INTO permintaan (customer_id, product_id, barang, kunci, jumlah, satuan, harga, status, dikabari_pada) "
                  "VALUES (%s,1,'Semen','p1',2,'sak',68000,'dikabari',now() - interval '1 hour')", (cid,))
    jual(db, uang_diterima=136_000, nomor_wa=WA)
    hari = datetime.now(ZONA).date()
    with db() as c:
        assert "136.000" in penyelamat.teks(penyelamat.hitung(c, hari, hari))
        assert permintaan.ditunggu(c, cid) == []
