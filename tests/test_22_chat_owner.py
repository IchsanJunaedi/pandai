"""Chat owner. Yang dijaga: stok hanya berubah setelah YA yang jelas atas rincian yang baru dikirim, tidak tercatat dua kali, hanya dari
nomor owner, dan owner tidak bercampur dengan pelanggan."""
import json
from datetime import timedelta
from decimal import Decimal

import pytest

from app import ai, simulasi
from app.agent import owner
from app.config import aturan_toko, pengaturan
from app.penyelamat import permintaan
from app.rag.ingest import ingest
from app.whatsapp import antrean, notifikasi, webhook
from tests import bantu as b
from tests import tiruan
from tests.test_3_api import api, kode  # noqa: F401
from tests.test_5_agen import log, nilai
from tests.test_6_fonnte import DASAR, hook, tunggu  # noqa: F401

OWNER = "6281200000000"  # ADMIN_WA di conftest
CARI = [("cari_barang", {"pertanyaan": "semen portland"})]
YA = [("putuskan_stok_masuk", {"simpan": True})]


def usul(*items):
    return [("usulkan_stok_masuk", {"items": [{"product_id": p, "jumlah": n} for p, n in items]})]


@pytest.fixture
def own(db, monkeypatch):
    monkeypatch.setattr(ai, "embed", tiruan.embed)
    ingest()

    def kirim(pesan, *naskah):
        own.llm = tiruan.LLM(*naskah)
        monkeypatch.setattr(ai, "chat", own.llm)
        return "\n".join(p["isi"] for p in simulasi.kirim(OWNER, pesan))

    class own:
        pass
    own.kirim, own.db = staticmethod(kirim), db
    return own


def fisik(db, pid=1):
    with db() as c:
        return c.execute("SELECT jumlah_fisik n FROM stocks WHERE product_id=%s", (pid,)).fetchone()["n"]


def galat(db):
    return [x["hasil"].get("error") for x in log(db)]


# --- Mencatat barang masuk ---

def test_stok_baru_berubah_setelah_ya(own):
    r = own.kirim("semen garudaku 50kg masuk 100", CARI, usul((1, 100)), "Saya siapkan catatannya, tolong dicek dulu.")
    assert "- Semen Portland 50 kg (Garudaku): tambah 100 sak, dari 200 jadi 300" in r and r.endswith("Kalau betul, balas YA.")
    assert fisik(own.db) == 200
    r = own.kirim("ya", YA, "Sudah dicatat.")
    assert fisik(own.db) == 300 and "Stok sekarang:\n- Semen Portland 50 kg (Garudaku): 300 sak" in r
    with own.db() as c:
        g = c.execute("SELECT * FROM stock_movements ORDER BY id DESC LIMIT 1").fetchone()
        a = c.execute("SELECT * FROM audit_logs ORDER BY id DESC LIMIT 1").fetchone()
    assert (g["jenis"], g["jumlah"], g["user_id"], g["catatan"]) == ("masuk", 100, b.ADMIN, "Lewat WhatsApp")
    assert (a["aktor"], a["aksi"], float(a["sesudah"]["jumlah_fisik"])) == (f"user:{b.ADMIN}", "stok_masuk", 300)
    own.kirim("ya", YA, "Yang tadi sudah dicatat.")                          # kedua kalinya tidak menambah lagi
    assert fisik(own.db) == 300 and galat(own.db)[-1] == "tidak_ada_catatan"
    assert "SUDAH dicatat" in own.llm.dilihat[0]


@pytest.mark.parametrize("pesan", ["ya tapi 10 aja", "ya 10", "bukan", "ya?", "besok aja", "setujui order 5"])
def test_jawaban_tidak_jelas_tidak_dicatat(own, pesan):
    own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), "Tolong dicek.")
    own.kirim(pesan, YA, "Maksudnya bagaimana?")
    assert galat(own.db)[-1] == "belum_ya" and fisik(own.db) == 200


