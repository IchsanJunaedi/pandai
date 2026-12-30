"""Celah keamanan dan kasus tepi yang ditemukan saat audit."""
import asyncio
import threading
import time
from concurrent.futures import ThreadPoolExecutor

import httpx
import pytest

from app import ai, main
from app.agent import loop, penjaga, tools
from app.auth import service as auth
from app.config import FOLDER_UPLOAD, pengaturan
from app.db import kolam
from app.delivery import service as kirim
from app.galat import Galat
from app.jobs import tugas
from app.orders import service as order
from app.payments import service as bayar
from app.whatsapp import masuk, media, webhook
from tests import bantu as b
from tests import tiruan
from tests.test_3_api import JPG, api, kode  # noqa: F401  (api = fixture)
from tests.test_5_agen import DRAF, NOMOR, chat  # noqa: F401  (chat = fixture)


# --- Keamanan ---

def test_tebakan_password_serempak_tetap_dibatasi(api):
    def coba(i):
        return api.post("/api/auth/login", json={"username": "admin", "password": f"salah{i}"}).status_code
    with ThreadPoolExecutor(15) as p:
        hasil = list(p.map(coba, range(20)))
    assert hasil.count(401) == auth.MAKS_GAGAL and hasil.count(429) == 15


def test_username_acak_tidak_menumpuk_di_memori(api, monkeypatch):
    for i in range(4):
        api.post("/api/auth/login", json={"username": f"acak{i}", "password": "x"})
    assert len(auth._gagal) == 4
    kini = auth.time.monotonic()
    monkeypatch.setattr(auth.time, "monotonic", lambda: kini + auth.JENDELA_DETIK + 1)
    api.post("/api/auth/login", json={"username": "lain", "password": "x"})
    assert [nama for nama, _ in auth._gagal] == ["lain"]


def test_isian_yang_ditolak_database_jadi_422(api):
    h = api.masuk("admin")
    assert kode(api.post("/api/auth/login", json={"username": "a\0b", "password": "x"})) == (422, "input_tidak_valid")
    assert kode(api.get("/api/produk?cari=%00", headers=h)) == (422, "input_tidak_valid")
    assert kode(api.get(f"/api/orders?customer_id={10**20}", headers=h)) == (422, "input_tidak_valid")


@pytest.mark.parametrize("url", ["/api/auth/login", "/webhook/fonnte/rahasia-tes"])
def test_isi_tanpa_content_length_berhenti_dibaca(api, url):
    terkirim = []

    async def terima():
        terkirim.append(1)
        return {"type": "http.request", "body": b" " * 1024 * 1024, "more_body": True}  # tidak pernah habis
    keluar = []

    async def kirim(m):
        keluar.append(m)
    scope = {"type": "http", "asgi": {"version": "3.0"}, "http_version": "1.1", "method": "POST", "scheme": "http", "path": url,
             "raw_path": url.encode(), "query_string": b"", "root_path": "", "client": ("127.0.0.1", 1), "server": ("x", 80),
             "headers": [(b"host", b"x"), (b"content-type", b"application/json")]}
    asyncio.run(main.app(scope, terima, kirim))
    assert keluar[0]["status"] == 413 and b"file_terlalu_besar" in keluar[1]["body"]
    assert len(terkirim) <= main.MAKS_REQUEST // 1024 ** 2 + 1


def test_simulasi_tertutup_kalau_server_publik(api, monkeypatch):
    url = "/api/simulasi/pesan?nomor=" + pengaturan().admin_wa
    assert api.get(url).status_code == 200
    monkeypatch.setattr(pengaturan(), "public_base_url", "https://toko.example")
    assert api.get(url).status_code == 404
    assert api.post("/api/simulasi/chat", json={"nomor": "6281234567890", "pesan": "halo"}).status_code == 404


