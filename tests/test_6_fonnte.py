import logging
import threading
import time

import httpx
import pytest
from fastapi.testclient import TestClient

from app import ai
from app.agent import loop

from app.config import FOLDER_UPLOAD, pengaturan
from app.galat import Galat
from app.whatsapp import adapter, antrean, masuk, media, notifikasi, pengirim, webhook
from tests import bantu as b

URL = "/webhook/fonnte/rahasia-tes"
DASAR = {"device": "6285000000000", "sender": "6281234567890", "message": "halo", "name": "Budi",
         "timestamp": 1767000000, "inboxid": 101}


@pytest.fixture
def hook(db, monkeypatch):
    from app.main import app
    monkeypatch.setattr(ai, "chat", lambda p, t: {"isi": "Halo juga", "tool_calls": []})
    k = TestClient(app)
    k.db = db
    k.masuk = lambda **ubah: k.post(URL, json={**DASAR, **ubah})
    return k


def tunggu(db, q, harap, detik=10):
    batas = time.monotonic() + detik
    while time.monotonic() < batas:
        with db() as c:
            n = list(c.execute(q).fetchone().values())[0]
        if n == harap:
            return
        time.sleep(0.03)
    raise AssertionError(f"{q} = {n}, harusnya {harap}")


def selesai(db, n):
    tunggu(db, "SELECT count(*) FROM chat_messages WHERE arah='masuk' AND status_proses='selesai'", n)


def test_webhook_ganda_diproses_sekali(hook):
    for _ in range(3):
        assert hook.masuk().status_code == 200
    selesai(hook.db, 1)
    tunggu(hook.db, "SELECT count(*) FROM notifications WHERE jenis='balasan_ai' AND status_kirim='simulasi'", 1)
    hook.masuk(inboxid=102)
    selesai(hook.db, 2)


def test_webhook_ganda_serempak(hook):
    utas = [threading.Thread(target=hook.masuk) for _ in range(8)]
    [u.start() for u in utas], [u.join() for u in utas]
    selesai(hook.db, 1)
    tunggu(hook.db, "SELECT count(*) FROM chat_messages", 2)


def test_tanpa_inboxid_tetap_dedup(hook):
    for _ in range(2):
        hook.masuk(inboxid=None)
    hook.masuk(inboxid=None, timestamp=1767000009)
    selesai(hook.db, 2)


def test_foto_tanpa_file_mengabari_admin_tanpa_llm(hook, monkeypatch):
    def llm_terpanggil(*_):
        raise AssertionError("LLM tidak boleh dipanggil")
    monkeypatch.setattr(ai, "chat", llm_terpanggil)
    oid = b.disetujui(hook.db, b.customer(hook.db, DASAR["sender"]))
    hook.masuk(message="non-text message", url="", extension="", filename="")
    selesai(hook.db, 1)
    with hook.db() as c:
        admin = c.execute("SELECT isi FROM notifications WHERE jenis='foto_customer'").fetchone()["isi"]
        balasan = c.execute("SELECT isi FROM notifications WHERE jenis='balasan_ai'").fetchone()["isi"]
    assert f"menunggu bayar: #{oid}." in admin and DASAR["sender"] in admin and "admin sudah kami kabari" in balasan
    assert b.status(hook.db, oid) == "menunggu_bayar"


def test_yang_diabaikan(hook):
    hook.masuk(sender="120363000@g.us", inboxid=1)
    hook.masuk(member="62812", inboxid=2)
    hook.masuk(sender=DASAR["device"], inboxid=3)
    hook.masuk(sender="6281200000000", inboxid=4)       # nomor admin
    hook.masuk(sender="status@broadcast", inboxid=5)
    assert hook.post(URL, content=b"[]").status_code == 200
    with hook.db() as c:
        assert c.execute("SELECT count(*) n FROM chat_messages").fetchone()["n"] == 0
    assert hook.post("/webhook/fonnte/salah", json=DASAR).status_code == 404


