"""Rencana kerja tembok bata. Yang dijaga: status berasal dari hasil langkah, bukan dari ucapan atau argumen AI."""
import pytest
from fastapi.testclient import TestClient

from app.agent import loop, tools
from app.inventory import service as gudang
from tests import bantu as b
from tests.test_5_agen import NOMOR, chat, log  # noqa: F401  (chat = fixture)

PENUH = ["lengkapi_data", "hitung_bahan", "cek_stok", "sesuaikan_budget", "buat_draf"]
TANPA_BUDGET = [x for x in PENUH if x != "sesuaikan_budget"]
ANTAR = {"pengambilan": "antar", "metode_bayar": "transfer", "alamat": "Jl. Melati 5"}
PESAN = "siapkan bahan tembok bata merah 20 m2, budget 2.050.000, transfer, antar ke Jl. Melati 5"


def L(*jenis):
    return [{"langkah": j, "alasan": f"perlu {j}"} for j in jenis]


def buat(langkah=PENUH, **data):
    return "buat_rencana", {"tujuan": "Bangun tembok bata", "langkah": L(*langkah),
                            "data": {"luas_m2": 20, "jenis_bata": "bata_merah", **ANTAR, **data}}


def jalan(jenis="lengkapi_data", **data):
    """Cukup langkah pertama; sisanya diteruskan kode."""
    return [("jalankan_langkah", {"langkah": jenis, **({"data": data} if data else {})})]


def ubah(*jenis, alasan="Lewat budget", **data):
    return "ubah_rencana", {"alasan": alasan, "langkah": L(*jenis), "data": data}


def baris(db, q, *p):
    with db() as c:
        return c.execute(q, p).fetchall()


def status(db, versi=None):
    return [(r["versi"], r["jenis"], r["status"]) for r in baris(
        db, "SELECT * FROM rencana_langkah WHERE %s::int IS NULL OR versi=%s ORDER BY rencana_id, versi, urutan", versi, versi)]


def hasil(db):
    """Hasil tool terakhir; untuk jalankan_langkah, langkah terakhir yang dicapai."""
    h = log(db)[-1]["hasil"]
    return h["langkah_dijalankan"][-1] if "langkah_dijalankan" in h else h


def set_stok(db, produk, jumlah):
    with db() as c:
        gudang.opname(c, b.ADMIN, produk, jumlah, "uji")


def total_dengan_tarif(db):
    """Draf hanya berisi harga barang. Budget dicek dengan perkiraan ongkir dari tarif pengaturan."""
    with db() as c:
        return c.execute("SELECT total FROM orders WHERE id=1").fetchone()["total"] + b.tarif(c, 1)


def test_lewat_budget_lalu_disusun_ulang_sampai_draf(chat):  # noqa: F811
    r = chat.kirim(PESAN, [buat(budget=2_050_000)], jalan(),
                   "Bata merah Rp2.108.800, lewat Rp58.800. Kalau bata ringan Rp2.000.125. Mau ganti?")
    h = hasil(chat.db)
    assert h["status"] == "gagal" and h["total"] == "Rp2.108.800" and h["lebih"] == "Rp58.800"
    assert h["opsi_ganti_jenis_bata"][0]["total"] == "Rp2.000.125" and h["opsi_ganti_jenis_bata"][0]["masuk_budget"]
    assert "ESTIMASI" in r and "kolom praktis" in r and "Rp2.000.125" in r           # opsi lolos penjaga harga
    assert not baris(chat.db, "SELECT 1 FROM orders")

    r = chat.kirim("ya ganti bata ringan aja", [ubah(*PENUH[1:], jenis_bata="bata_ringan")], jalan("hitung_bahan"), "Siap, drafnya jadi.")
    assert "Ringkasan order #1" in r and "Ongkir: dihitung admin" in r and "SETUJU #1" in r and "ESTIMASI" in r
    assert total_dengan_tarif(chat.db) == 2_000_125
    assert status(chat.db, 1) == [(1, "lengkapi_data", "selesai"), (1, "hitung_bahan", "diubah"), (1, "cek_stok", "diubah"),
                                  (1, "sesuaikan_budget", "gagal"), (1, "buat_draf", "diubah")]
    assert status(chat.db, 2) == [(2, j, "selesai") for j in PENUH[1:]]
    # Aturan lama tetap: draf belum menahan stok, dan SETUJU hanya meneruskan ke admin.
    assert b.status(chat.db, 1) == "draf" and b.stok(chat.db, 7) == (1200, 0)
    chat.kirim("setuju", [("konfirmasi_order", {"order_id": 1})], "Diteruskan.")
    assert b.status(chat.db, 1) == "menunggu_admin" and b.stok(chat.db, 7) == (1200, 175)


