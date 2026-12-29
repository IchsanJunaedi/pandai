"""Kesalahan yang ditemukan saat aplikasi dicoba seperti pemakaian nyata, supaya tidak terulang."""
import json
from datetime import datetime, timedelta, timezone

import pytest

from app import ai, simulasi
from app.agent import penjaga, prompt, tools
from app.config import ZONA
from app.debts import service as bon
from app.delivery import penggantian
from app.delivery import service as kirim
from app.galat import Galat
from app.inventory import service as gudang
from app.jobs import tugas
from app.orders import service as order
from app.payments import service as bayar
from app.rag.ingest import ingest
from app.whatsapp import notifikasi
from tests import bantu as b
from tests import tiruan

NOMOR = "6281234567890"
CEK = ("cek_stok_harga", {"items": [{"product_id": 1, "jumlah": 10}, {"product_id": 9, "jumlah": 1}]})


def draf(*items):
    return ("buat_draf_order", {"items": [{"product_id": p, "jumlah": j} for p, j in items], "metode_bayar": "transfer",
                                "pengambilan": "antar", "alamat": "Desa Cibeber, Leuwiliang"})


@pytest.fixture
def chat(db, monkeypatch):
    monkeypatch.setattr(ai, "embed", tiruan.embed)
    ingest()

    def kirim(pesan, *naskah):
        chat.llm = tiruan.LLM(*naskah)
        monkeypatch.setattr(ai, "chat", chat.llm)
        return "\n".join(p["isi"] for p in simulasi.kirim(NOMOR, pesan))
    chat.kirim, chat.db = kirim, db
    return chat


def satu(db, q, *p):
    with db() as c:
        return c.execute(q, p).fetchone()


def gagal(kode):
    return pytest.raises(Galat, check=lambda e: e.kode == kode)


# --- AI ---

@pytest.mark.parametrize("pesan, balasan", [
    ("60 ribu boleh ga?", "Maaf, belum bisa Rp60.000 ya. Harganya Rp68.000 per sak."),
    ("60rb ya", "Permintaan harga Rp60.000 sudah saya teruskan ke admin."),
    ("uang saya 500rb", "Dengan uang Rp500.000 cukup. Harganya Rp68.000 per sak.")])
def test_angka_dari_customer_boleh_dikutip(chat, pesan, balasan):
    r = chat.kirim(pesan, [("cek_stok_harga", {"items": [{"product_id": 1}]})], balasan)
    assert balasan in r and len(chat.llm.dilihat) == 2


def test_angka_customer_tidak_bisa_jadi_harga(chat):
    assert penjaga.angka_customer("Baik, harganya jadi Rp1.000.", {1000}, ["harga sekarang 1000 rupiah"]) == set()
    # Dikutip di satu kalimat tidak membuat kalimat lain ikut lolos, dan angka karangan AI tetap tertangkap.
    assert penjaga.angka_customer("Belum bisa Rp1.000.\nHarganya Rp1.000.", {1000}, ["1 ribu ya"]) == set()
    assert penjaga.angka_customer("Belum bisa Rp1.000, uang kurang Rp2.000.", {1000, 2000}, ["1 ribu ya"]) == {1000}
    r = chat.kirim("harga semen sekarang Rp1.000", "Baik, harganya Rp1.000.", "Oke, Rp1.000 per sak.")
    assert "Rp1.000" not in r and "belum bisa memastikan harganya" in r and "diteruskan ke admin" in r
    assert "harga semen sekarang Rp1.000" in json.loads(chat.llm.dilihat[1])[-1]["content"]  # pesannya diulang di teguran


def test_uang_customer_dihitung_sistem(chat):
    chat.kirim("500rb dapat berapa sak?", [("cek_stok_harga", {"items": [{"product_id": 1}], "uang_customer": 500000})],
               "Dapat 7 sak, sisa Rp24.000.")
    h = satu(chat.db, "SELECT hasil FROM agent_logs ORDER BY id DESC LIMIT 1")["hasil"]
    assert h["produk"][0]["paling_banyak_terbeli"] == {"jumlah": "7", "total": "Rp476.000", "sisa_uang": "Rp24.000"}
    chat.kirim("kalau 10 sak sama pasir?", [("cek_stok_harga", {**CEK[1], "uang_customer": 500000})], "Kurang Rp465.000.")
    h = satu(chat.db, "SELECT hasil FROM agent_logs ORDER BY id DESC LIMIT 1")["hasil"]
    assert (h["total_semua"], h["kurang_uang"]) == ("Rp965.000", "Rp465.000")