def test_unduhan_memakai_alamat_yang_sudah_diperiksa(monkeypatch):
    """Nama domain hanya dicari sekali, jadi jawabannya tidak bisa diganti ke alamat internal di antara dua pencarian."""
    dicari, dibuka = [], []

    def cari(host, *_, **__):
        dicari.append(host)
        return [(0, 0, 0, "", ("93.184.216.34" if len(dicari) == 1 else "127.0.0.1", 443))]
    monkeypatch.setattr(media.socket, "getaddrinfo", cari)
    asli = httpx.Client

    def jawab(r):
        dibuka.append((str(r.url), r.headers["host"], r.extensions["sni_hostname"]))
        return httpx.Response(200, content=b"foto")
    monkeypatch.setattr(media.httpx, "Client", lambda **k: asli(transport=httpx.MockTransport(jawab), **k))
    assert media.unduh("https://foto.example/a.jpg?x=1") == b"foto"
    assert dibuka == [("https://93.184.216.34/a.jpg?x=1", "foto.example", "foto.example")] and dicari == ["foto.example"]


@pytest.mark.parametrize("url", ["https://", "https://x:abc/a", "bukan url"])
def test_url_lampiran_rusak_ditolak(url):
    with pytest.raises(Galat):
        media.unduh(url)


def test_rahasia_webhook_pendek_ditolak(monkeypatch):
    for k, v in {"wa_mode": "fonnte", "fonnte_token": "T", "webhook_secret": "pendek", "admin_wa": "62812"}.items():
        monkeypatch.setattr(pengaturan(), k, v)
    with pytest.raises(RuntimeError, match="terlalu pendek"):
        main._periksa_pengaturan()
    monkeypatch.setattr(pengaturan(), "webhook_secret", "x" * 16)
    main._periksa_pengaturan()


TANPA_LOGIN = {("post", "/api/auth/login"), ("get", "/sehat"), ("post", "/api/simulasi/chat"), ("post", "/api/simulasi/foto"),
               ("get", "/api/simulasi/pesan"), ("get", "/api/publik/beranda"), ("get", "/api/publik/files/{path}")}


def test_hak_akses_semua_endpoint(api):
    """Diambil dari daftar endpoint aplikasi, jadi endpoint baru yang lupa dijaga langsung ketahuan."""
    supir, bocor, diperiksa = api.masuk("supir1"), [], 0
    for jalur, cara in main.app.openapi()["paths"].items():
        url = jalur.replace("{id}", "1").replace("{path}", "x")
        for c in cara:
            if (c, jalur) in TANPA_LOGIN:
                continue
            diperiksa += 1
            if api.request(c, url).status_code != 401:
                bocor.append(("tanpa login", c, jalur))
            if not jalur.startswith(("/api/auth/", "/api/supir/", "/api/files/")) and \
                    api.request(c, url, headers=supir).status_code != 403:
                bocor.append(("supir", c, jalur))
    assert not bocor and diperiksa > 50


# --- Pesan masuk ---

def isi_kirim(db, jenis):
    with db() as c:
        return [r["isi"] for r in c.execute("SELECT isi FROM notifications WHERE jenis=%s ORDER BY id", (jenis,))]


def test_pesan_yang_dua_kali_terputus_dikabarkan(db):
    masuk.simpan(masuk.PesanMasuk(NOMOR, "pesan 10 sak"))
    with db() as c:
        c.execute("UPDATE chat_messages SET status_proses='diproses', percobaan=2")
    masuk.pulihkan()
    assert loop.MAAF in isi_kirim(db, "balasan_ai")[0] and "pesan 10 sak" in isi_kirim(db, "diteruskan")[0]
    masuk.pulihkan()
    assert len(isi_kirim(db, "diteruskan")) == 1


def test_pesan_yang_sedang_dikerjakan_tidak_dipulihkan(db):
    cid, _ = masuk.simpan(masuk.PesanMasuk(NOMOR, "halo"))
    with db() as c:
        c.execute("UPDATE chat_messages SET status_proses='diproses', percobaan=1")
    with masuk._kunci[cid]:
        assert masuk.pulihkan() == []
    assert masuk.pulihkan() == [cid]


def test_sidik_tanpa_waktu_tidak_berlaku_selamanya(monkeypatch):
    data = {"sender": NOMOR, "message": "setuju"}
    monkeypatch.setattr(webhook.time, "time", lambda: 1_800_000_000)
    pertama = webhook.baca(data).inboxid
    assert webhook.baca(data).inboxid == pertama
    monkeypatch.setattr(webhook.time, "time", lambda: 1_800_000_000 + 3600)
    assert webhook.baca(data).inboxid != pertama


