"""Pembatalan oleh customer lewat agen, dan penggantian barang oleh admin."""
from datetime import datetime, timedelta, timezone

import pytest

from app import ai
from app.agent import penjaga
from app.config import FOLDER_UPLOAD
from app.delivery import penggantian as ganti
from app.delivery import service as kirim
from app.inventory import service as gudang
from app.orders import service as order
from app.payments import service as bayar
from tests import bantu as b
from tests import tiruan
from tests.test_2_bisnis import gagal, serempak
from tests.test_3_api import JPG, api, kode  # noqa: F401  (api = fixture)
from tests.test_5_agen import NOMOR, chat, log, nilai  # noqa: F401  (chat = fixture)


def BATAL(oid):
    return [("batalkan_order", {"order_id": oid})]


def ke_admin(db, jenis="diteruskan"):
    with db() as c:
        return [r["isi"] for r in c.execute(
            "SELECT isi FROM notifications WHERE jenis=%s AND tujuan='6281200000000' ORDER BY id", (jenis,))]


# --- 1. batalkan_order ---

@pytest.mark.parametrize("siapkan", [b.draf, b.terkonfirmasi, b.disetujui])
def test_customer_batal_setelah_ditanya(chat, siapkan):
    db = chat.db
    oid = siapkan(db, b.customer(db, NOMOR))
    awal = b.status(db, oid)
    r = chat.kirim("saya mau batal", BATAL(oid), "Baik, mohon dipastikan dulu.")
    assert f"balas BATAL #{oid}" in r and b.status(db, oid) == awal
    chat.kirim(f"BATAL #{oid}", BATAL(oid), "Pesanan sudah dibatalkan.")
    assert b.status(db, oid) == "batal" and b.stok(db) == (200, 0)
    assert len(ke_admin(db, "order_batal")) == (awal != "draf") and ke_admin(db) == []
    with db() as c:
        assert c.execute("SELECT aktor FROM audit_logs WHERE entitas='orders' ORDER BY id DESC LIMIT 1"
                         ).fetchone()["aktor"].startswith("customer:")


def test_llm_tidak_bisa_membatalkan_tanpa_bertanya(chat):
    oid = b.terkonfirmasi(chat.db, b.customer(chat.db, NOMOR))
    chat.kirim(f"batal #{oid}", BATAL(oid), BATAL(oid), "Mohon dipastikan.")   # belum pernah ditanya
    assert [x["hasil"]["dibatalkan"] for x in log(chat.db)] == [False, False]
    assert b.status(chat.db, oid) == "menunggu_admin" and b.stok(chat.db) == (200, 10)


@pytest.mark.parametrize("pesan", ["ya", "tidak jadi batal", "batal 5 sak aja", "batal?", "batal #99", "jangan dibatalkan"])
def test_jawaban_tidak_jelas_tidak_membatalkan(chat, pesan):
    oid = b.terkonfirmasi(chat.db, b.customer(chat.db, NOMOR))
    chat.kirim("mau batal", BATAL(oid), "Mohon dipastikan.")
    chat.kirim(pesan, BATAL(oid), "Mohon dipastikan.")
    assert b.status(chat.db, oid) == "menunggu_admin" and b.stok(chat.db) == (200, 10)


def test_pertanyaan_batal_kedaluwarsa(chat):
    oid = b.terkonfirmasi(chat.db, b.customer(chat.db, NOMOR))
    chat.kirim("mau batal", BATAL(oid), "Mohon dipastikan.")
    with chat.db() as c:
        c.execute("UPDATE orders SET tanya_batal_pada = tanya_batal_pada - interval '25 hours'")
    chat.kirim("batal", BATAL(oid), "Mohon dipastikan lagi.")
    assert b.status(chat.db, oid) == "menunggu_admin"


def test_ya_setelah_ditanya_batal_tidak_menyetujui_order(chat):
    oid = b.draf(chat.db, b.customer(chat.db, NOMOR))
    chat.kirim("mau batal", BATAL(oid), "Mohon dipastikan.")
    chat.kirim("ya", [("konfirmasi_order", {"order_id": oid})], "Setuju atau batal?")
    assert log(chat.db)[-1]["hasil"]["error"] == "belum_setuju" and b.status(chat.db, oid) == "draf"
    chat.kirim("setuju", [("konfirmasi_order", {"order_id": oid})], "Diteruskan.")
    assert b.status(chat.db, oid) == "menunggu_admin"


def _bukti_masuk(db, cid):
    oid = b.disetujui(db, cid)
    with db() as c:
        bayar.terima_bukti(c, oid, "chat/a.jpg")
    return oid