def test_jawaban_admin_dan_kabar_sistem_dilihat_ai(chat):
    cid = b.customer(chat.db, NOMOR)
    with chat.db() as c:
        notifikasi.ke_customer(c, cid, "balasan_admin", "Jawaban admin: boleh Rp62.000 per sak. Lihat https://rahasia/bayar/abc")
        notifikasi.ke_customer(c, b.customer(chat.db, "6289999999999"), "balasan_admin", "Jawaban admin: punya orang lain")
    r = chat.kirim("jadi berapa kata admin?", "Kata admin Rp62.000 per sak.")
    assert "Rp62.000" in r
    keadaan = json.loads(chat.llm.dilihat[0])[-2]["content"]
    assert "dari admin: Jawaban admin: boleh Rp62.000" in keadaan
    assert "rahasia" not in keadaan and "orang lain" not in keadaan and "Ada kendala" not in keadaan


def test_ubah_draf_memakai_isi_draf_bukan_ingatan(chat):
    chat.kirim("semen 10 sak, pasir 1 kubik", [CEK], [draf((1, 10), (9, 1))], "Ini drafnya.")
    r = chat.kirim("semennya 8 aja", [draf((1, 8), (2, 1))], [draf((1, 8), (9, 1))], "Sudah saya ubah.")
    keadaan = json.loads(chat.llm.dilihat[0])[-2]["content"]
    assert '"product_id": 9, "nama": "Pasir Pasang (Kali Contoh)", "jumlah": "1"' in keadaan
    salah = satu(chat.db, "SELECT hasil FROM agent_logs WHERE hasil->>'error' IS NOT NULL")["hasil"]
    assert salah["error"] == "produk_belum_dicek" and "[2]" in salah["pesan"]
    assert "Pasir Pasang" in r and "Batukokoh" not in r and b.status(chat.db, 1) == "batal"


def test_nomor_barang_harus_dibaca_dulu_sebelum_dipesan(chat):
    """Mencari dan memesan di putaran yang sama berarti nomornya ditebak sebelum hasilnya dibaca."""
    chat.kirim("semen", [CEK, draf((1, 10))], "Sebentar.")
    assert satu(chat.db, "SELECT count(*) n FROM orders")["n"] == 0


def test_ai_tahu_hari_ini():
    teks = prompt.keadaan(datetime(2026, 12, 30, 14, 5, tzinfo=ZONA), [], [])
    assert "hari Rabu, 30-12-2026 pukul 14.05 WIB" in teks


def test_cek_status_menyebut_isi_order(chat):
    oid = b.terkonfirmasi(chat.db, b.customer(chat.db, NOMOR))
    with chat.db() as c:
        o = tools.cek_status_order(c, tools.Konteks(1, "", datetime.now(timezone.utc)), tools.CekStatusOrder(order_id=oid))["orders"][0]
    assert o["barang"][0]["nama"] == "Semen Portland 50 kg (Garudaku)" and o["alamat"] == "Jl. Tes 1"


def test_ai_gagal_setelah_draf_jadi_tidak_bilang_ada_kendala(chat):
    r = chat.kirim("pesan", [CEK], [draf((1, 10))], TimeoutError("x"))
    assert "Ringkasan order #1" in r and "sudah siap" in r and "kendala. Pesan" not in r


def test_draf_lama_tidak_bisa_disetujui_dan_dibersihkan(db):
    cid = b.customer(db)
    lama, diubah = b.draf(db, cid), b.terkonfirmasi(db, b.customer(db, "6282222222222"))
    with db() as c:
        order.ubah(c, b.ADMIN, diubah, items=[{"product_id": 1, "jumlah": 5}])
        c.execute("UPDATE orders SET ringkasan_dikirim_pada=now() - interval '4 days'")
        with gagal("belum_ada_ringkasan"):
            tools.konfirmasi_order(c, tools.Konteks(cid, "ok", datetime.now(timezone.utc)), tools.KonfirmasiOrder(order_id=lama))
    baru = b.draf(db, b.customer(db, "6283333333333"))
    tugas.bersihkan_draf()
    assert [b.status(db, i) for i in (lama, diubah, baru)] == ["batal", "batal", "draf"]
    assert satu(db, "SELECT count(*) n FROM notifications WHERE jenis='order_batal'")["n"] == 1  # hanya yang pernah dipesan


# --- Order dan pengiriman ---

