"""Log aktivitas admin: semua tindakan harus tercatat, satu tindakan satu baris, dan hanya admin yang bisa melihat."""
import io
from datetime import datetime, timedelta
from decimal import Decimal

from PIL import Image

from app.config import ZONA, pengaturan
from app.delivery import service as kirim
from app.payments import service as bayar
from app.penyelamat import lepas, permintaan
from app.whatsapp import notifikasi
from tests import bantu as b
from tests.test_3_api import api, kode  # noqa: F401  (api = fixture)

LOG = "/api/log-admin"


def daftar(api, h, **saring):
    r = api.get(LOG, headers=h, params=saring)
    assert r.status_code == 200, r.text
    return r.json()


def alamat_tulis_admin(api) -> set:
    """Semua alamat yang mengubah data dan khusus admin, dibaca dari aplikasi supaya alamat baru tidak terlewat."""
    return {(metode.upper(), path.removeprefix("/api"))
            for path, isi in api.get("/openapi.json").json()["paths"].items() for metode in isi
            if metode != "get" and path.startswith("/api/")
            and not path.startswith(("/api/auth", "/api/supir/tugas", "/api/simulasi"))}


def test_semua_tindakan_admin_tercatat_satu_baris(api, db, monkeypatch):
    monkeypatch.setattr(pengaturan(), "public_base_url", "https://toko.example")
    h, cid, dicoba = api.masuk("admin"), b.customer(db), set()
    jadwal = (datetime.now(ZONA) + timedelta(hours=2)).isoformat()
    siap, kirim_ulang = {"hitung_fisik_sesuai": True, "supir_id": b.SUPIR1, "jadwal": jadwal}, {"aksi": "kirim_ulang", "alasan": "ban bocor"}
    item = [{"product_id": 1, "jumlah": 2}]

    def lakukan(metode, path, id_=None, isi=None, teks="", files=None, **sesudah):
        lama = daftar(api, h)["total"]
        kw = {"files": files} if files is not None else {"json": isi}
        r = api.request(metode, "/api" + path.replace("{id}", str(id_)), headers=h, **kw)
        assert r.status_code < 300, (path, r.text)
        log = daftar(api, h)
        assert log["total"] == lama + 1, (path, log["data"][:3])
        x = log["data"][0]
        assert (x["user_id"], x["admin"]) == (b.ADMIN, "Admin Contoh")
        assert teks and x["keterangan"] == teks, path
        assert {k: (x["sesudah"] or {}).get(k) for k in sesudah} == sesudah, (path, x)
        dicoba.add((metode, path))
        return r.json() if r.content else None

    def supir_antar(oid):
        with db() as c:
            did = c.execute("SELECT max(id) i FROM deliveries WHERE order_id=%s", (oid,)).fetchone()["i"]
            kirim.berangkat(c, b.SUPIR1, did)
            kirim.kirim_bukti(c, b.SUPIR1, did, "kirim/x.jpg")

    # Tiga order tanpa tagihan lebih dulu, jadi nomor order dan nomor pembayaran berbeda dan yang tertukar ketahuan.
    ditolak, diubah, dibatalkan = (b.terkonfirmasi(db, cid) for _ in range(3))
    lakukan("POST", "/orders/{id}/tolak", ditolak, {"alasan": "terlalu jauh"}, f"Menolak order #{ditolak}", alasan="terlalu jauh")
    lakukan("POST", "/orders/{id}/ubah", diubah, {"catatan": "tes"}, f"Mengubah order #{diubah}")
    lakukan("POST", "/orders/{id}/batal", dibatalkan, {"alasan": "dobel"}, f"Membatalkan order #{dibatalkan}", alasan="dobel")

    o = b.terkonfirmasi(db, cid)
    lakukan("POST", "/orders/{id}/setujui", o, {"ongkir": 25000}, f"Menyetujui order #{o}", metode_bayar="transfer", ongkir=25000)
    diantar = b.terkonfirmasi(db, cid, metode="bon")
    lakukan("POST", "/orders/{id}/setujui", diantar, {"ongkir": 25000}, f"Mengisi ongkir order #{diantar}", ongkir=25000)
    lakukan("POST", "/orders/{id}/pembayaran/link", o, None, f"Mengirim link bukti bayar baru untuk order #{o}")
    with db() as c:
        bayar.terima_bukti(c, o, "bukti/x.jpg")
        tagihan = b.nominal(c, o)
    lakukan("POST", "/orders/{id}/pembayaran/tolak", o, {"alasan": "buram"}, f"Menolak bukti bayar order #{o}", alasan="buram")
    lakukan("POST", "/orders/{id}/pembayaran/lunas", o, {"nominal_masuk": tagihan, "ref_mutasi": "TRX1"},
            f"Menandai lunas order #{o}", nominal_masuk=tagihan, ref_mutasi="TRX1")
    lakukan("POST", "/orders/{id}/siapkan", o, siap, f"Menyiapkan barang order #{o}", supir_id=b.SUPIR1)
    supir_antar(o)
    lakukan("POST", "/orders/{id}/bukti/gagal", o, kirim_ulang, f"Memutuskan kiriman gagal order #{o}",
            keputusan="kirim_ulang", alasan="ban bocor")
    lakukan("POST", "/orders/{id}/siapkan", o, siap, f"Menyiapkan barang order #{o}")
    supir_antar(o)
    lakukan("POST", "/orders/{id}/bukti/terima", o, None, f"Menerima bukti kirim order #{o}")

    baru = {"items": item, "alasan": "pecah", "kesalahan_toko": True}
    g = lakukan("POST", "/orders/{id}/penggantian", o, baru, f"Membuat penggantian barang order #{o}", alasan="pecah")["id"]
    lakukan("POST", "/penggantian/{id}/jadwalkan", g, siap, f"Menjadwalkan kirim barang pengganti order #{o}")
    supir_antar(o)
    lakukan("POST", "/penggantian/{id}/bukti/gagal", g, {"alasan": "foto gelap"},
            f"Menolak bukti kirim barang pengganti order #{o}", alasan="foto gelap")
    lakukan("POST", "/penggantian/{id}/jadwalkan", g, siap, f"Menjadwalkan kirim barang pengganti order #{o}")
    supir_antar(o)
    lakukan("POST", "/penggantian/{id}/bukti/terima", g, None, f"Menerima bukti kirim barang pengganti order #{o}")
    lakukan("POST", "/penggantian/{id}/barang-kembali", g, {"items": [{**item[0], "kondisi": "layak"}]},
            f"Mencatat barang kembali dari order #{o}")
    g = lakukan("POST", "/orders/{id}/penggantian", o, baru, f"Membuat penggantian barang order #{o}")["id"]
    lakukan("POST", "/penggantian/{id}/batal", g, {"alasan": "tidak jadi"}, f"Membatalkan penggantian barang order #{o}",
            alasan="tidak jadi")
    r = b.lunas(db, cid, ref="TRX-REFUND")
    with db() as c:
        tagihan = b.nominal(c, r)
    lakukan("POST", "/orders/{id}/pembayaran/refund", r, {"alasan": "salah kirim", "kesalahan_toko": True},
            f"Mencatat refund order #{r}", nominal=tagihan, alasan="salah kirim")

    utang = b.terkonfirmasi(db, cid, metode="bon", pengambilan="ambil")
    lakukan("POST", "/orders/{id}/setujui", utang, None, f"Menyetujui order #{utang}", metode_bayar="bon")
    lakukan("POST", "/orders/{id}/siapkan", utang, {"hitung_fisik_sesuai": True}, f"Menyiapkan barang order #{utang}")
    lakukan("POST", "/orders/{id}/serahkan", utang, {}, f"Menyerahkan barang order #{utang} di toko")
    with db() as c:
        bon = c.execute("SELECT id FROM debts WHERE order_id=%s", (utang,)).fetchone()["id"]
        ingat = c.execute("INSERT INTO reminders (debt_id, isi_draf) VALUES (%s,'halo') RETURNING id", (bon,)).fetchone()["id"]
        restok = [c.execute("INSERT INTO restock_suggestions (product_id, jumlah_saran) VALUES (%s,5) RETURNING id",
                            (p,)).fetchone()["id"] for p in (2, 3)]
        tanya = notifikasi.ke_admin(c, "diteruskan", "Customer bertanya", cid)
    lakukan("POST", "/bon/{id}/bayar", bon, {"jumlah": 1000}, f"Mencatat pembayaran bon order #{utang}")
    lakukan("POST", "/bon/{id}/koreksi", bon, {"jumlah": 500, "alasan": "salah kirim", "kesalahan_toko": True},
            f"Mengurangi bon order #{utang}", alasan="salah kirim")
    lakukan("POST", "/pengingat/{id}/setujui", ingat, None, f"Menyetujui pengingat bon order #{utang}")

    kasir = daftar(api, h)["data"][0]["id"]
    r = api.post("/api/kasir/penjualan", headers=h, json={"items": item, "uang_diterima": 200000}).json()
    x = daftar(api, h)["data"]
    assert x[0]["keterangan"] == f"Mencatat penjualan kasir, order #{r['id']}" and x[1]["id"] == kasir  # satu baris saja
    assert x[0]["sesudah"] == {"total": 136000, "uang_diterima": 200000, "kembalian": 64000}
    dicoba.add(("POST", "/kasir/penjualan"))

    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (10, 120, 80)).save(buf, format="PNG")
    png = buf.getvalue()

    semen = "Semen Portland 50 kg (Garudaku)"
    produk = {"nama": "Lem Kayu", "merek": "Rekat", "kategori": "lem", "satuan": "kaleng", "harga": 15000}
    pid = lakukan("POST", "/produk", None, produk, "Menambah produk Lem Kayu (Rekat)", harga=15000)["id"]
    lakukan("PATCH", "/produk/{id}", pid, {"harga": 17000}, "Mengubah produk Lem Kayu (Rekat)", harga=17000)
    lakukan("POST", "/produk/{id}/foto", pid, teks="Mengunggah foto produk Lem Kayu (Rekat)",
            files={"foto": ("p.png", png, "image/png")})
    lakukan("DELETE", "/produk/{id}/foto", pid, teks="Menghapus foto produk Lem Kayu (Rekat)")
    lakukan("PUT", "/ongkir", None, {"dasar": 15000, "per_kg": 100}, "Mengubah tarif ongkir", dasar=15000, per_kg=100)
    lakukan("PUT", "/info-toko", None, {"jam_buka": "07.00-16.00"}, "Mengubah info toko", jam_buka="07.00-16.00")
    lakukan("PUT", "/etalase", None, {"penawaran": "Promo"}, "Mengubah pengaturan etalase", penawaran="Promo")
    lakukan("POST", "/etalase/foto", None, teks="Mengunggah foto toko", files={"foto": ("t.png", png, "image/png")})
    lakukan("DELETE", "/etalase/foto", None, teks="Menghapus foto toko")
    lakukan("POST", "/stok/masuk", None, {"product_id": 1, "jumlah": 5, "catatan": "nota 77"}, f"Mencatat stok masuk {semen}",
            jenis="masuk", catatan="nota 77")
    lakukan("POST", "/stok/opname", None, {"product_id": 1, "jumlah_hitung": 190, "alasan": "sak sobek"},
            f"Menyamakan stok {semen} dengan hitungan fisik", alasan="sak sobek")
    lakukan("POST", "/restok/{id}/setujui", restok[0], None, "Menyetujui saran restok Semen Portland 50 kg (Batukokoh)")
    lakukan("POST", "/restok/{id}/tolak", restok[1], None, "Menolak saran restok Semen Portland 40 kg (Garudaku)")
    with db() as c:
        minta = [permintaan.catat_baru(c, x, "shower", None, Decimal(2), "buah")["id"] for x in (cid, b.customer(db, "6282222222222"))]
        minta.append(permintaan.catat_baru(c, cid, "Lem Kayu Kuning", None, Decimal(1), "kaleng")["id"])
    lakukan("POST", "/permintaan/{id}/abaikan", minta[1], None, "Mengeluarkan satu pencari shower dari hitungan", jumlah="2 buah")
    lakukan("POST", "/permintaan/{id}/tutup", minta[0], None, "Memutuskan tidak menyediakan shower", orang=1)
    lakukan("POST", "/permintaan/{id}/hubungkan", minta[2], {"product_id": pid},
            "Menghubungkan barang yang dicari ke Lem Kayu (Rekat)", barang="Lem Kayu (Rekat)")
    sid = lakukan("POST", "/barang-sisa", None, {"product_id": 1, "harga": 60000}, f"Menawarkan barang sisa {semen}", harga=60000)["id"]
    lakukan("POST", "/barang-sisa/{id}/berhenti", sid, None, f"Berhenti menawarkan barang sisa {semen}")
    with db() as c:
        lepas.catat(c, dibatalkan, "ongkir", "kemahalan")
        lid = c.execute("SELECT id FROM pesanan_lepas").fetchone()["id"]
    lakukan("POST", "/pesanan-lepas/{id}/abaikan", lid, None, f"Mengeluarkan order #{dibatalkan} dari hitungan pesanan tidak jadi")
    lakukan("PATCH", "/pelanggan/{id}", cid, {"nama": "Pak Budi"}, "Mengubah data pelanggan Pak Budi", nama="Pak Budi")
    lakukan("POST", "/notifikasi/{id}/balas", tanya, {"pesan": "Buka jam 7"}, "Membalas pesan pelanggan Pak Budi", pesan="Buka jam 7")
    lakukan("POST", "/orders/{id}/nota/kirim", o, None, f"Mengirim nota order #{o} ke WhatsApp")

    assert alamat_tulis_admin(api) == dicoba  # alamat admin baru wajib ditambahkan di sini, lengkap dengan catatannya