def test_form_dan_normalisasi_nomor(hook):
    hook.post(URL, data={**DASAR, "sender": "081234567890"})
    selesai(hook.db, 1)
    with hook.db() as c:
        assert c.execute("SELECT nomor_wa n FROM customers").fetchone()["n"] == "6281234567890"
    assert webhook.normalkan_nomor("+62 812 3456 7890") == "6281234567890"


def test_respons_cepat_dan_urut_per_nomor(hook, monkeypatch):
    urutan = []
    def lambat(cid, m):
        time.sleep(0.15)
        urutan.append((cid, m["isi"]))
    monkeypatch.setattr(loop, "balas", lambat)
    mulai = time.monotonic()
    for i in range(5):
        hook.masuk(inboxid=i + 1, message=f"a{i}")
        hook.masuk(inboxid=i + 50, message=f"b{i}", sender="6281999999999")
    assert time.monotonic() - mulai < 1.2               # tidak menunggu 10 x 0,15 detik
    selesai(hook.db, 10)
    for huruf in "ab":
        assert [x for _, x in urutan if x[0] == huruf] == [f"{huruf}{i}" for i in range(5)]


def test_rate_limit_per_nomor(hook):
    for i in range(14):
        hook.masuk(inboxid=i + 1)
    selesai(hook.db, 14)
    with hook.db() as c:
        isi = [r["isi"] for r in c.execute("SELECT isi FROM chat_messages WHERE arah='keluar' ORDER BY id")]
    assert sum(x.startswith("Halo juga") for x in isi) == 10 and sum("terlalu cepat" in x for x in isi) == 1


def test_voice_note_diminta_ketik(hook):
    hook.masuk(url="https://x.test/a.ogg", extension="ogg", message="")
    selesai(hook.db, 1)
    tunggu(hook.db, "SELECT count(*) FROM chat_messages WHERE isi LIKE '%Mohon ketik%'", 1)


def test_foto_bukti_dari_url(hook, monkeypatch):
    oid = b.disetujui(hook.db, b.customer(hook.db, DASAR["sender"]))
    monkeypatch.setattr(masuk, "unduh", lambda url: b"\x89PNG\r\n\x1a\n123")
    hook.masuk(url="https://x.test/a.png", extension="png", message="")
    selesai(hook.db, 1)
    with hook.db() as c:
        path = c.execute("SELECT bukti_path p FROM payments").fetchone()["p"]
        assert c.execute("SELECT lampiran l FROM chat_messages WHERE jenis='foto'").fetchone()["l"] == path
    (FOLDER_UPLOAD / path).unlink()
    assert path.endswith(".png") and b.status(hook.db, oid) == "cek_bayar"


def test_foto_gagal_diunduh_tidak_dianggap_bukti(hook):
    oid = b.disetujui(hook.db, b.customer(hook.db, DASAR["sender"]))
    hook.masuk(url="https://127.0.0.1/a.png", extension="png", message="")
    selesai(hook.db, 1)
    assert b.status(hook.db, oid) == "menunggu_bayar"
    tunggu(hook.db, "SELECT count(*) FROM notifications WHERE jenis='foto_customer'", 1)


@pytest.mark.parametrize("url", ["http://fonnte.com/a.jpg", "https://127.0.0.1/a", "https://localhost/a",
                                 "https://169.254.169.254/latest", "https://[::1]/a", "file:///etc/passwd"])
def test_ssrf_ditolak(url):
    with pytest.raises(Galat):
        media.unduh(url)


def test_pesan_terputus_dipulihkan(hook):
    cid, _ = masuk.simpan(masuk.PesanMasuk("6281234567890", "halo", inboxid="z"))
    with hook.db() as c:
        c.execute("UPDATE chat_messages SET status_proses='diproses', percobaan=1")
    assert masuk.pulihkan() == [cid]
    antrean.antrekan(cid)
    selesai(hook.db, 1)