@pytest.mark.parametrize("url", ["bukti/a.jpg", "../.env", "file:///etc/passwd"])
def test_lampiran_bukan_alamat_web_tidak_dianggap_file(url):
    p = webhook.baca({"sender": NOMOR, "message": "", "url": url, "extension": "jpg"})
    assert p.lampiran is None and p.jenis == "lain"


def test_koneksi_database_putus_diganti_sendiri(db):
    penuh = [kolam().getconn() for _ in range(8)]  # banyak koneksi terbuka, seperti saat toko ramai
    for c in penuh:
        kolam().putconn(c)
    mulai = time.monotonic()
    with kolam().connection() as c:
        c.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
                  "WHERE datname=current_database() AND pid <> pg_backend_pid()")
    for _ in range(3):
        with db() as c:
            assert c.execute("SELECT 1 AS n").fetchone()["n"] == 1
    assert time.monotonic() - mulai < 8


# --- AI ---

def test_riwayat_dihitung_dari_waktu_pesan(chat, monkeypatch):
    """Pesan yang baru diproses sehari kemudian tetap terbaca oleh AI."""
    cid, _ = masuk.simpan(masuk.PesanMasuk(NOMOR, "ada semen?"))
    with chat.db() as c:
        c.execute("UPDATE chat_messages SET created_at = now() - interval '30 hours'")
    llm = tiruan.LLM("Ada.")
    monkeypatch.setattr(ai, "chat", llm)
    masuk.proses(cid)
    assert "ada semen?" in llm.dilihat[0]


def test_balasan_untuk_pesan_sebelumnya_ikut_terbaca(chat, monkeypatch):
    for isi in ("pertanyaan satu", "pertanyaan dua"):
        cid, _ = masuk.simpan(masuk.PesanMasuk(NOMOR, isi))
    dilihat = []

    def llm(pesan, _):
        dilihat.append([p["content"] for p in pesan if p["role"] in ("user", "assistant")])
        return {"isi": f"jawaban {len(dilihat)}", "tool_calls": []}
    monkeypatch.setattr(ai, "chat", llm)
    masuk.proses(cid)
    kedua = " | ".join(dilihat[1])
    assert "jawaban 1" in kedua and kedua.index("jawaban 1") < kedua.index("pertanyaan dua")


def test_ai_gagal_setelah_order_masuk(chat):
    chat.kirim("pesan", [DRAF], "Silakan dicek.")
    teks = chat.kirim("setuju", [("konfirmasi_order", {"order_id": 1})], RuntimeError("AI mati"))
    assert "Pesanan #1 sudah masuk" in teks and b.status(chat.db, 1) == "menunggu_admin"
    assert "sudah masuk" not in chat.kirim("halo", RuntimeError("AI mati"))


def test_ringkasan_yang_belum_terkirim_belum_bisa_disetujui(chat):
    chat.kirim("pesan", [DRAF], "Silakan dicek.")

    def siap():
        with chat.db() as c:
            return tools.draf_menunggu(c, 1, c.execute("SELECT now() + interval '1 second' AS w").fetchone()["w"])
    assert siap() == [1]
    for status in ("antre", "mengirim", "gagal"):
        with chat.db() as c:
            c.execute("UPDATE notifications SET status_kirim=%s WHERE ref_type='order' AND ref_id=1", (status,))
        assert siap() == []
    with chat.db() as c:  # ringkasan yang lebih baru sudah sampai, jadi yang lama tidak dihitung lagi
        c.execute("INSERT INTO notifications (tujuan, jenis, isi, ref_type, ref_id, status_kirim) "
                  "VALUES (%s,'order_diubah','x','order',1,'terkirim')", (NOMOR,))
    assert siap() == [1]


def test_nominal_raksasa_tidak_membuat_error():
    assert penjaga.harga_karangan("Rp" + "9" * 400, [])


def test_nominal_tanpa_rp_tetap_diperiksa():
    assert penjaga.harga_karangan("totalnya 55000 rupiah, atau 56k", ["68.000"]) == {55000, 56000}
    assert not penjaga.harga_karangan("Rp1,5 juta, 68k, 68 ribu, 68000 rupiah", ["1.500.000", "68.000"])