def test_refund_uang_telat_satu_baris_dan_order_tertaut(api, db):
    h, cid = api.masuk("admin"), b.customer(db)
    b.terkonfirmasi(db, cid)                       # supaya nomor order dan nomor pembayaran berbeda
    oid = b.disetujui(db, cid)
    assert api.post(f"/api/orders/{oid}/batal", headers=h, json={"alasan": "x", "sudah_cek_mutasi": True}).status_code == 200
    lama = daftar(api, h)["total"]
    isi = {"alasan": "telat", "nominal_masuk": 5000, "ref_mutasi": "TRX9"}
    assert api.post(f"/api/orders/{oid}/pembayaran/refund", headers=h, json=isi).status_code == 200
    r = daftar(api, h)
    assert r["total"] == lama + 1 and r["data"][0]["entitas_id"] != oid
    assert (r["data"][0]["order_id"], r["data"][0]["sesudah"]["nominal"]) == (oid, 5000)


def test_stok_masuk_mencatat_sebelum_dan_sesudah(api, db):
    h = api.masuk("admin")
    api.post("/api/stok/masuk", headers=h, json={"product_id": 1, "jumlah": 5})
    x = daftar(api, h)["data"][0]
    assert (float(x["sebelum"]["jumlah_fisik"]), float(x["sesudah"]["jumlah_fisik"])) == (200, 205)


