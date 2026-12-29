"""Riwayat chat, ringkasan beranda, tarif ongkir, dan info toko. Tiap angka ringkasan harus sama dengan daftar yang dibukanya."""
from app import info_toko
from app.agent import loop
from app.config import aturan_toko
from app.whatsapp import notifikasi
from tests import bantu as b
from tests.test_3_api import api, kode  # noqa: F401  (api = fixture)
from tests.test_5_agen import chat  # noqa: F401  (fixture)


def masuk(db, cid, isi, jenis="teks", lampiran=None):
    with db() as c:
        c.execute("INSERT INTO chat_messages (customer_id, arah, isi, jenis, lampiran) VALUES (%s,'masuk',%s,%s,%s)",
                  (cid, isi, jenis, lampiran))


def test_riwayat_chat_urut_lengkap_dan_tidak_bercampur(api, db):
    cid, lain = b.customer(db), b.customer(db, "6282222222222")
    masuk(db, cid, "ada semen?")
    with db() as c:
        loop.kirim_balasan(c, cid, "Ada, Kak.")
    masuk(db, cid, "ini fotonya", "foto", "chat/a.jpg")
    with db() as c:
        nid = notifikasi.ke_admin(c, "foto_customer", "RAHASIA ADMIN", cid, lampiran="chat/a.jpg")
    masuk(db, lain, "pesan customer lain")
    h = api.masuk("admin")
    assert api.post(f"/api/notifikasi/{nid}/balas", headers=h, json={"pesan": "Sudah dicek"}).status_code == 200
    with db() as c:
        notifikasi.ke_customer(c, cid, "order_disetujui", "Order disetujui")

    url = f"/api/pelanggan/{cid}/chat"
    r = api.get(url, headers=h).json()
    data = r["data"][::-1]
    assert r["total"] == 5  # balasan bot tersimpan di dua tabel tetapi tampil sekali; pesan untuk admin tidak ikut
    assert [(d["pengirim"], d["jenis"]) for d in data] == [
        ("customer", "teks"), ("ai", "balasan_ai"), ("customer", "foto"), ("admin", "balasan_admin"),
        ("sistem", "order_disetujui")]
    assert data[1]["isi"].startswith("Ada, Kak.") and data[1]["status_kirim"] and data[0]["status_kirim"] is None
    assert data[2]["lampiran"] == "chat/a.jpg"
    assert len({d["id"] for d in data}) == 5 and "RAHASIA" not in str(r) and "customer lain" not in str(r)

    potong = [api.get(url, headers=h, params={"per_halaman": 2, "halaman": i}).json()["data"] for i in (1, 2, 3)]
    assert sum(potong, []) == r["data"]


def test_endpoint_dashboard_hanya_untuk_admin(api, db):
    cid = b.customer(db)
    for url in (f"/api/pelanggan/{cid}/chat", "/api/ringkasan"):
        assert kode(api.get(url)) == (401, "belum_login")
        assert kode(api.get(url, headers=api.masuk("supir1"))) == (403, "tidak_berhak")
    h = api.masuk("admin")
    assert api.get("/api/pelanggan/999999/chat", headers=h).status_code == 404
    assert api.get(f"/api/pelanggan/{cid}/chat", headers=h).json()["data"] == []


