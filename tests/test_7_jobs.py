from datetime import date, datetime, timedelta

import httpx
from fastapi.testclient import TestClient


from app.config import ZONA, pengaturan
from app.debts import service as bon
from app.delivery import service as kirim
from app.jobs import penjadwal, tugas
from app.orders import service as order
from app.payments import service as bayar
from app.reports import service as laporan
from app.reports import sheets
from app.whatsapp.pengirim import kirim_antrean
from tests import bantu as b


def jenis(db, j):
    with db() as c:
        return c.execute("SELECT count(*) n FROM notifications WHERE jenis=%s", (j,)).fetchone()["n"]


def geser(db, kolom, jam):
    with db() as c:
        c.execute(f"UPDATE orders SET {kolom} = now() + %s", (timedelta(hours=jam),))


def test_persetujuan_diingatkan_lalu_batal(db):
    oid = b.terkonfirmasi(db, b.customer(db))
    tugas.periksa_persetujuan()
    assert jenis(db, "ingat_persetujuan") == 0
    geser(db, "batas_waktu", 3)
    tugas.periksa_persetujuan(), tugas.periksa_persetujuan()
    assert jenis(db, "ingat_persetujuan") == 1 and b.stok(db) == (200, 10)
    geser(db, "batas_waktu", -1)
    tugas.periksa_persetujuan(), tugas.periksa_persetujuan()
    assert b.status(db, oid) == "batal" and b.stok(db) == (200, 0)
    assert jenis(db, "order_batal") == 1 and jenis(db, "order_kedaluwarsa") == 1


def test_belum_bayar_tidak_batal_otomatis(db):
    oid = b.disetujui(db, b.customer(db))
    geser(db, "batas_waktu", -1)
    tugas.periksa_persetujuan(), tugas.periksa_pembayaran(), tugas.periksa_pembayaran()
    assert b.status(db, oid) == "menunggu_bayar" and b.stok(db) == (200, 10)
    assert jenis(db, "perlu_cek_mutasi") == 1
    with db() as c:
        bayar.tandai_lunas(c, b.ADMIN, oid, b.nominal(c, oid), "R1")
        assert c.execute("SELECT perlu_cek_mutasi p FROM orders").fetchone()["p"] is False


def test_bukti_sudah_dikirim_tetap_kena_batas(db):
    oid = b.disetujui(db, b.customer(db))
    with db() as c:
        bayar.terima_bukti(c, oid, "x.jpg")
    geser(db, "batas_waktu", -1)
    tugas.periksa_pembayaran()
    assert jenis(db, "perlu_cek_mutasi") == 1 and b.status(db, oid) == "cek_bayar"


def test_belum_diambil_diingatkan_sekali(db):
    oid = b.disetujui(db, b.customer(db), metode="toko", pengambilan="ambil")
    with db() as c:
        kirim.siapkan(c, b.ADMIN, oid, True)
    tugas.periksa_pengambilan()
    assert jenis(db, "belum_diambil") == 0
    geser(db, "siap_pada", -25)
    tugas.periksa_pengambilan(), tugas.periksa_pengambilan()
    assert jenis(db, "belum_diambil") == 2 and b.status(db, oid) == "disiapkan"   # customer + admin


def selesai_bon(db, cid):
    oid = b.disetujui(db, cid, metode="bon", pengambilan="ambil")
    with db() as c:
        kirim.siapkan(c, b.ADMIN, oid, True)
        order.serahkan(c, b.ADMIN, oid, None)
    return oid


def test_pengingat_bon_hanya_terkirim_setelah_disetujui(db):
    selesai_bon(db, b.customer(db))
    tugas.pagi()
    assert jenis(db, "draf_pengingat") == 0               # belum mendekati jatuh tempo
    with db() as c:
        c.execute("UPDATE debts SET jatuh_tempo=current_date + 2")
    tugas.pagi(), tugas.pagi()
    kirim_antrean()
    with db() as c:
        assert [r["status"] for r in c.execute("SELECT status FROM reminders")] == ["draf"]
    assert jenis(db, "pengingat_bon") == 0
    with db() as c:
        assert bon.setujui_pengingat(c, b.ADMIN, 1)["status"] == "disetujui"
    kirim_antrean()
    with db() as c:
        assert c.execute("SELECT status s FROM reminders").fetchone()["s"] == "terkirim"
    tugas.pagi()                                          # jeda 7 hari
    with db() as c:
        assert c.execute("SELECT count(*) n FROM reminders").fetchone()["n"] == 1