def _bukti_ditolak(db, cid):
    oid = _bukti_masuk(db, cid)
    with db() as c:
        bayar.tolak_bukti(c, b.ADMIN, oid, "buram")
    return oid


def _lewat_batas(db, cid):
    oid = b.disetujui(db, cid)
    with db() as c:
        c.execute("UPDATE orders SET batas_waktu=now() - interval '1 minute' WHERE id=%s", (oid,))
    return oid


def _bon_disiapkan(db, cid):
    return b.disetujui(db, cid, metode="bon")


def _dikirim(db, cid):
    oid = b.lunas(db, cid)
    b.dikirim(db, oid)
    return oid


@pytest.mark.parametrize("siapkan", [_bukti_masuk, _bukti_ditolak, _lewat_batas, _bon_disiapkan, b.lunas, _dikirim])
def test_selain_itu_diteruskan_ke_admin(chat, siapkan):
    oid = siapkan(chat.db, b.customer(chat.db, NOMOR))
    awal = b.status(chat.db, oid)
    r = chat.kirim(f"batal #{oid}", BATAL(oid), "Sudah kami teruskan ke admin.")
    assert "Yakin membatalkan" not in r and b.status(chat.db, oid) == awal and b.stok(chat.db) == (200, 10)
    assert len(ke_admin(chat.db)) == 1 and f"order #{oid}" in ke_admin(chat.db)[0]


def test_bukti_masuk_di_antara_tanya_dan_jawab(chat):
    oid = b.disetujui(chat.db, b.customer(chat.db, NOMOR))
    chat.kirim("mau batal", BATAL(oid), "Mohon dipastikan.")
    with chat.db() as c:
        bayar.terima_bukti(c, oid, "chat/a.jpg")
    chat.kirim(f"BATAL #{oid}", BATAL(oid), "Diteruskan ke admin.")
    assert b.status(chat.db, oid) == "cek_bayar" and len(ke_admin(chat.db)) == 1


def test_batal_order_customer_lain(chat):
    oid = b.terkonfirmasi(chat.db, b.customer(chat.db, "6289999999999"))
    b.customer(chat.db, NOMOR)
    chat.kirim(f"batal #{oid}", BATAL(oid), "Diteruskan.")
    chat.kirim(f"BATAL #{oid}", BATAL(oid), "Diteruskan.")
    chat.kirim("batal #999", BATAL(999), "Diteruskan.")
    h = [x["hasil"] for x in log(chat.db)]
    assert b.status(chat.db, oid) == "menunggu_admin"
    assert h[0] == h[1] == h[2] and h[0]["diteruskan"]       # order orang lain tidak terbedakan dari yang tidak ada


def test_batal_dan_persetujuan_admin_bersamaan(db):
    cid = b.customer(db)
    oid = b.terkonfirmasi(db, cid, metode="bon")

    def aksi(siapa):
        with db() as c:
            if siapa == "admin":
                order.setujui(c, b.ADMIN, oid, 0)
            else:
                order.batal_oleh_customer(c, cid, oid, True)
    hasil = serempak(aksi, ["admin", "customer"])
    assert hasil in (["batal_perlu_admin", "ok"], ["ok", "status_tidak_sesuai"])
    assert b.stok(db) == ((200, 10) if b.status(db, oid) == "disiapkan" else (200, 0))


def test_uang_telat_setelah_customer_batal_tetap_bisa_diproses(db):
    cid = b.customer(db)
    oid = b.disetujui(db, cid)
    with db() as c:
        order.batal_oleh_customer(c, cid, oid, True)
    with db() as c:
        bayar.tandai_lunas(c, b.ADMIN, oid, b.nominal(c, oid), "TELAT")
    assert b.status(db, oid) == "disiapkan" and b.stok(db) == (200, 10)


def test_penjaga_batal():
    for teks in ("BATAL #7", "ya batalkan", "batal aja kak", "iya, batalin pesanan ini", "cancel"):
        assert penjaga.membatalkan(teks, 7, False), teks
    assert not penjaga.membatalkan("batal", 7, True)         # ada beberapa: nomor wajib disebut
    assert not penjaga.menyetujui("ya batalkan", 7, False)


# --- 2. Penggantian barang ---

def besok():
    return datetime.now(timezone.utc) + timedelta(days=1)


def selesai(db, **k):
    oid = b.lunas(db, b.customer(db), **k)
    did = b.dikirim(db, oid)
    with db() as c:
        kirim.kirim_bukti(c, b.SUPIR1, did, "kirim/a.jpg")
        kirim.terima_bukti(c, b.ADMIN, oid)
    return oid