def test_ai_tidak_bisa_mencatat_di_giliran_yang_sama(own):
    own.kirim("oke", CARI, usul((1, 100)), YA, "Jumlahnya berapa?")
    assert galat(own.db)[1:] == ["jumlah_belum_disebut", "tidak_ada_catatan"] and fisik(own.db) == 200
    own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), YA, "Tolong dicek.")
    assert galat(own.db)[-1] == "belum_ya" and fisik(own.db) == 200


def test_ya_setelah_kabar_lain_ditanya_ulang(own):
    own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), "Tolong dicek.")
    with own.db() as c:
        notifikasi.ke_admin(c, "order_baru", "Pesanan #5 menunggu persetujuan.")
    r = own.kirim("ya", YA, usul((1, 100)), "Saya kirim ulang rinciannya.")
    assert "tanya_ulang" in galat(own.db) and fisik(own.db) == 200 and "balas YA" in r
    own.kirim("ya", YA, "Sudah dicatat.")
    assert fisik(own.db) == 300


def test_dibetulkan_sebelum_ya(own):
    own.kirim("semen garudaku masuk 1000", CARI, usul((1, 1000)), "Tolong dicek.")
    r = own.kirim("eh salah, 100. sama pasir 2,5 kubik", [("cari_barang", {"pertanyaan": "pasir"})], usul((1, 100), (pasir(own.db), 2.5)),
                  "Saya betulkan.")
    assert "tambah 100 sak" in r and "tambah 2,5 m3" in r
    awal = fisik(own.db, pasir(own.db))
    own.kirim("iya betul", YA, "Sudah dicatat.")
    assert fisik(own.db) == 300 and fisik(own.db, pasir(own.db)) == awal + Decimal("2.5")
    assert nilai(own.db, "SELECT string_agg(status, ',' ORDER BY id) FROM usulan_stok") == "diganti,dicatat"


def pasir(db):
    return nilai(db, "SELECT min(id) FROM products WHERE satuan='m3'")


def test_dibatalkan_dan_kedaluwarsa(own):
    own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), "Tolong dicek.")
    own.kirim("ga jadi", [("putuskan_stok_masuk", {"simpan": False})], "Baik, tidak dicatat.")
    own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), "Tolong dicek.")
    with own.db() as c:
        c.execute("UPDATE usulan_stok SET created_at=now() - %s", (timedelta(hours=aturan_toko()["owner"]["usulan_jam"] + 1),))
    own.kirim("ya", YA, "Rinciannya sudah terlalu lama.")
    assert fisik(own.db) == 200 and galat(own.db)[-1] == "tidak_ada_catatan"


def test_peringatan_kiriman_yang_sama(own):
    for _ in range(2):
        r = own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), "Tolong dicek.")
        own.kirim("ya", YA, "Sudah dicatat.")
    assert "Hari ini sudah tercatat masuk 100 sak. Pastikan bukan kiriman yang sama." in r


@pytest.mark.parametrize("items, harap", [
    ([(1, 70)], "jumlah_belum_disebut"), ([(1, 2.5)], "jumlah_harus_bulat"), ([(1, 100), (1, 100)], "barang_dobel"),
    ([(8, 100)], "barang_belum_dicek"), ([(1, 0)], "argumen_salah")])
def test_isian_ai_yang_salah_ditolak(own, items, harap):
    own.kirim("semen garudaku masuk 100, eh 2,5", CARI, usul(*items), "Sebentar.")
    assert galat(own.db)[-1] == harap and nilai(own.db, "SELECT count(*) FROM usulan_stok") == 0


def test_jumlah_ditulis_huruf(own):
    r = own.kirim("semen garudaku dateng dua ratus sak", CARI, usul((1, 200)), "Tolong dicek.")
    assert "tambah 200 sak, dari 200 jadi 400" in r