def test_ringkasan_sama_dengan_daftarnya(api, db):
    cid = b.customer(db)
    h = api.masuk("admin")
    awal = api.get("/api/ringkasan", headers=h).json()
    b.terkonfirmasi(db, cid)
    b.terkonfirmasi(db, cid)
    dibayar, telat = b.disetujui(db, cid), b.disetujui(db, cid)
    terkirim = b.lunas(db, cid)
    b.dikirim(db, terkirim)
    with db() as c:
        c.execute("UPDATE orders SET status='cek_bayar' WHERE id=%s", (dibayar,))
        c.execute("UPDATE orders SET perlu_cek_mutasi=true WHERE id=%s", (telat,))
        c.execute("UPDATE orders SET status='cek_bukti' WHERE id=%s", (terkirim,))
        c.execute("UPDATE stocks SET stok_minimum=jumlah_fisik+1 WHERE product_id IN (2,3)")
        c.execute("UPDATE products SET aktif=false WHERE id=3")
        c.execute("INSERT INTO restock_suggestions (product_id, jumlah_saran) VALUES (2, 5)")
        nid = notifikasi.ke_admin(c, "diteruskan", "Customer bertanya", cid)
        notifikasi.ke_admin(c, "foto_customer", "Customer mengirim foto", cid)
        c.execute("UPDATE notifications SET status_kirim='gagal' WHERE id=%s", (nid,))
    r = api.get("/api/ringkasan", headers=h).json()
    beda = {k: r[k] - awal[k] for k in r}
    assert beda["order_menunggu_admin"] == 2 and beda["bukti_bayar_perlu_dicek"] == 1
    assert beda["bukti_kirim_perlu_dicek"] == 1 and beda["order_perlu_cek_mutasi"] == 1
    assert beda["pertanyaan_belum_dibalas"] == 2 and beda["pesan_gagal_terkirim"] == 1 and beda["restok_menunggu"] == 1

    for nama, url in {
        "order_menunggu_admin": "orders?status=menunggu_admin", "bukti_bayar_perlu_dicek": "orders?status=cek_bayar",
        "bukti_kirim_perlu_dicek": "orders?status=cek_bukti", "order_perlu_cek_mutasi": "orders?perlu_cek_mutasi=true",
        "pertanyaan_belum_dibalas": "notifikasi?belum_dibalas=true", "penggantian_diproses": "penggantian?status=diproses",
        "pengingat_menunggu": "pengingat?status=draf", "restok_menunggu": "restok?status=draf",
        "pesan_gagal_terkirim": "notifikasi?status_kirim=gagal",
    }.items():
        assert api.get(f"/api/{url}", headers=h).json()["total"] == r[nama], nama
    assert len(api.get("/api/rekap", headers=h).json()["stok_menipis"]) == r["stok_menipis"]

    api.post(f"/api/notifikasi/{nid}/balas", headers=h, json={"pesan": "Baik"})
    assert api.get("/api/ringkasan", headers=h).json()["pertanyaan_belum_dibalas"] == r["pertanyaan_belum_dibalas"] - 1


def test_tarif_ongkir_diatur_admin(api, db):
    cid, h = b.customer(db), api.masuk("admin")
    bawaan = aturan_toko()["ongkir"]

    def ongkir(oid):
        return api.get(f"/api/orders/{oid}", headers=h).json()["ongkir"]

    assert api.get("/api/ongkir", headers=h).json() == {**bawaan, "diubah_pada": None}
    lama = b.terkonfirmasi(db, cid)  # 10 sak x 50 kg
    assert ongkir(lama) == bawaan["dasar"] + bawaan["per_kg"] * 500

    r = api.put("/api/ongkir", headers=h, json={"dasar": 15000, "per_kg": 100})
    assert r.status_code == 200 and (r.json()["dasar"], r.json()["per_kg"]) == (15000, 100) and r.json()["diubah_pada"]
    assert api.get("/api/ongkir", headers=h).json() == r.json()
    assert ongkir(b.draf(db, cid)) == 15000 + 100 * 500
    assert ongkir(b.draf(db, cid, pengambilan="ambil")) == 0

    # Yang sudah disetujui customer tidak berubah diam-diam; dihitung ulang hanya kalau admin mengubah pesanannya.
    assert ongkir(lama) == bawaan["dasar"] + bawaan["per_kg"] * 500
    assert api.post(f"/api/orders/{lama}/ubah", headers=h, json={"catatan": "tes"}).json()["ongkir"] == 65000

    assert api.put("/api/ongkir", headers=h, json={"dasar": 0, "per_kg": 0}).status_code == 200
    assert ongkir(b.draf(db, cid)) == 0  # nol adalah tarif sah, bukan "belum diatur"
    with db() as c:
        log = c.execute("SELECT aktor, sebelum, sesudah FROM audit_logs WHERE aksi='ubah_tarif_ongkir' ORDER BY id").fetchall()
    assert [(x["aktor"], x["sebelum"], x["sesudah"]) for x in log] == [
        ("user:1", bawaan, {"dasar": 15000, "per_kg": 100}),
        ("user:1", {"dasar": 15000, "per_kg": 100}, {"dasar": 0, "per_kg": 0})]