# --- Kirim ---

def pasang(monkeypatch, *respons):
    diterima, sisa = [], list(respons)
    def jawab(req):
        diterima.append(req)
        r = sisa.pop(0)
        if isinstance(r, Exception):
            raise r
        return httpx.Response(200, json=r)
    f = adapter.Fonnte("TOKEN", httpx.Client(transport=httpx.MockTransport(jawab)))
    monkeypatch.setattr(pengirim, "penyedia", lambda: f)
    return diterima


def baris(db):
    with db() as c:
        return c.execute("SELECT * FROM notifications ORDER BY id").fetchall()


def percepat(db):
    with db() as c:
        c.execute("UPDATE notifications SET coba_lagi_pada=now()")


def test_format_kirim_fonnte(db, monkeypatch):
    diterima = pasang(monkeypatch, {"status": True, "id": ["1"]})
    with db() as c:
        notifikasi.ke_admin(c, "x", "isi & pesan")
    assert pengirim.kirim_antrean() == 1
    r = diterima[0]
    assert str(r.url) == "https://api.fonnte.com/send" and r.headers["authorization"] == "TOKEN"
    assert dict(httpx.QueryParams(r.content.decode())) == {
        "target": "6281200000000", "message": "isi & pesan", "countryCode": "62"}
    assert baris(db)[0]["status_kirim"] == "terkirim"


def test_retry_menjaga_urutan(db, monkeypatch):
    diterima = pasang(monkeypatch, httpx.ConnectError("x"), {"Status": False, "reason": "token invalid"},
                      {"status": True}, {"status": True})
    with db() as c:
        notifikasi.ke_admin(c, "x", "satu"), notifikasi.ke_admin(c, "x", "dua")
    assert pengirim.kirim_antrean() == 0                 # 'dua' menunggu 'satu'
    percepat(db); assert pengirim.kirim_antrean() == 0
    percepat(db); assert pengirim.kirim_antrean() == 2
    assert [httpx.QueryParams(r.content.decode())["message"] for r in diterima] == ["satu", "satu", "satu", "dua"]
    assert baris(db)[0]["percobaan"] == 3


def test_gagal_permanen_dan_batas_percobaan(db, monkeypatch):
    pasang(monkeypatch, {"status": False, "reason": "target invalid"}, *[httpx.ConnectError("x")] * 5)
    with db() as c:
        notifikasi.ke_admin(c, "x", "satu"), notifikasi.ke_admin(c, "x", "dua")
    for _ in range(7):
        pengirim.kirim_antrean(), percepat(db)
    assert [(r["status_kirim"], r["percobaan"]) for r in baris(db)] == [("gagal", 1), ("gagal", 5)]


def test_mode_simulasi_tidak_menyentuh_jaringan(db, monkeypatch):
    monkeypatch.setattr(httpx.Client, "send", lambda *a, **k: pytest.fail("ada panggilan jaringan"))
    with db() as c:
        notifikasi.ke_admin(c, "x", "satu")
    pengirim.kirim_antrean()
    assert baris(db)[0]["status_kirim"] == "simulasi"


def test_secret_tidak_masuk_log(hook, caplog):
    r = logging.LogRecord("uvicorn.access", 20, "", 1, '%s - "%s %s"', ("ip", "POST", URL), None)
    webhook.SamarkanSecret().filter(r)
    assert "rahasia-tes" not in r.getMessage()
    with caplog.at_level(logging.INFO):
        hook.masuk(message="pesan pribadi")
        selesai(hook.db, 1)
    assert "pesan pribadi" not in caplog.text and "6281234567890" not in caplog.text


def test_mode_fonnte_wajib_lengkap(monkeypatch):
    from app.main import _periksa_pengaturan
    monkeypatch.setattr(pengaturan(), "wa_mode", "fonnte")
    with pytest.raises(RuntimeError):
        _periksa_pengaturan()