def test_tanggal_tidak_ikut_disamarkan():
    for tanggal in ("Dikirim 26-12-2026 14:00", "2026-12-26 14:00"):
        assert penjaga.samarkan(tanggal) == tanggal
    for nomor in ("1234567890", "0812-3456-7890", "+62 812 3456 7890"):
        assert penjaga.samarkan(f"ke {nomor} ya") == "ke [nomor disamarkan] ya"


def test_unduhan_model_gagal_bisa_dicoba_lagi(monkeypatch):
    import fastembed
    nama, terdaftar, coba = "intfloat/multilingual-e5-small", [], []

    class Palsu:
        def __init__(self, *_, **__):
            coba.append(1)
            if len(coba) == 1:
                raise OSError("unduhan putus")

        @staticmethod
        def list_supported_models():
            return [{"model": m} for m in terdaftar]

        @staticmethod
        def add_custom_model(model, **_):
            if model in terdaftar:
                raise ValueError("already registered")
            terdaftar.append(model)
    monkeypatch.setattr(fastembed, "TextEmbedding", Palsu)
    ai._muat_model.cache_clear()
    try:
        with pytest.raises(OSError):
            ai._model_embed(nama)
        assert isinstance(ai._model_embed(nama), Palsu)
    finally:
        ai._muat_model.cache_clear()


# --- Order, stok, dan pembayaran ---

def serempak(n, kerja):
    def coba(i):
        try:
            kerja(i)
            return True
        except Galat:
            return False
    with ThreadPoolExecutor(n) as p:
        return sum(p.map(coba, range(n)))


def test_kasir_serempak_tidak_membuat_stok_minus(db):
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=10 WHERE product_id=1")

    def jual(_):
        with db() as c:
            order.penjualan_langsung(c, b.ADMIN, [{"product_id": 1, "jumlah": 6}], 10 ** 9)
    assert serempak(4, jual) == 1 and b.stok(db) == (4, 0)


def test_konfirmasi_serempak_menahan_stok_sekali(db):
    cid = b.customer(db)
    oid = b.draf(db, cid)

    def setuju(_):
        with db() as c:
            order.konfirmasi(c, cid, oid)
    assert serempak(4, setuju) == 1 and b.stok(db) == (200, 10)


def test_disetujui_tepat_saat_kedaluwarsa(db):
    oid = b.terkonfirmasi(db, b.customer(db))
    with db() as c:
        c.execute("UPDATE orders SET batas_waktu = now() - interval '1 minute'")

    def setujui():
        try:
            with db() as c:
                order.setujui(c, b.ADMIN, oid, 0)
        except Galat:
            pass
    t = [threading.Thread(target=f) for f in (setujui, tugas.periksa_persetujuan)]
    [x.start() for x in t], [x.join() for x in t]
    assert (b.status(db, oid), b.stok(db)[1]) in {("batal", 0), ("menunggu_bayar", 10)}


def test_foto_supir_tidak_tertinggal_kalau_gagal_dicatat(db, api, monkeypatch):
    did = b.dikirim(db, b.lunas(db, b.customer(db)))
    folder = FOLDER_UPLOAD / "kirim"
    sebelum = set(folder.glob("*"))

    def gagal(*_):
        raise Galat("status_tidak_sesuai", "Sudah berubah.")
    monkeypatch.setattr(kirim, "kirim_bukti", gagal)
    r = api.post(f"/api/supir/tugas/{did}/bukti", headers=api.masuk("supir1"), files={"foto": ("a.jpg", JPG)})
    assert r.status_code == 409 and set(folder.glob("*")) == sebelum


def test_satu_order_rusak_tidak_menghentikan_job(db, monkeypatch):
    satu, dua = (b.terkonfirmasi(db, b.customer(db, f"62811111111{i}{i}")) for i in (1, 2))
    with db() as c:
        c.execute("UPDATE orders SET batas_waktu = now() - interval '1 minute'")
    asli = tugas.batalkan

    def rusak(conn, o, *a):
        if o["id"] == satu:
            raise ValueError("data rusak")
        return asli(conn, o, *a)
    monkeypatch.setattr(tugas, "batalkan", rusak)
    tugas.periksa_persetujuan()
    assert (b.status(db, satu), b.status(db, dua)) == ("menunggu_admin", "batal")