def test_pembeli_yang_menunggu_dikabari(own):
    with own.db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=0 WHERE product_id=1")
        permintaan.catat_baru(c, c.execute("INSERT INTO customers (nomor_wa) VALUES ('6281111111111') RETURNING id").fetchone()["id"],
                              "Semen", 1, Decimal(20), "sak")
    r = own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), "Tolong dicek.")
    assert "Ada 1 pembeli yang menunggu barang ini" in r and nilai(own.db, "SELECT count(*) FROM notifications WHERE jenis='barang_ada'") == 0
    assert "1 pembeli yang menunggu sudah dikabari." in own.kirim("ya", YA, "Sudah dicatat.")
    assert nilai(own.db, "SELECT count(*) FROM notifications WHERE jenis='barang_ada' AND tujuan='6281111111111'") == 1


def test_ai_gagal_setelah_mencatat_tetap_dikabari(own):
    own.kirim("semen garudaku masuk 100", CARI, usul((1, 100)), "Tolong dicek.")
    r = own.kirim("ya", YA, RuntimeError("mati"))
    assert fisik(own.db) == 300 and "Stok sekarang:" in r and "gangguan" not in r
    assert "gangguan" in own.kirim("halo", RuntimeError("mati"))


# --- Bertanya ---

def test_laporan_dan_angka_karangan(own):
    oid = b.disetujui(own.db, b.customer(own.db), metode="toko", pengambilan="ambil")
    with own.db() as c:
        c.execute("UPDATE orders SET status='selesai', selesai_pada=now() WHERE id=%s", (oid,))
        hari = str(c.execute("SELECT current_date d").fetchone()["d"])
    tanya = [("laporan_toko", {"dari": hari, "sampai": hari})]
    r = own.kirim("hari ini laku berapa?", tanya, "Hari ini laku 1 pesanan, Rp680.000.")
    assert "Rp680.000" in r
    h = log(own.db)[-1]["hasil"]
    assert h["penjualan_selesai"]["total"] == "Rp680.000" and h["terlaris"] == ["Semen Portland 50 kg (Garudaku): 10 sak, Rp680.000"]
    assert "gangguan" in own.kirim("untungnya berapa?", tanya, "Untungnya Rp123.000.", "Untungnya Rp123.000.")
    own.kirim("tahun lalu?", [("laporan_toko", {"dari": "2025-01-01", "sampai": "2025-12-31"})], "Paling lama 92 hari.")
    assert galat(own.db)[-1] == "rentang_salah"


def test_rekap_beberapa_hari_sama_dengan_jumlah_per_hari(own):
    from app.reports import service as laporan
    for hari in (0, 1, 2):
        oid = b.disetujui(own.db, b.customer(own.db), metode="toko", pengambilan="ambil")
        with own.db() as c:
            c.execute("UPDATE orders SET status='selesai', selesai_pada=now() - %s WHERE id=%s", (timedelta(days=hari), oid))
    with own.db() as c:
        kini = c.execute("SELECT current_date d").fetchone()["d"]
        semua = laporan.rekap(c, kini - timedelta(days=2), kini)["penjualan"]["total"]
        assert semua == sum(laporan.rekap(c, kini - timedelta(days=i))["penjualan"]["total"] for i in range(3)) == 3 * 680000