def test_saran_restok(db):
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=stok_minimum + 1 WHERE jumlah_fisik <= stok_minimum")  # contoh yang menipis
        c.execute("UPDATE stocks SET jumlah_fisik=5 WHERE product_id=1")
    tugas.pagi(), tugas.pagi()
    with db() as c:
        r = c.execute("SELECT * FROM restock_suggestions").fetchall()
        assert len(r) == 1 and (r[0]["product_id"], int(r[0]["jumlah_saran"])) == (1, 75)
    assert b.stok(db) == (5, 0)


def test_rekap(db):
    cid = b.customer(db)
    oid = b.lunas(db, cid)
    did = b.dikirim(db, oid)
    with db() as c:
        kirim.kirim_bukti(c, b.SUPIR1, did, "x.jpg")
        kirim.terima_bukti(c, b.ADMIN, oid)
        order.penjualan_langsung(c, b.ADMIN, [{"product_id": 6, "jumlah": 100}], 100000)
    selesai_bon(db, cid)
    with db() as c:
        bon.bayar(c, b.ADMIN, 1, 80000)
    direfund = b.lunas(db, cid, jumlah=1)
    with db() as c:
        nominal_refund = b.nominal(c, direfund)
        bayar.refund(c, b.ADMIN, direfund, "rusak", True)
    tertunda = b.lunas(db, cid, jumlah=2)
    with db() as c:
        hari = datetime.now(ZONA).date()
        r = laporan.rekap(c, hari)
        kosong = laporan.rekap(c, hari - timedelta(days=1))
        k = {o["id"]: o for o in c.execute("SELECT * FROM orders")}
    transfer = [k[i] for i in (oid, direfund, tertunda)]
    assert r["penjualan"] == {"jumlah_order": 3, "total": 725000 + 90000 + 680000, "kasir": 90000,
                              "whatsapp": 1405000, "ongkir": 45000}
    m = r["uang_masuk"]
    assert m["transfer"] == sum(o["total"] + o["kode_unik"] for o in transfer)
    assert m["kode_unik"] == sum(o["kode_unik"] for o in transfer) and m["selisih_lain"] == 0
    assert (m["toko"], m["pelunasan_bon"]) == (90000, 80000) and m["total"] == m["transfer"] + 170000
    assert r["refund"] == nominal_refund
    assert (r["bon"]["baru"], r["bon"]["sisa_semua"]) == (680000, 600000)
    assert [x["order_id"] for x in r["kiriman_tertunda"]] == [tertunda]
    assert kosong["penjualan"]["total"] == kosong["uang_masuk"]["total"] == 0


def test_batas_hari_memakai_wib(db):
    """Pukul 23.30 UTC tanggal 1 = pukul 06.30 WIB tanggal 2."""
    with db() as c:
        order.penjualan_langsung(c, b.ADMIN, [{"product_id": 6, "jumlah": 1}], 900)
        c.execute("UPDATE orders SET selesai_pada='2026-03-01 23:30+00'")
        assert laporan.rekap(c, date(2026, 3, 1))["penjualan"]["total"] == 0
        assert laporan.rekap(c, date(2026, 3, 2))["penjualan"]["total"] == 900


def test_rekap_malam_dan_ekspor(db, monkeypatch):
    diterima = []
    asli = httpx.Client
    def jawab(req):
        diterima.append(req.read())
        return httpx.Response(200, text="ok" if len(diterima) == 1 else "<html>error</html>")
    monkeypatch.setattr(sheets.httpx, "Client", lambda **k: asli(transport=httpx.MockTransport(jawab)))
    tugas.malam()
    assert diterima == [] and jenis(db, "rekap_harian") == 1       # URL kosong: ekspor dilewati
    monkeypatch.setattr(pengaturan(), "sheets_webhook_url", "https://script.test/x")
    tugas.malam()
    assert b'"baris"' in diterima[0] and jenis(db, "ekspor_gagal") == 0
    tugas.malam()
    assert jenis(db, "ekspor_gagal") == 1 and jenis(db, "rekap_harian") == 3


def test_penjadwal_dan_endpoint_rekap(db):
    from app.auth import service
    from app.main import app
    assert {j.id for j in penjadwal.buat().get_jobs()} == {
        "kirim_notifikasi", "lanjutkan_chat", "periksa_persetujuan", "ingatkan_setuju", "periksa_pembayaran",
        "periksa_pengambilan", "tanya_jadi", "pagi", "malam", "mingguan"}
    service._gagal.clear()
    with TestClient(app) as k:                                     # lifespan ikut jalan
        t = k.post("/api/auth/login", json={"username": "admin", "password": "admin-tes"}).json()["token"]
        h = {"Authorization": f"Bearer {t}"}
        assert k.get("/api/rekap?tanggal=2026-01-01", headers=h).json()["tanggal"] == "2026-01-01"
        assert k.get("/api/rekap?tanggal=ngawur", headers=h).status_code == 422