def test_status_punya_bukti_log(chat):  # noqa: F811
    chat.kirim(PESAN, [buat(budget=2_050_000)], jalan(), "Lewat budget.")
    for r in baris(chat.db, "SELECT l.*, a.tool, a.argumen, a.hasil AS hasil_log FROM rencana_langkah l "
                            "LEFT JOIN agent_logs a ON a.id=l.agent_log_id"):
        if r["status"] == "diubah" or r["status"] == "menunggu":
            assert r["agent_log_id"] is None and r["hasil"] is None
        else:
            assert r["tool"] == "jalankan_langkah"
            assert (r["jenis"], r["status"]) in [(x["langkah"], x["status"]) for x in r["hasil_log"]["langkah_dijalankan"]]


def test_ai_tidak_bisa_mengaku_selesai(chat):  # noqa: F811
    chat.kirim(PESAN, [buat(budget=2_050_000)], "Semua langkah sudah selesai!")
    assert {s for *_, s in status(chat.db)} == {"menunggu"}
    chat.kirim("lanjut", [("jalankan_langkah", {"langkah": "lengkapi_data", "status": "selesai"})], "ok")
    assert hasil(chat.db)["error"] == "argumen_salah"
    chat.kirim("lanjut", jalan("buat_draf"), "ok")
    assert hasil(chat.db)["error"] == "urutan_salah" and not baris(chat.db, "SELECT 1 FROM orders")


@pytest.mark.parametrize("langkah", [
    ["hitung_bahan", "cek_stok", "buat_draf"], ["lengkapi_data", "cek_stok", "hitung_bahan", "buat_draf"],
    ["lengkapi_data", "hitung_bahan", "buat_draf"], PENUH, ["lengkapi_data", "hitung_bahan", "cek_stok"],
    ["lengkapi_data", "hitung_bahan", "cek_stok", "cari_pengganti", "buat_draf"]])
def test_urutan_rencana_diperiksa(chat, langkah):  # noqa: F811
    chat.kirim("tembok bata merah 20 m2", [buat(langkah)], "ok")  # tanpa budget, jadi PENUH pun salah
    assert hasil(chat.db)["error"] == "rencana_tidak_valid" and not baris(chat.db, "SELECT 1 FROM rencana")


def test_data_kurang_ditanyakan(chat):  # noqa: F811
    data = {"luas_m2": None, "jenis_bata": None, "pengambilan": None, "metode_bayar": None, "alamat": None}
    chat.kirim("tolong siapkan bahan buat bangun tembok", [buat(TANPA_BUDGET, **data)], jalan("lengkapi_data"), "Luasnya?")
    h = hasil(chat.db)
    assert h["status"] == "menunggu" and h["kurang"] == ["luas_m2", "jenis_bata"]
    assert {s for *_, s in status(chat.db)} == {"menunggu"}
    chat.kirim("panjang 5 m x 2,5 m, bata merah", jalan(panjang_m=5, tinggi_m=2.5, jenis_bata="bata_merah"), "Diantar atau ambil?")
    assert baris(chat.db, "SELECT luas_m2 FROM rencana")[0]["luas_m2"] == 12.5
    assert hasil(chat.db)["kurang"] == ["metode_bayar", "pengambilan"]
    chat.kirim("ambil sendiri, bayar di toko", jalan("buat_draf", metode_bayar="toko", pengambilan="ambil"), "Ini drafnya.")
    assert b.status(chat.db, 1) == "draf" and status(chat.db)[-1][2] == "selesai"


@pytest.mark.parametrize("pesan, data", [
    ("tembok bata merah yang besar", {}), ("tembok bata merah 2 m2", {}),
    ("tembok bata merah 5 x 3", {"luas_m2": None, "panjang_m": 5, "tinggi_m": 4}),
    ("tembok bata merah 20 m2, jangan mahal", {"budget": 1_000_000})])
