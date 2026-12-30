"""Pesanan yang tidak jadi. Yang dijaga: customer ditanya satu kali saja, alasannya tulisan customer sendiri, dan pura-pura batal
tidak memberi keuntungan apa pun."""
import json
from datetime import date, datetime, timedelta

import pytest

from app.config import ZONA
from app.jobs import tugas
from app.orders import service as order
from app.penyelamat import laporan
from tests import bantu as b
from tests.test_3_api import api, kode  # noqa: F401
from tests.test_5_agen import NOMOR, chat, log  # noqa: F401
from tests.test_18_mutu_ai import notif

SIANG = datetime(2026, 12, 30, 10, tzinfo=ZONA)
HARI_INI = datetime.now(ZONA).date()


def satu(db, q, *p):
    with db() as c:
        return c.execute(q, p).fetchone()


def lama(db, jam=21, oid=None):
    """Mundurkan ringkasan dan chatnya, seolah customer sudah diam selama itu."""
    with db() as c:
        c.execute("UPDATE orders SET ringkasan_dikirim_pada=now() - %s WHERE status='draf' AND (%s::bigint IS NULL OR id=%s)",
                  (timedelta(hours=jam), oid, oid))
        c.execute("UPDATE chat_messages SET created_at=now() - %s", (timedelta(hours=jam),))


def ditanya(db, nomor=NOMOR, **k):
    oid = b.draf(db, b.customer(db, nomor), **k)
    lama(db, oid=oid)
    tugas.tanya_jadi(SIANG)
    assert satu(db, "SELECT ditanya_jadi_pada t FROM orders WHERE id=%s", oid)["t"]
    return oid


def lepas(db, oid):
    return satu(db, "SELECT alasan, kata FROM pesanan_lepas WHERE order_id=%s", oid)


def hitung(db):
    with db() as c:
        return laporan.hitung(c, HARI_INI, HARI_INI)


def batalkan(oid, alasan=None):
    return [("batalkan_order", {"order_id": oid} | ({"alasan": alasan} if alasan else {}))]


# --- Bertanya sekali ---

def test_ditanya_sekali_di_jam_kerja(db):
    oid = b.draf(db, b.customer(db))
    tugas.tanya_jadi(SIANG)
    assert notif(db, "tanya_jadi") == []                                  # baru saja dikirimi ringkasan
    lama(db)
    tugas.tanya_jadi(SIANG.replace(hour=21)), tugas.tanya_jadi(SIANG.replace(hour=5))
    assert notif(db, "tanya_jadi") == []
    for _ in range(3):
        tugas.tanya_jadi(SIANG)
    isi, = notif(db, "tanya_jadi")
    assert f"pesanan #{oid} masih mau dilanjut? Semen Portland 50 kg (Garudaku) 10 sak, Rp680.000 belum termasuk ongkir" in isi
    assert f"SETUJU #{oid}" in isi and not any(x in isi.lower() for x in ("diskon", "potongan", "promo"))


@pytest.mark.parametrize("ubah", [
    "INSERT INTO chat_messages (customer_id, arah, isi) SELECT customer_id,'masuk','halo' FROM orders",      # masih mengobrol
    "UPDATE stocks SET jumlah_fisik=5 WHERE product_id=1",                                                     # barangnya sudah kurang
    "UPDATE products SET harga=harga+1000 WHERE id=1",
    "UPDATE orders SET tanya_batal_pada=now()",                                                                # sedang ditanya batal
    "UPDATE orders SET ringkasan_dikirim_pada=now() - interval '60 hours'",                                    # hampir kedaluwarsa
])
def test_tidak_ditanya_kalau_tidak_pantas(db, ubah):
    b.draf(db, b.customer(db))
    lama(db)
    with db() as c:
        c.execute(ubah)
    tugas.tanya_jadi(SIANG)
    assert notif(db, "tanya_jadi") == []


def test_satu_orang_tidak_ditanya_terus(db):
    cid = b.customer(db)
    ditanya(db, "6281111111111")
    b.draf(db, cid)                                                        # draf baru menggantikan yang lama
    lama(db)
    tugas.tanya_jadi(SIANG)
    assert len(notif(db, "tanya_jadi")) == 1


# --- Jawaban customer ---