def test_login_dan_logout_tercatat(api):
    pertama = api.masuk("admin")
    assert api.post("/api/auth/logout", headers=pertama).status_code == 204
    assert api.post("/api/auth/login", json={"username": "admin", "password": "salah"}).status_code == 401
    r = daftar(api, api.masuk("admin"))
    assert [x["aksi"] for x in r["data"]] == ["login", "logout", "login"]


def test_tindakan_gagal_tidak_tercatat(api, db):
    h, oid = api.masuk("admin"), b.disetujui(db, b.customer(db))
    lama = daftar(api, h)["total"]
    assert api.post(f"/api/orders/{oid}/tolak", headers=h, json={"alasan": "x"}).status_code == 409
    assert api.post("/api/stok/masuk", headers=h, json={"product_id": 999, "jumlah": 1}).status_code == 404
    assert daftar(api, h)["total"] == lama


def test_hanya_tindakan_admin_dan_hanya_untuk_admin(api, db):
    supir, h = api.masuk("supir1"), api.masuk("admin")
    oid = b.lunas(db, b.customer(db))
    b.dikirim(db, oid)
    r = daftar(api, h, per_halaman=100)
    assert {x["user_id"] for x in r["data"]} == {b.ADMIN}          # login supir, supir berangkat, dan customer tidak ikut
    assert "pindah_status" not in {x["aksi"] for x in r["data"]}
    assert kode(api.get(LOG)) == (401, "belum_login")
    assert kode(api.get(LOG, headers=supir)) == (403, "tidak_berhak")
    assert api.delete(LOG, headers=h).status_code == 405