def test_angka_karangan_ditolak(chat, pesan, data):  # noqa: F811
    chat.kirim(pesan, [buat(PENUH if "budget" in data else TANPA_BUDGET, **data)], "ok")
    assert hasil(chat.db)["error"] == "angka_tidak_dari_customer" and not baris(chat.db, "SELECT 1 FROM rencana")


@pytest.mark.parametrize("pesan, data", [
    ("tembok 5x4m bata merah", {"luas_m2": None, "panjang_m": 5, "tinggi_m": 4}), ("tembok 20m2 bata merah", {}),
    ("tembok 20 meter budget 3 juta", {"budget": 3_000_000}), ("tembok 20m2 budget 2500000", {"budget": 2_500_000}),
    ("tembok 20m2 budget 2,5jt", {"budget": 2_500_000})])
def test_angka_customer_diterima(chat, pesan, data):  # noqa: F811
    chat.kirim(pesan, [buat(PENUH if "budget" in data else TANPA_BUDGET, **data)], "ok")
    assert "error" not in hasil(chat.db) and baris(chat.db, "SELECT luas_m2 FROM rencana")[0]["luas_m2"] == 20


@pytest.mark.parametrize("data", [{"jenis_bata": "bata_ringan"}, {"abaikan_budget": True}])
def test_pilihan_penting_harus_dari_customer(chat, data):  # noqa: F811
    langkah = PENUH[1:] if "jenis_bata" in data else ["buat_draf"]
    chat.kirim(PESAN, [buat(budget=2_050_000)], jalan(), [ubah(*langkah, **data)], "Mau yang mana?")
    assert hasil(chat.db)["error"] == "tanya_customer_dulu" and baris(chat.db, "SELECT versi FROM rencana")[0]["versi"] == 1
    # Membuat rencana baru di giliran yang sama juga bukan jalan pintas.
    chat.kirim("hmm", [ubah(*langkah, **data)], [buat(TANPA_BUDGET, jenis_bata="bata_ringan")], "ok")
    assert hasil(chat.db)["error"] == "rencana_sudah_ada"
    assert baris(chat.db, "SELECT versi FROM rencana")[0]["versi"] == 2


def test_customer_setuju_lewat_budget(chat):  # noqa: F811
    chat.kirim(PESAN, [buat(budget=2_050_000)], jalan(), "Lewat budget. Boleh?")
    chat.kirim("gapapa lewat dikit", [ubah("buat_draf", abaikan_budget=True)], jalan("buat_draf"), "Ini drafnya.")
    assert total_dengan_tarif(chat.db) == 2_108_800


def test_stok_kurang_ganti_merek(chat):  # noqa: F811
    set_stok(chat.db, 2, 3)     # Batukokoh, yang termurah; butuh 5
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], jalan(),
               [ubah("cari_pengganti", "buat_draf", alasan="Stok semen kurang")], jalan("cari_pengganti"), "Semen diganti Garudaku.")
    langkah = baris(chat.db, "SELECT * FROM rencana_langkah ORDER BY versi, urutan")
    assert langkah[2]["status"] == "gagal" and langkah[2]["hasil"]["stok_kurang"][0]["tersedia"] == "3"
    assert langkah[4]["hasil"]["diganti"] == ["semen: Batukokoh diganti Garudaku"]
    assert [i["product_id"] for i in baris(chat.db, "SELECT product_id FROM order_items ORDER BY product_id")] == [1, 6, 9]


def test_tidak_ada_pengganti_seukuran(chat):  # noqa: F811
    """Bata merah tidak boleh diganti batako atau bata ringan dengan jumlah yang sama."""
    set_stok(chat.db, 6, 100)
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], jalan(),
               [ubah("cari_pengganti", "buat_draf")], jalan("cari_pengganti"), "Bata merah kurang. Mau bata ringan?")
    h = hasil(chat.db)
    assert h["status"] == "gagal" and h["opsi_ganti_jenis_bata"][0]["barang"][0]["jumlah"] == "175"
    chat.kirim("boleh", jalan("buat_draf"), "ok")
    assert hasil(chat.db)["error"] == "rencana_perlu_diubah" and not baris(chat.db, "SELECT 1 FROM orders")


def test_budget_dicapai_dengan_merek_lebih_murah(chat):  # noqa: F811
    chat.kirim(PESAN.replace("2.050.000", "2.110.000") + ", semen Garudaku", [buat(budget=2_110_000, merek_semen="garudaku")],
               jalan(), "Semen diganti supaya masuk budget.")
    r = baris(chat.db, "SELECT hasil FROM rencana_langkah WHERE jenis='sesuaikan_budget'")[0]["hasil"]
    assert r["diganti"] == ["semen: Garudaku diganti Batukokoh"] and total_dengan_tarif(chat.db) == 2_108_800