def test_tarif_rata_tidak_melihat_berat(api, db):
    cid, h = b.customer(db), api.masuk("admin")
    assert api.put("/api/ongkir", headers=h, json={"dasar": 25000, "per_kg": 0}).status_code == 200
    for jumlah in (1, 10):
        assert api.get(f"/api/orders/{b.draf(db, cid, jumlah=jumlah)}", headers=h).json()["ongkir"] == 25000


def test_tarif_ongkir_menolak_isian_salah(api, db):
    h = api.masuk("admin")
    awal = api.get("/api/ongkir", headers=h).json()
    for isi in ({"dasar": -1, "per_kg": 50}, {"dasar": 20000, "per_kg": -1}, {"dasar": 20000}, {"dasar": 10**7 + 1, "per_kg": 50},
                {"dasar": 20000, "per_kg": 10**5 + 1}, {"dasar": 20000.5, "per_kg": 50}, {"dasar": 20000, "per_kg": 50, "x": 1}):
        assert kode(api.put("/api/ongkir", headers=h, json=isi)) == (422, "input_tidak_valid"), isi
    assert kode(api.put("/api/ongkir", headers=api.masuk("supir1"), json={"dasar": 1, "per_kg": 1})) == (403, "tidak_berhak")
    assert api.get("/api/ongkir", headers=h).json() == awal


def test_info_toko_diisi_admin_dan_dipakai_ai(api, chat, db):
    h = api.masuk("admin")
    kosong = api.get("/api/info-toko", headers=h).json()
    assert set(kosong) == {*info_toko.ISIAN, "diubah_pada", "lokasi_terbaca"} and not any(kosong.values())
    chat.kirim("alamatnya dimana?", "Belum tahu, mau saya tanyakan ke admin?")
    assert "BELUM diisi admin: alamat toko" in chat.llm.dilihat[0] and "Info toko dari admin" not in chat.llm.dilihat[0]

    r = api.put("/api/info-toko", headers=h, json={"alamat": "  Jl. Contoh 1  ", "jam_buka": "", "wilayah_antar": "Gratis di atas Rp750.000"})
    assert r.status_code == 200 and r.json()["alamat"] == "Jl. Contoh 1" and r.json()["jam_buka"] is None and r.json()["diubah_pada"]
    assert api.get("/api/info-toko", headers=h).json() == r.json()
    # Nominal yang ditulis admin boleh diulang AI; penjaga harga tidak menganggapnya karangan.
    balasan = chat.kirim("antar gratis ga?", "Gratis kalau belanja di atas Rp750.000.")
    assert "alamat toko: Jl. Contoh 1" in chat.llm.dilihat[0] and "BELUM diisi admin: hari dan jam buka" in chat.llm.dilihat[0]
    assert "Rp750.000" in balasan

    assert api.put("/api/info-toko", headers=h, json={"jam_buka": "07.00-16.00"}).json()["alamat"] is None  # formulir lengkap
    with db() as c:
        log = c.execute("SELECT aktor, sebelum, sesudah FROM audit_logs WHERE aksi='ubah_info_toko' ORDER BY id").fetchall()
    assert [(x["aktor"], x["sebelum"]["alamat"], x["sesudah"]["alamat"]) for x in log] == [
        ("user:1", None, "Jl. Contoh 1"), ("user:1", "Jl. Contoh 1", None)]


def test_info_toko_menolak_isian_salah(api):
    h = api.masuk("admin")
    for isi in ({"alamat": "x" * 301}, {"alamat": 5}, {"jam": "07.00"}):
        assert kode(api.put("/api/info-toko", headers=h, json=isi)) == (422, "input_tidak_valid"), isi
    supir = api.masuk("supir1")
    assert kode(api.get("/api/info-toko", headers=supir)) == kode(api.put("/api/info-toko", headers=supir, json={})) == (403, "tidak_berhak")