@pytest.mark.parametrize("pesan", ["jadi kak", "iya jadi", "setuju"])
def test_jadi_setelah_ditanya_masuk_laporan(chat, pesan):  # noqa: F811
    oid = ditanya(chat.db, metode="toko", pengambilan="ambil")
    chat.kirim(pesan, [("konfirmasi_order", {"order_id": oid})], "Siap Kak, sudah masuk ke admin.")
    assert b.status(chat.db, oid) == "menunggu_admin"
    assert hitung(chat.db)["jadi_ditanya"]["nilai"] == 0                    # belum disetujui admin, jadi belum dihitung
    b.setujui(chat.db, None, oid)
    r = hitung(chat.db)
    assert r["jadi_ditanya"] == {"pesanan": 1, "nilai": 680000} and r["diselamatkan"] == 680000
    with chat.db() as c:
        order.batal_oleh_admin(c, b.ADMIN, oid, "Tidak diambil")
    assert hitung(chat.db)["diselamatkan"] == 0


def test_jadi_tanpa_ditanya_belum_dianggap_setuju(chat):  # noqa: F811
    oid = b.draf(chat.db, b.customer(chat.db, NOMOR))
    chat.kirim("jadi kak", [("konfirmasi_order", {"order_id": oid})], "Balas SETUJU ya Kak.")
    assert log(chat.db)[-1]["hasil"]["error"] == "belum_setuju"


def test_tidak_jadi_beserta_alasannya(chat):  # noqa: F811
    oid = ditanya(chat.db)
    r = chat.kirim("ga jadi kak, ongkirnya kemahalan. hp saya 081234567890", batalkan(oid, "ongkir"), "Baik Kak, terima kasih infonya.")
    assert "BATAL #" not in r and b.status(chat.db, oid) == "batal"         # tidak ditanya dua kali
    assert f"#{oid}" in json.loads(chat.llm.dilihat[0])[-2]["content"]
    x = lepas(chat.db, oid)
    assert x["alasan"] == "ongkir" and "ongkirnya kemahalan" in x["kata"] and "081234567890" not in x["kata"]
    t = hitung(chat.db)["tidak_jadi"]
    assert t == {"pesanan": 1, "nilai": 680000, "alasan": [{"alasan": "ongkir", "pesanan": 1, "nilai": 680000}]}


def test_menunda_tidak_membatalkan(chat):  # noqa: F811
    oid = ditanya(chat.db)
    chat.kirim("nanti dulu ya, blm gajian", batalkan(oid, "belum_butuh"), "Baik, Kak.")
    assert b.status(chat.db, oid) == "draf" and lepas(chat.db, oid)["alasan"] == "belum_butuh"
    assert hitung(chat.db)["tidak_jadi"]["pesanan"] == 0
    h = log(chat.db)[-1]["hasil"]
    assert h["disimpan_sampai"] == satu(chat.db, "SELECT to_char(ringkasan_dikirim_pada + interval '64 hours','DD-MM-YYYY') t FROM orders")["t"]
    r = chat.kirim("jadi kak", batalkan(oid), [("konfirmasi_order", {"order_id": oid})], "Siap.")  # AI sempat salah pilih
    assert [x["hasil"].get("error") for x in log(chat.db)[-2:]] == ["bukan_batal", None] and "BATAL #" not in r
    assert b.status(chat.db, oid) == "menunggu_admin" and hitung(chat.db)["tidak_jadi"]["pesanan"] == 0


def test_menunda_sebelum_ditanya_tidak_ditawari_batal(chat):  # noqa: F811
    oid = b.draf(chat.db, b.customer(chat.db, NOMOR))
    r = chat.kirim("nanti dulu ya, blm gajian", batalkan(oid, "belum_butuh"), "Baik, Kak.")
    assert "BATAL #" not in r and b.status(chat.db, oid) == "draf" and lepas(chat.db, oid)["alasan"] == "belum_butuh"