def test_stok_habis_sebelum_setuju_membuka_rencana_lagi(chat):  # noqa: F811
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], jalan(), "Ini drafnya.")
    assert baris(chat.db, "SELECT status FROM rencana")[0]["status"] == "selesai"
    set_stok(chat.db, 2, 1)
    chat.kirim("setuju", [("konfirmasi_order", {"order_id": 1})],
               [ubah("cek_stok", "buat_draf", alasan="Stok semen habis")], jalan("cek_stok"), "Stok semen berubah.")
    assert log(chat.db)[-3]["hasil"]["error"] == "stok_kurang" and hasil(chat.db)["status"] == "gagal"
    assert b.status(chat.db, 1) == "draf" and b.stok(chat.db, 6) == (10000, 0)      # tidak ada yang tertahan sebagian
    chat.kirim("lanjut", [ubah("cari_pengganti", "buat_draf")], jalan("cari_pengganti"), "Draf baru.")
    assert b.status(chat.db, 1) == "batal" and b.status(chat.db, 2) == "draf"
    chat.kirim("setuju #2", [("konfirmasi_order", {"order_id": 2})], "Diteruskan.")
    assert b.status(chat.db, 2) == "menunggu_admin" and b.stok(chat.db, 1) == (200, 5)


def test_versi_dibatasi(chat):  # noqa: F811
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], "ok")
    for _ in range(5):
        chat.kirim("ulang", [ubah(*TANPA_BUDGET)], "ok")
    chat.kirim("ulang", [ubah(*TANPA_BUDGET)], "ok")
    assert hasil(chat.db)["error"] == "terlalu_sering_diubah"


def test_rencana_customer_lain_tidak_tersentuh(chat):  # noqa: F811
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], "ok")
    k = tools.Konteks(b.customer(chat.db, "6289999999999"), "lanjut", baris(chat.db, "SELECT now() n")[0]["n"])
    assert loop._jalankan(k, "jalankan_langkah", '{"langkah": "lengkapi_data"}')["error"] == "tidak_ada_rencana"


def test_tool_rencana_hanya_dikirim_kalau_soal_tembok(chat, monkeypatch):  # noqa: F811
    dilihat = []
    asli = tools.definisi
    monkeypatch.setattr(tools, "definisi", lambda r: dilihat.append(r) or asli(r))
    chat.kirim("ada semen apa aja?", "Ada dua.")
    chat.kirim("batalin dong", "Yang mana?")
    chat.kirim("mau bikin tmbok", "Luasnya?")
    assert dilihat == [False, False, True] and len(asli(False)) == 9 and len(asli(True)) == 12


def test_keadaan_rencana_diingat_di_pesan_berikutnya(chat):  # noqa: F811
    chat.kirim(PESAN, [buat(budget=2_050_000)], jalan(), "Lewat budget.")
    chat.kirim("yang bata ringan jadi berapa?", "Jadi Rp2.000.125.")     # angka dari keadaan rencana, tanpa tool baru
    assert "sedang berjalan" in chat.llm.dilihat[0] and len(chat.llm.dilihat) == 1


def test_api_rencana(chat):  # noqa: F811
    from app.main import app
    chat.kirim(PESAN, [buat(budget=2_050_000)], jalan(), "Lewat budget.")
    chat.kirim("ganti bata ringan", [ubah(*PENUH[1:], jenis_bata="bata_ringan")], jalan("hitung_bahan"), "Jadi.")
    k = TestClient(app)

    def masuk(u, p):
        return {"Authorization": "Bearer " + k.post("/api/auth/login", json={"username": u, "password": p}).json()["token"]}
    admin = masuk("admin", "admin-tes")
    assert k.get("/api/rencana").status_code == 401 and k.get("/api/rencana/1", headers=masuk("supir1", "supir-tes")).status_code == 403
    d = k.get("/api/rencana?status=selesai", headers=admin).json()
    assert d["total"] == 1 and d["data"][0]["versi"] == 2 and d["data"][0]["status_order"] == "draf"
    r = k.get("/api/rencana/1", headers=admin).json()
    assert [x["versi"] for x in r["langkah"]] == [1] * 5 + [2] * 4 and "kolom praktis" in r["catatan"]
    assert r["langkah"][4]["alasan_ubah"] == "Lewat budget" and r["langkah"][-1]["agent_log_id"]
    assert k.get("/api/rencana/99", headers=admin).status_code == 404 and k.post("/api/rencana", headers=admin).status_code == 405