def test_bon_tidak_mengirim_nama_ke_ai(own):
    with own.db() as c:
        for nomor, nama, hari in (("6281111111111", "Budi Santoso", -3), ("6282222222222", "Rina", 5)):
            cid = c.execute("INSERT INTO customers (nomor_wa, nama) VALUES (%s,%s) RETURNING id", (nomor, nama)).fetchone()["id"]
            oid = c.execute("INSERT INTO orders (customer_id, status, metode_bayar, pengambilan, total) VALUES (%s,'selesai','bon','ambil',50000) "
                            "RETURNING id", (cid,)).fetchone()["id"]
            c.execute("INSERT INTO debts (customer_id, order_id, jumlah, sisa, jatuh_tempo) VALUES (%s,%s,50000,50000,current_date + %s)", (cid, oid, hari))
    r = own.kirim("siapa yang belum bayar bon?", [("daftar_bon", {})], "Ada 2 orang, totalnya Rp100.000.")
    assert "- Budi Santoso: Rp50.000, lewat 3 hari\n- Rina: Rp50.000, jatuh tempo" in r
    assert not any(x in json.dumps(log(own.db)[-1]["hasil"]) + "".join(own.llm.dilihat) for x in ("Budi", "Rina", "6281111111111"))
    r = own.kirim("budi utang berapa?", [("daftar_bon", {"nama": "budi"})], "Rp50.000.")
    assert "Budi Santoso" in r and "Rina" not in r


# --- Siapa yang boleh ---

def test_owner_tidak_tercatat_sebagai_pelanggan(own, api):  # noqa: F811
    own.kirim("tugas apa aja?", [("cek_tugas", {})], "Tidak ada.")
    assert nilai(own.db, "SELECT count(*) FROM customers") == nilai(own.db, "SELECT count(*) FROM chat_messages") == 0
    h = api.masuk("admin")
    assert api.get("/api/notifikasi", headers=h).json()["total"] == 0        # obrolannya tidak memenuhi daftar notifikasi
    assert api.get("/api/notifikasi?jenis=balasan_owner", headers=h).json()["total"] == 1
    assert kode(api.post("/api/simulasi/chat", json={"nomor": OWNER, "pesan": "semen masuk 100"})) == (403, "nomor_owner")


def test_tool_owner_terbatas():
    assert set(owner.TOOLS) == {"cari_barang", "usulkan_stok_masuk", "putuskan_stok_masuk", "laporan_toko", "daftar_bon", "cek_tugas"}


def test_webhook_owner(hook, monkeypatch):  # noqa: F811
    monkeypatch.setattr(pengaturan(), "wa_whitelist", "6281234567890")       # pembatasan saat uji coba tidak menutup nomor owner
    for _ in range(3):
        hook.masuk(sender="081200000000", message="halo", inboxid=7)
    tunggu(hook.db, "SELECT count(*) FROM chat_owner WHERE status_proses='selesai' AND inboxid='7'", 1)
    tunggu(hook.db, "SELECT count(*) FROM notifications WHERE jenis='balasan_owner' AND tujuan='6281200000000'", 1)
    assert webhook.baca({**DASAR, "sender": OWNER, "device": OWNER}) is None  # pesan dari nomor toko sendiri
    assert webhook.baca({**DASAR, "sender": OWNER, "member": "62812"}) is None
    assert not webhook.baca({**DASAR}).dari_owner


def test_foto_batas_harian_dan_pulih(own, monkeypatch):
    owner.simpan("", "foto"), owner.proses(tunggu=True)
    assert "Foto belum bisa saya baca" in nilai(own.db, "SELECT isi FROM notifications ORDER BY id DESC LIMIT 1")
    monkeypatch.setitem(aturan_toko()["owner"], "pesan_sehari", 2)
    assert own.kirim("halo", "Halo.") == "Halo." and "sudah banyak sekali" in own.kirim("halo") and own.kirim("halo") == ""
    monkeypatch.setitem(aturan_toko()["owner"], "pesan_sehari", 99)
    with own.db() as c:
        c.execute("INSERT INTO chat_owner (arah, isi, status_proses, percobaan) VALUES ('masuk','tertinggal','diproses',1),('masuk','macet','diproses',2)")
    dipanggil = []
    monkeypatch.setattr(antrean, "antrekan_owner", lambda: dipanggil.append(1))
    antrean.lanjutkan()
    assert dipanggil == [1] and nilai(own.db, "SELECT string_agg(status_proses, ',' ORDER BY id) FROM chat_owner WHERE percobaan>0 AND isi IN "
                                              "('tertinggal','macet')") == "menunggu,gagal"