def buat(db, oid, jumlah=3, produk=1, salah=True):
    with db() as c:
        return ganti.buat(c, b.ADMIN, oid, [{"product_id": produk, "jumlah": jumlah}], "sak robek", salah)["id"]


def jadwal(db, gid, supir=b.SUPIR1, sesuai=True, **k):
    with db() as c:
        return ganti.jadwalkan(c, b.ADMIN, gid, sesuai, supir, besok(), **k)["pengiriman"][-1]["id"]


def kembali(db, gid, jumlah, kondisi):
    with db() as c:
        return ganti.barang_kembali(c, b.ADMIN, gid, [{"product_id": 1, "jumlah": jumlah, "kondisi": kondisi}])


def test_penggantian_sampai_selesai(db):
    oid = selesai(db)
    assert b.stok(db) == (190, 0)
    with db() as c:
        rekap_awal = c.execute("SELECT status, total, selesai_pada FROM orders WHERE id=%s", (oid,)).fetchone()
    gid = buat(db, oid)
    assert b.stok(db) == (190, 3)                            # barang pengganti ditahan
    did = jadwal(db, gid)
    with gagal("tidak_ditemukan"), db() as c:
        kirim.berangkat(c, b.SUPIR2, did)
    with gagal("belum_ada_bukti"), db() as c:
        ganti.terima_bukti(c, b.ADMIN, gid)
    with db() as c:
        kirim.berangkat(c, b.SUPIR1, did)
        kirim.kirim_bukti(c, b.SUPIR1, did, "kirim/b.jpg")
        r = ganti.terima_bukti(c, b.ADMIN, gid)
    assert r["status"] == "selesai" and r["pengiriman"][0]["status"] == "diterima" and b.stok(db) == (187, 0)
    kembali(db, gid, 1, "layak")
    r = kembali(db, gid, 2, "rusak")
    assert (r["items"][0]["kembali_layak"], r["items"][0]["kembali_rusak"]) == (1, 2)
    assert b.stok(db) == (188, 0)                            # hanya yang layak masuk stok
    with gagal("melebihi_penggantian"):
        kembali(db, gid, 1, "layak")
    with db() as c:
        gerak = c.execute("SELECT jenis, jumlah::int j FROM stock_movements WHERE ref_type='penggantian' ORDER BY id").fetchall()
        assert [(g["jenis"], g["j"]) for g in gerak] == [("keluar", -3), ("retur", 1)]
        assert c.execute("SELECT status, total, selesai_pada FROM orders WHERE id=%s", (oid,)).fetchone() == rekap_awal
        assert [x["aksi"] for x in c.execute("SELECT aksi FROM audit_logs WHERE entitas='replacements' ORDER BY id")] == [
            "buat_penggantian", "jadwalkan_penggantian", "kiriman_dikirim", "kiriman_cek_bukti", "selesaikan_penggantian",
            "barang_kembali", "barang_kembali"]
        isi = " ".join(x["isi"] for x in c.execute("SELECT isi FROM notifications WHERE customer_id IS NOT NULL"))
    assert "Barang pengganti pesanan #1 sedang di jalan" in isi and "Bukti kirim barang pengganti order #1" in isi


def test_syarat_penggantian(db):
    belum = b.lunas(db, b.customer(db))
    with gagal("status_tidak_sesuai"):
        buat(db, belum)
    oid = selesai(db)
    for kode_galat, k in (("bukan_kesalahan_toko", {"salah": False}), ("bukan_barang_order", {"produk": 2}),
                          ("melebihi_order", {"jumlah": 11}), ("jumlah_tidak_valid", {"jumlah": 1.5})):
        with gagal(kode_galat):
            buat(db, oid, **k)
    with db() as c:                                          # stok tersedia tinggal 2
        s = c.execute("SELECT jumlah_ditahan d FROM stocks WHERE product_id=1").fetchone()["d"]
        gudang.opname(c, b.ADMIN, 1, s + 2, "tes")
    with gagal("stok_kurang"):
        buat(db, oid)
    assert nilai(db, "SELECT count(*) FROM replacements") == 0  # yang gagal tidak meninggalkan sisa


def test_penggantian_ganda_dan_refund(db):
    oid = selesai(db)

    def coba(_):
        buat(db, oid)
    assert serempak(coba, range(4)) == ["ok"] + ["penggantian_berjalan"] * 3
    assert b.stok(db) == (190, 3)
    with gagal("penggantian_berjalan"), db() as c:
        bayar.refund(c, b.ADMIN, oid, "rusak", True)
    with db() as c:
        ganti.batal(c, b.ADMIN, 1, "customer pilih refund", False)
        bayar.refund(c, b.ADMIN, oid, "rusak", True)
    assert b.stok(db) == (190, 0)
    with gagal("sudah_refund"):
        buat(db, oid)