def test_bukti_ditolak_memulai_pengingat_baru(db):
    oid = b.disetujui(db, b.customer(db))

    def lewat_batas():
        with db() as c:
            c.execute("UPDATE orders SET batas_waktu = now() - interval '1 hour'")
        tugas.periksa_pembayaran()
    lewat_batas()
    with db() as c:
        bayar.terima_bukti(c, oid, "x.jpg")
        bayar.tolak_bukti(c, b.ADMIN, oid, "buram")
        assert not c.execute("SELECT perlu_cek_mutasi p FROM orders").fetchone()["p"]
    lewat_batas()
    assert len(isi_kirim(db, "perlu_cek_mutasi")) == 2


def test_jumlah_seharga_nol_ditolak(db, api):
    api.patch("/api/produk/15", headers=api.masuk("admin"), json={"harga": 1})
    with pytest.raises(Galat, match="terlalu kecil"):
        b.draf(db, b.customer(db), jumlah=0.001, produk=15)


def test_perubahan_stok_minimum_tercatat(db, api):
    api.patch("/api/produk/1", headers=api.masuk("admin"), json={"stok_minimum": 3})
    with db() as c:
        a = c.execute("SELECT * FROM audit_logs WHERE entitas='products'").fetchall()
    assert len(a) == 1 and "stok_minimum" in str(a[0])


# --- Keputusan pemilik setelah audit ---

def test_orang_lain_tidak_bisa_mengunci_admin(api):
    from fastapi.testclient import TestClient
    iseng = TestClient(main.app, client=("203.0.113.9", 1))
    salah = {"username": "admin", "password": "salah"}
    assert [iseng.post("/api/auth/login", json=salah).status_code for _ in range(6)] == [401] * 5 + [429]
    assert api.post("/api/auth/login", json={"username": "admin", "password": "admin-tes"}).status_code == 200
    assert iseng.post("/api/auth/login", json={"username": "admin", "password": "admin-tes"}).status_code == 429


def test_alamat_ipv6_dihitung_per_jaringan():
    assert auth._jaringan("2001:db8::1") == auth._jaringan("2001:db8::ffff") != auth._jaringan("2001:db8:1::1")
    assert auth._jaringan("203.0.113.9") != auth._jaringan("203.0.113.10")


def kirim_foto(db, n=1, isi=""):
    for _ in range(n):
        cid, _baru = masuk.simpan(masuk.PesanMasuk(NOMOR, isi, "foto", "chat/uji.jpg"))
        masuk.proses(cid)
        with db() as c:
            c.execute("UPDATE payments SET bukti_path='chat/pertama.jpg' WHERE bukti_path='chat/uji.jpg'")


def test_foto_kedua_tidak_menimpa_bukti_yang_sedang_dicek(db):
    oid = b.disetujui(db, b.customer(db, NOMOR))
    kirim_foto(db, 2)
    with db() as c:
        assert c.execute("SELECT bukti_path p FROM payments WHERE order_id=%s", (oid,)).fetchone()["p"] == "chat/pertama.jpg"
    assert b.status(db, oid) == "cek_bayar" and len(isi_kirim(db, "cek_pembayaran")) == 1
    assert f"Bukti order #{oid} sedang dicek" in isi_kirim(db, "foto_customer")[0]
    with db() as c:
        bayar.tolak_bukti(c, b.ADMIN, oid, "buram")
    kirim_foto(db)                                                 # setelah ditolak, foto baru jadi bukti lagi
    assert b.status(db, oid) == "cek_bayar" and len(isi_kirim(db, "cek_pembayaran")) == 2


def test_foto_ikut_batas_per_menit(db):
    kirim_foto(db, masuk.MAKS_PER_MENIT + 3)
    assert len(isi_kirim(db, "foto_customer")) == masuk.MAKS_PER_MENIT
    assert sum("terlalu cepat" in x for x in isi_kirim(db, "balasan_ai")) == 1


def test_info_ai_sekali_per_customer(chat):
    pertama, kedua = chat.kirim("halo", "Halo, Kak."), chat.kirim("ada semen?", "Ada.")
    assert loop.INFO_AI in pertama and loop.INFO_AI not in kedua
    with chat.db() as c:                                           # customer lama yang belum pernah diberi tahu
        c.execute("UPDATE chat_messages SET isi='Halo, Kak.' WHERE arah='keluar'")
    assert loop.INFO_AI in chat.kirim("halo lagi", "Halo.")