def test_saringan_dan_halaman(api, db):
    h = api.masuk("admin")
    for n in range(3):
        api.put("/api/ongkir", headers=h, json={"dasar": n, "per_kg": 1})
    with db() as c:                                                # dua yang pertama dimundurkan ke tepi hari WIB
        ids = [r["id"] for r in c.execute("SELECT id FROM audit_logs WHERE aksi='ubah_tarif_ongkir' ORDER BY id")]
        for i, waktu in zip(ids, ("2026-01-10 00:00:00+07", "2026-01-10 23:59:59+07", "2026-01-11 00:00:00+07")):
            c.execute("UPDATE audit_logs SET created_at=%s WHERE id=%s", (waktu, i))

    def id_nya(**saring):
        return [x["id"] for x in daftar(api, h, **saring)["data"]]
    assert id_nya(dari="2026-01-10", sampai="2026-01-10") == [ids[1], ids[0]]
    assert id_nya(sampai="2026-01-11") == ids[::-1]
    assert id_nya(dari="2026-01-11", aksi="ubah_tarif_ongkir") == [ids[2]]
    assert id_nya(aksi="ubah_tarif_ongkir", per_halaman=2, halaman=2) == [ids[0]]
    assert id_nya(user_id=b.ADMIN) and id_nya(user_id=b.SUPIR1) == []
    assert kode(api.get(LOG, headers=h, params={"dari": "kemarin"})) == (422, "input_tidak_valid")