def test_catatan_perkiraan_selalu_ditempel_sekali(chat):  # noqa: F811
    """Berlaku juga untuk hitungan biasa, walaupun AI menyebut angkanya pasti."""
    r = chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET, pengambilan=None)], jalan(), "Butuhnya pasti segini.")
    assert r.count("bukan angka pasti") == 1 and r.count("kolom praktis") == 1
    r = chat.kirim("dinding bata ringan 10 m2 butuh berapa?", [("hitung_kebutuhan", {"jenis": "dinding_bata_ringan", "luas_m2": 10})],
                   "Sekitar 88 bata.")
    assert r.count("bukan angka pasti") == 1 and "kolom praktis" in r
    r = chat.kirim("plester 10 m2?", [("hitung_kebutuhan", {"jenis": "plester", "luas_m2": 10})], "2 sak semen.")
    assert r.count("bukan angka pasti") == 1 and "kolom praktis" not in r
    assert "bukan angka pasti" not in chat.kirim("makasih", "Sama-sama.")


def test_langkah_lanjut_otomatis(chat):  # noqa: F811
    """Tiga panggilan LLM cukup sampai draf jadi, dan tiap langkah tetap tercatat sendiri."""
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], jalan(), "Ini drafnya.")
    assert len(chat.llm.dilihat) == 3 and status(chat.db) == [(1, j, "selesai") for j in TANPA_BUDGET]
    assert len({r["agent_log_id"] for r in baris(chat.db, "SELECT agent_log_id FROM rencana_langkah")} - {None}) == 1


def test_panggilan_berlebih_tidak_mengulang(chat):  # noqa: F811
    """AI yang tetap memanggil satu per satu tidak membuat draf kedua dan tidak disuruh membuat rencana baru."""
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], [*jalan(), *jalan("hitung_bahan"), *jalan("buat_draf")], "ok")
    assert all("sudah dijalankan" in x["hasil"]["pesan"] for x in log(chat.db)[-2:])
    assert len(baris(chat.db, "SELECT 1 FROM orders")) == 1


def test_galat_di_tengah_tidak_menghapus_langkah_selesai(chat, monkeypatch):  # noqa: F811
    from app.agent import rencana
    from app.galat import Galat

    def rusak(conn, k, r):
        rencana._simpan(conn, r, merek_semen="tidak boleh tersimpan")
        raise Galat("produk_tidak_ada", "Teruskan ke admin.")
    monkeypatch.setitem(rencana.ISI, "cek_stok", rusak)
    chat.kirim("bahan tembok bata merah 20 m2", [buat(TANPA_BUDGET)], jalan(), "Saya teruskan ke admin.")
    assert [s for *_, s in status(chat.db)] == ["selesai", "selesai", "menunggu", "menunggu"]
    assert hasil(chat.db)["error"] == "produk_tidak_ada"
    r = baris(chat.db, "SELECT bahan, merek_semen FROM rencana")[0]
    assert r["bahan"] and r["merek_semen"] is None


def test_hasil_gagal_menyebut_urutan_yang_diterima(chat):  # noqa: F811
    set_stok(chat.db, 2, 3)
    chat.kirim(PESAN, [buat(TANPA_BUDGET)], jalan(), "Stok kurang.")
    pesan = hasil(chat.db)["pesan"]
    assert pesan.endswith("langkah persis: cari_pengganti, buat_draf.")
    chat.kirim("lanjut", [ubah(*pesan.split(": ")[1].rstrip(".").split(", "))], jalan("cari_pengganti"), "Jadi.")
    assert status(chat.db)[-1] == (2, "buat_draf", "selesai")


def test_pesan_lewat_budget_tidak_menyebut_minimum(chat):  # noqa: F811
    chat.kirim(PESAN, [buat(budget=2_050_000)], jalan(), "Lewat budget.")
    assert "termasuk cadangan, bukan batas minimum" in hasil(chat.db)["pesan"]
    assert "Jangan memakai tabel" in chat.llm.dilihat[0]
