"""Riwayat chat dan ringkasan beranda. Tiap angka ringkasan harus sama dengan daftar yang dibukanya."""
from app.agent import loop
from app.whatsapp import notifikasi
from tests import bantu as b
from tests.test_3_api import api, kode  # noqa: F401  (api = fixture)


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