def test_penggantian_gagal_kirim_dijadwalkan_ulang_lalu_batal(db):
    gid = buat(db, selesai(db))
    with gagal("hitung_fisik_beda"):
        jadwal(db, gid, sesuai=False)
    jadwal(db, gid)
    did = jadwal(db, gid, supir=b.SUPIR2)                    # ganti supir sebelum berangkat
    with db() as c:
        kirim.berangkat(c, b.SUPIR2, did)
    with gagal("status_tidak_sesuai"):
        jadwal(db, gid)
    with gagal("status_tidak_sesuai"), db() as c:
        ganti.batal(c, b.ADMIN, gid, "x", True)
    with db() as c:
        kirim.lapor_gagal(c, b.SUPIR2, did, "rumah kosong")
    did = jadwal(db, gid)
    with db() as c:
        kirim.berangkat(c, b.SUPIR1, did)
        kirim.kirim_bukti(c, b.SUPIR1, did, "kirim/b.jpg")
        ganti.tolak_bukti(c, b.ADMIN, gid, "foto buram")
    assert b.stok(db) == (190, 3)
    jadwal(db, gid)
    with gagal("barang_belum_dicek"), db() as c:
        ganti.batal(c, b.ADMIN, gid, "x", False)
    with db() as c:
        r = ganti.batal(c, b.ADMIN, gid, "x", True)
    assert [d["status"] for d in r["pengiriman"]] == ["batal", "gagal", "gagal", "batal"] and b.stok(db) == (190, 0)
    buat(db, r["order_id"])                                  # boleh dibuat lagi setelah yang lama batal


def test_penggantian_order_ambil_sendiri_butuh_alamat(db):
    oid = b.disetujui(db, b.customer(db), metode="toko", pengambilan="ambil")
    with db() as c:
        kirim.siapkan(c, b.ADMIN, oid, True)
        order.serahkan(c, b.ADMIN, oid, 10**6)
    gid = buat(db, oid)
    with gagal("alamat_kosong"):
        jadwal(db, gid)
    jadwal(db, gid, alamat="Jl. Baru 9")


def test_penggantian_lewat_api(api, db):
    admin, s1 = api.masuk("admin"), api.masuk("supir1")
    oid = selesai(db)
    url, isi = f"/api/orders/{oid}/penggantian", {"alasan": "sak robek", "items": [{"product_id": 1, "jumlah": 3}]}
    assert api.post(url, headers=s1, json=isi).status_code == 403
    assert kode(api.post(url, headers=admin, json=isi)) == (409, "bukan_kesalahan_toko")
    r = api.post(url, headers=admin, json={**isi, "kesalahan_toko": True})
    assert r.status_code == 201 and r.json()["status"] == "diproses"
    g = f"/api/penggantian/{r.json()['id']}"
    assert api.post(f"{g}/jadwalkan", headers=s1, json={}).status_code == 403
    api.post(f"{g}/jadwalkan", headers=admin, json={"hitung_fisik_sesuai": True, "supir_id": b.SUPIR1,
             "jadwal": besok().isoformat(), "alamat": "Jl. Baru 9"}).raise_for_status()
    t = api.get("/api/supir/tugas?status=dijadwalkan", headers=s1).json()["data"][0]
    assert t["alamat"] == "Jl. Baru 9" and t["items"][0]["jumlah"] == 3 and t["replacement_id"]
    api.post(f"/api/supir/tugas/{t['id']}/berangkat", headers=s1).raise_for_status()
    path = api.post(f"/api/supir/tugas/{t['id']}/bukti", headers=s1, files={"foto": ("a.jpg", JPG)}).json()["foto_path"]
    (FOLDER_UPLOAD / path).unlink()
    assert api.post(f"{g}/bukti/terima", headers=admin).json()["status"] == "selesai"
    r = api.post(f"{g}/barang-kembali", headers=admin, json={"items": [{"product_id": 1, "jumlah": 3, "kondisi": "rusak"}]})
    assert r.json()["items"][0]["kembali_rusak"] == 3 and b.stok(db) == (187, 0)
    assert api.get(f"/api/penggantian?order_id={oid}", headers=admin).json()["total"] == 1
    assert kode(api.post(f"{g}/batal", headers=admin, json={"alasan": "x"})) == (409, "status_tidak_sesuai")
    assert api.get(f"/api/orders/{oid}", headers=admin).json()["status"] == "selesai"