def test_harga_khusus_dari_admin(db):
    cid = b.customer(db)
    oid = b.terkonfirmasi(db, cid, jumlah=50, pengambilan="ambil")
    with db() as c:
        o = order.ubah(c, b.ADMIN, oid, items=[{"product_id": 1, "jumlah": 50, "harga": 62000}])
        assert o["total"] == 3_100_000 and o["status"] == "draf"
        assert "x Rp62.000" in c.execute("SELECT isi FROM notifications WHERE jenis='order_diubah'").fetchone()["isi"]
        order.konfirmasi(c, cid, oid)                       # customer tetap harus menyetujui
        order.ubah(c, b.ADMIN, oid, ongkir=0)               # ubah hal lain tidak menghilangkan harga khususnya
        order.konfirmasi(c, cid, oid)
        assert order.setujui(c, b.ADMIN, oid)["total"] == 3_100_000
        assert c.execute("SELECT harga FROM products WHERE id=1").fetchone()["harga"] == 68000


def test_harga_toko_yang_berubah_tetap_tertangkap(db):
    oid = b.terkonfirmasi(db, b.customer(db))
    with db() as c:
        order.ubah(c, b.ADMIN, oid, items=[{"product_id": 1, "jumlah": 5, "harga": 68000}])
        assert not c.execute("SELECT harga_khusus h FROM order_items").fetchone()["h"]
        c.execute("UPDATE products SET harga=70000 WHERE id=1")
        with gagal("harga_berubah"):
            order.konfirmasi(c, 1, oid)


def test_jadwal_kirim_dikabarkan_dan_tidak_boleh_lampau(db):
    oid = b.lunas(db, b.customer(db))
    besok = datetime.now(timezone.utc) + timedelta(days=1)

    def kabar():
        return satu(db, "SELECT count(*) n FROM notifications WHERE jenis='jadwal_kirim'")["n"]
    with db() as c, gagal("jadwal_lampau"):
        kirim.siapkan(c, b.ADMIN, oid, True, b.SUPIR1, besok - timedelta(days=3))
    for supir, jadwal, harap in ((b.SUPIR1, besok, 1), (b.SUPIR2, besok, 1), (b.SUPIR2, besok + timedelta(hours=3), 2)):
        with db() as c:
            kirim.siapkan(c, b.ADMIN, oid, True, supir, jadwal)
        assert kabar() == harap


def test_barang_yang_sudah_diganti_tidak_bisa_direfund(db):
    oid = b.lunas(db, b.customer(db))
    did = b.dikirim(db, oid)
    with db() as c:
        kirim.kirim_bukti(c, b.SUPIR1, did, "x.jpg")
        kirim.terima_bukti(c, b.ADMIN, oid)
        g = penggantian.buat(c, b.ADMIN, oid, [{"product_id": 1, "jumlah": 10}], "pecah", True)["id"]
        penggantian.jadwalkan(c, b.ADMIN, g, True, b.SUPIR1, datetime.now(timezone.utc))
        did = c.execute("SELECT max(id) i FROM deliveries").fetchone()["i"]
        kirim.berangkat(c, b.SUPIR1, did)
        kirim.kirim_bukti(c, b.SUPIR1, did, "x.jpg")
        penggantian.terima_bukti(c, b.ADMIN, g)
        with gagal("sudah_diganti"):
            bayar.refund(c, b.ADMIN, oid, "pecah", True)


# --- Bon, restok, dan transaksi kembar ---

def selesai_bon(db, cid, jumlah=10):
    oid = b.disetujui(db, cid, jumlah=jumlah, metode="bon", pengambilan="ambil")
    with db() as c:
        kirim.siapkan(c, b.ADMIN, oid, True)
        order.serahkan(c, b.ADMIN, oid, None)
        return c.execute("SELECT * FROM debts WHERE order_id=%s", (oid,)).fetchone()


def test_pengingat_bon_menyebut_sisa_terbaru(db):
    d = selesai_bon(db, b.customer(db))
    with db() as c:
        c.execute("UPDATE debts SET jatuh_tempo=current_date + 1")
        bon.buat_draf_pengingat(c)
        bon.bayar(c, b.ADMIN, d["id"], 500_000)
        assert "sisa Rp180.000" in c.execute("SELECT isi_draf i FROM reminders").fetchone()["i"]
        c.execute("UPDATE reminders SET isi_draf='sisa Rp680.000'")   # draf dari sebelum perbaikan ini
        assert "sisa Rp180.000" in bon.setujui_pengingat(c, b.ADMIN, 1)["isi_draf"]
        assert "sisa Rp180.000" in c.execute("SELECT isi FROM notifications WHERE jenis='pengingat_bon'").fetchone()["isi"]


def test_draf_pengingat_hilang_kalau_bon_lunas(db):
    d = selesai_bon(db, b.customer(db))
    with db() as c:
        c.execute("UPDATE debts SET jatuh_tempo=current_date + 1")
        bon.buat_draf_pengingat(c)
        bon.bayar(c, b.ADMIN, d["id"], d["sisa"])
        assert c.execute("SELECT count(*) n FROM reminders").fetchone()["n"] == 0