def test_alasan_menyusul_setelah_batal(chat):  # noqa: F811
    oid = b.terkonfirmasi(chat.db, b.customer(chat.db, NOMOR))
    chat.kirim("mau batal", batalkan(oid), "Baik, Kak.")
    chat.kirim(f"BATAL #{oid}", batalkan(oid, "harga"), "Sudah dibatalkan. Boleh tahu kenapa, Kak?")
    assert lepas(chat.db, oid) == {"alasan": "belum_disebut", "kata": None}  # alasan karangan AI tidak dipakai
    chat.kirim("udah dapet di toko sebelah", batalkan(oid, "beli_lain"), "Terima kasih infonya, Kak.")
    assert "baru dibatalkan customer dan alasannya belum disebut" in chat.llm.dilihat[0]
    assert lepas(chat.db, oid) == {"alasan": "beli_lain", "kata": "udah dapet di toko sebelah"}
    chat.kirim("oke", "Sama-sama, Kak.")
    assert "baru dibatalkan customer dan alasannya belum disebut" not in chat.llm.dilihat[0]              # tidak ditanya lagi


def test_alasan_tidak_bisa_ditempel_ke_pesanan_lain(chat):  # noqa: F811
    orang = ditanya(chat.db, "6289999999999")
    chat.kirim("ga jadi, kemahalan", batalkan(orang, "harga"), "Baik, Kak.")
    assert b.status(chat.db, orang) == "draf" and lepas(chat.db, orang) is None
    saya = b.disetujui(chat.db, b.customer(chat.db, NOMOR), metode="bon")    # sudah disiapkan, jadi urusan admin
    chat.kirim("ga jadi, kemahalan", batalkan(saya, "harga"), "Diteruskan.")
    assert b.status(chat.db, saya) == "disiapkan" and lepas(chat.db, saya) is None


# --- Yang tidak menjawab ---

def test_draf_kedaluwarsa_dihitung_tidak_menjawab(db):
    diam, ganti = b.draf(db, b.customer(db)), b.draf(db, (c2 := b.customer(db, "6282222222222")))
    with db() as c:                                                         # yang ini sudah pernah dipesan, lalu memesan lagi
        c.execute("UPDATE orders SET dikonfirmasi_pada=now() WHERE id=%s", (ganti,))
    b.terkonfirmasi(db, c2, jumlah=3)
    lama(db, 80)
    tugas.bersihkan_draf()
    assert b.status(db, diam) == b.status(db, ganti) == "batal"
    assert lepas(db, diam)["alasan"] == "tidak_menjawab" and lepas(db, ganti) is None
    assert hitung(db)["tidak_jadi"]["pesanan"] == 1


# --- Admin ---

def test_admin_melihat_dan_mengeluarkan_yang_iseng(chat, api):  # noqa: F811
    h = api.masuk("admin")
    oid = ditanya(chat.db)
    chat.kirim("ga jadi, kelamaan nunggunya", batalkan(oid, "terlalu_lama"), "Baik, Kak.")
    x, = api.get("/api/pesanan-lepas?hari=1", headers=h).json()
    assert (x["order_id"], x["alasan"], x["total"], x["belanja"], x["lepas"]) == (oid, "terlalu_lama", 680000, 0, 1)
    assert x["barang"] == "Semen Portland 50 kg (Garudaku) 10 sak" and x["kata"] == "ga jadi, kelamaan nunggunya"
    assert api.get("/api/laporan-penyelamat", headers=h).json()["tidak_jadi"]["pesanan"] == 1
    assert api.post(f"/api/pesanan-lepas/{x['id']}/abaikan", headers=h).status_code == 204
    assert api.get("/api/pesanan-lepas", headers=h).json() == []
    assert api.get("/api/laporan-penyelamat", headers=h).json()["tidak_jadi"] == {"pesanan": 0, "nilai": 0, "alasan": []}
    assert kode(api.post(f"/api/pesanan-lepas/{x['id']}/abaikan", headers=h))[1] == "tidak_ditemukan"
    assert api.get("/api/pesanan-lepas", headers=api.masuk("supir1")).status_code == 403


def test_masuk_rekap_malam_dan_laporan_mingguan(chat, monkeypatch):  # noqa: F811
    from app.reports import sheets
    monkeypatch.setattr(sheets, "ekspor", lambda r: None)
    oid = ditanya(chat.db)
    chat.kirim("ga jadi, ongkirnya kemahalan", batalkan(oid, "ongkir"), "Baik, Kak.")
    tugas.malam()
    assert "Pesanan tidak jadi: ongkir 1" in notif(chat.db, "rekap_harian")[0]
    tugas.mingguan(date.today() + timedelta(days=1))
    assert "1 pesanan tidak jadi, Rp680.000. Alasannya: ongkir 1." in notif(chat.db, "laporan_mingguan")[0]