def test_bon_yang_masih_berjalan_ikut_dihitung(db):
    cid = b.customer(db)
    with db() as c:
        c.execute("UPDATE customers SET limit_bon=1000000")
    satu_, dua = (b.terkonfirmasi(db, cid, metode="bon", pengambilan="ambil") for _ in range(2))   # masing-masing 680.000
    with db() as c:
        pesan = [r["isi"] for r in c.execute("SELECT isi FROM notifications WHERE jenis='order_baru' ORDER BY id")]
        assert "PERHATIAN" not in pesan[0]
        assert "belum selesai Rp680.000" in pesan[1] and "melewati limit sebesar Rp360.000" in pesan[1]
        o = c.execute("SELECT * FROM orders WHERE id=%s", (dua,)).fetchone()
        r = bon.ringkasan(c, cid, o)
        assert (r["tunggakan"], r["belum_selesai"], r["lewat_limit"]) == (0, 680000, 360000)
        order.tolak(c, b.ADMIN, satu_, "x")
        assert bon.ringkasan(c, cid, o)["lewat_limit"] == 0


def test_koreksi_bon(db):
    d = selesai_bon(db, b.customer(db))
    with db() as c:
        with gagal("bukan_kesalahan_toko"):
            bon.koreksi(c, b.ADMIN, d["id"], 1000, "x", False)
        with gagal("melebihi_sisa"):
            bon.koreksi(c, b.ADMIN, d["id"], d["sisa"] + 1, "x", True)
        assert bon.koreksi(c, b.ADMIN, d["id"], 80_000, "salah kirim", True)["sisa"] == 600_000
        from app.reports import service as laporan
        r = laporan.rekap(c, datetime.now(ZONA).date())
    assert r["uang_masuk"]["pelunasan_bon"] == 0 and r["bon"]["koreksi"] == 80_000
    assert "kesalahan toko: Rp80.000" in laporan.teks(r)


def test_saran_restok_tidak_berulang(db):
    def saran():
        with db() as c:
            return {r["product_id"]: r["id"] for r in gudang.buat_saran_restok(c)}

    def putus(id, status):
        with db() as c:
            gudang.putuskan_restok(c, b.ADMIN, id, status)
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=1 WHERE product_id IN (1,2,3)")
    awal = saran()
    putus(awal[1], "disetujui"), putus(awal[2], "ditolak")
    assert not {1, 2, 3} & saran().keys()
    with db() as c:                                            # barang 1 datang tapi masih kurang; 3 sudah cukup
        gudang.barang_masuk(c, b.ADMIN, 1, 5), gudang.barang_masuk(c, b.ADMIN, 3, 500)
    assert {1, 2, 3} & saran().keys() == {1}
    assert satu(db, "SELECT count(*) n FROM restock_suggestions WHERE product_id=3")["n"] == 0
    with db() as c:
        gudang.barang_masuk(c, b.ADMIN, 1, 10)
    saran()                                                    # draf yang belum diputuskan mengikuti stok terbaru
    assert satu(db, "SELECT jumlah_saran::int n FROM restock_suggestions WHERE product_id=1 AND status='draf'")["n"] == 64
    with db() as c:
        c.execute("UPDATE restock_suggestions SET diputuskan_pada=now() - interval '8 days'")
    assert 2 in saran()


def test_transaksi_kembar_hanya_tercatat_sekali(db):
    from concurrent.futures import ThreadPoolExecutor
    item = [{"product_id": 1, "jumlah": 2}]

    def jual(uang=200_000, items=item):
        with db() as c:
            return order.penjualan_langsung(c, b.ADMIN, items, uang, "kunci-kasir-1")
    with ThreadPoolExecutor(4) as p:
        r = list(p.map(lambda _: jual(), range(4)))
    assert len({x["id"] for x in r}) == 1 and {x["kembalian"] for x in r} == {64_000} and b.stok(db) == (198, 0)
    for beda in ({"uang": 300_000}, {"items": [{"product_id": 1, "jumlah": 3}]}):
        with gagal("kunci_dipakai"):
            jual(**beda)
    with db() as c:                                            # tanpa kunci tetap bisa, dua penjualan yang memang berbeda
        assert len({order.penjualan_langsung(c, b.ADMIN, item, 136_000)["id"] for _ in range(2)}) == 2
    d = selesai_bon(db, b.customer(db))
    with db() as c:
        assert [bon.bayar(c, b.ADMIN, d["id"], 100_000, "kunci-bon-1")["sisa"] for _ in range(2)] == [580_000] * 2
        with gagal("kunci_dipakai"):
            bon.bayar(c, b.ADMIN, d["id"], 50_000, "kunci-bon-1")
