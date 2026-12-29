"""Mutu jawaban AI: persetujuan yang salah ketik atau berbahasa Sunda, angka yang dihitung sistem, janji yang ditepati,
pesan beruntun, dan batas pemakaian."""
import json

import pytest

from app import ai, info_toko
from app.agent import kebutuhan, loop, penjaga, prompt, tools
from app.config import aturan_toko
from app.delivery import estimasi
from app.whatsapp import masuk
from tests import bantu as b
from tests import tiruan
from tests.test_5_agen import DRAF, NOMOR, chat, log  # noqa: F401


def notif(db, jenis):
    with db() as c:
        return [r["isi"] for r in c.execute("SELECT isi FROM notifications WHERE jenis=%s ORDER BY id", (jenis,))]


def beruntun(chat, monkeypatch, *pesan, naskah):  # noqa: F811
    monkeypatch.setattr(masuk, "JEDA_GABUNG_DETIK", 3)
    llm = tiruan.LLM(*naskah)
    monkeypatch.setattr(ai, "chat", llm)
    for isi in pesan:
        cid, _ = masuk.simpan(masuk.PesanMasuk(NOMOR, isi))
    masuk.proses(cid, tunggu=True)
    return llm


# --- Persetujuan ---

@pytest.mark.parametrize("teks", ["stuju", "styju", "setujuh", "okee setujuu", "muhun satuju", "enya", "heeh atuh", "mangga kang", "yoi", "y",
                                  "iya bener lanjut", "gas pak 👍", "nggih pak", "setuju makasih ya", "SETUJU #7"])
def test_persetujuan_sehari_hari_dikenali(teks):
    assert penjaga.menyetujui(teks, 7, False)


@pytest.mark.parametrize("teks", ["setau saya", "teu satuju", "teu jadi", "ga jadi", "moal", "ulah", "tujuh", "setengah", "satu", "can satuju",
                                  "belum setuju", "setuju tapi 5 sak", "setuju #9", "oke?", "ntar dulu", "ya batalkan", "btl"])
def test_bukan_persetujuan(teks):
    assert not penjaga.menyetujui(teks, 7, False)


def test_pembatalan_sehari_hari():
    for teks in ("enya batal", "batalkeun kang", "iya batalin aja"):
        assert penjaga.membatalkan(teks, 7, False), teks
    for teks in ("muhun", "ga jadi batal", "teu jadi batal", "btl", "bata"):
        assert not penjaga.membatalkan(teks, 7, False), teks


def test_pesan_sunda_mengonfirmasi_order(chat):  # noqa: F811
    chat.kirim("pesan", [DRAF], "Ini drafnya.")
    chat.kirim("muhun satuju", [("konfirmasi_order", {"order_id": 1})], "Diteruskan.")
    assert b.status(chat.db, 1) == "menunggu_admin"


def test_arti_bilangan_sunda():
    assert prompt.arti_angka("bd msr salapan sak") == "salapan = 9"
    assert prompt.arti_angka("kawat sakilo satengah") == "sakilo satengah = 1,5 kilo"
    assert prompt.arti_angka("sakubik stengah nya") == "sakubik stengah = 1,5 kubik"
    assert prompt.arti_angka("semen 10 sak, sekilo berapa") == ""


# --- Angka dihitung sistem ---

def test_selisih_dan_patungan_dihitung_sistem(chat):  # noqa: F811
    chat.kirim("ganti batukokoh hemat berapa?", [("bandingkan_biaya", {"pilihan": [
        {"items": [{"product_id": 1, "jumlah": 7}]}, {"items": [{"product_id": 2, "jumlah": 7}]}]})], "Hemat Rp28.000.")
    h = log(chat.db)[-1]["hasil"]["pilihan"]
    assert [p["total"] for p in h] == ["Rp476.000", "Rp448.000"]
    assert [p["lebih_mahal_dari_yang_termurah"] for p in h] == ["Rp28.000", "Rp0"]
    chat.kirim("patungan bertiga", [("cek_stok_harga", {"items": [{"product_id": 1, "jumlah": 1}], "dibagi_orang": 3})], "Per orang Rp22.667.")
    assert log(chat.db)[-1]["hasil"]["per_orang"] == "Rp22.667 untuk 3 orang"      # dibulatkan ke atas, jadi uangnya tidak kurang


def test_rumus_cor_batako_paving():
    def jumlah(jenis, **ukuran):
        return [x["jumlah"] for x in kebutuhan.hitung(jenis, ukuran)["bahan"]]
    assert jumlah("cor_beton", luas_m2=20, tebal_cm=10) == [16, 1.05, 1.63]          # 2 m3 x 371 kg x 1,05 / 50 = 15,6 sak
    assert jumlah("dinding_batako", luas_m2=10) == [132, 3, 0.41] and jumlah("paving", luas_m2=25) == [1191, 1.32]
    assert jumlah("keramik_dinding", luas_m2=14) == [16]


def test_jenis_di_tool_sama_dengan_config():
    pilihan = tools.HitungKebutuhan.model_json_schema()["properties"]["jenis"]["enum"]
    assert set(pilihan) == set(aturan_toko()["kebutuhan"])


# --- Isi balasan tidak hilang ---

def test_teks_di_samping_tool_tidak_dianggap_terkirim(chat, monkeypatch):  # noqa: F811
    dilihat = []

    def llm(pesan, _):
        dilihat.append(json.dumps(pesan))
        if len(dilihat) == 1:
            return {"isi": "Harga toko RAHASIA-SAMPING", "tool_calls": [
                {"id": "t", "nama": "teruskan_ke_admin", "argumen": '{"alasan": "minta kurang"}'}]}
        return {"isi": "Sudah diteruskan.", "tool_calls": []}
    monkeypatch.setattr(ai, "chat", llm)
    b.customer(chat.db, NOMOR)
    masuk.proses(masuk.simpan(masuk.PesanMasuk(NOMOR, "kurangin dong"))[0])
    assert "RAHASIA-SAMPING" not in dilihat[1]


def test_teguran_dikirim_sebagai_pesan_terakhir_bukan_system(chat, monkeypatch):  # noqa: F811
    peran = []

    def llm(pesan, _):
        peran.append((pesan[-1]["role"], pesan[-1]["content"]))
        return {"isi": "Harganya Rp1.234." if len(peran) == 1 else "Harganya belum tahu.", "tool_calls": []}
    monkeypatch.setattr(ai, "chat", llm)
    masuk.proses(masuk.simpan(masuk.PesanMasuk(NOMOR, "semen berapa?"))[0])
    assert peran[1][0] == "user" and "Rp1.234" in peran[1][1] and "semen berapa?" in peran[1][1]


def test_rp_tanpa_angka_ditulis_ulang(chat):  # noqa: F811
    r = chat.kirim("semen berapa?", "Garudaku 50 kg (Rp - cek dulu)", "Sebentar, dicek ya.")
    assert "Rp -" not in r and "Sebentar" in r


# --- Janji meneruskan ke admin ---

def test_janji_meneruskan_ditepati_sistem(chat):  # noqa: F811
    chat.kirim("patokannya deket apa?", "Patokannya saya belum tahu, nanti saya tanyakan ke admin ya.")
    assert len(notif(chat.db, "diteruskan")) == 1 and "patokannya deket apa?" in notif(chat.db, "diteruskan")[0]
    chat.kirim("oke", "Sudah saya teruskan ke admin, mohon ditunggu.")                 # merujuk yang tadi, tidak dobel
    assert len(notif(chat.db, "diteruskan")) == 1


@pytest.mark.parametrize("balasan", ["Mau saya teruskan ke admin?", "Kalau mau, saya teruskan ke admin ya.", "Admin yang memutuskan.",
                                     "Balas SETUJU ya.\n- Langsung saya teruskan ke admin."])
def test_tawaran_bukan_janji(chat, balasan):  # noqa: F811
    chat.kirim("halo", balasan)
    assert notif(chat.db, "diteruskan") == []


# --- Lebih sedikit putaran AI ---

def test_pencarian_langsung_memuat_harga_dan_stok(chat):  # noqa: F811
    chat.kirim("semen garudaku?", [("cari_produk", {"pertanyaan": "semen Garudaku 50 kg"})], "Rp68.000 per sak.")
    p = next(x for x in log(chat.db)[0]["hasil"]["produk"] if x["product_id"] == 1)
    assert (p["harga"], p["tersedia"]) == ("Rp68.000", "200")


def test_barang_yang_baru_dibahas_diingat_dengan_harga_terkini(chat):  # noqa: F811
    chat.kirim("semen garudaku?", [("cari_produk", {"pertanyaan": "semen Garudaku 50 kg"})], "Rp68.000 per sak.")
    with chat.db() as c:
        c.execute("UPDATE products SET harga=70000 WHERE id=1")
    chat.kirim("jadi berapa?", "Sekarang Rp70.000 per sak.")                          # tanpa tool, dan tidak ditegur
    assert "baru dibahas" in chat.llm.dilihat[0] and "Rp70.000" in chat.llm.dilihat[0] and len(chat.llm.dilihat) == 1


def test_pesan_beruntun_dijawab_sekali(chat, monkeypatch):  # noqa: F811
    llm = beruntun(chat, monkeypatch, "semen garudaku", "yang 50kg", "10 sak", naskah=["Siap."])
    assert len(llm.dilihat) == 1 and "semen garudaku\\nyang 50kg\\n10 sak" in llm.dilihat[0]
    assert llm.dilihat[0].count("yang 50kg") == 1                                     # tidak dobel dengan riwayat
    with chat.db() as c:
        assert {r["status_proses"] for r in c.execute("SELECT status_proses FROM chat_messages WHERE arah='masuk'")} == {"selesai"}


def test_setuju_tidak_digabung_dengan_pesan_lain(chat, monkeypatch):  # noqa: F811
    chat.kirim("pesan", [DRAF], "Ini drafnya.")
    beruntun(chat, monkeypatch, "setuju", "makasih ya", "jam berapa diambil?",
             naskah=[[("konfirmasi_order", {"order_id": 1})], "Diteruskan.", "Sama-sama."])
    assert b.status(chat.db, 1) == "menunggu_admin"


def test_menunggu_lanjutan_pesan_sebelum_menjawab(chat, monkeypatch):  # noqa: F811
    monkeypatch.setattr(masuk, "JEDA_GABUNG_DETIK", 0.4)
    llm = tiruan.LLM("Siap.")
    monkeypatch.setattr(ai, "chat", llm)
    tidur, asli = [], masuk.time.sleep

    def sleep(d):
        asli(d)
        if not tidur:
            masuk.simpan(masuk.PesanMasuk(NOMOR, "10 sak"))                           # datang saat AI masih menunggu
        tidur.append(d)
    monkeypatch.setattr(masuk.time, "sleep", sleep)
    masuk.proses(masuk.simpan(masuk.PesanMasuk(NOMOR, "semen garudaku"))[0])
    assert len(llm.dilihat) == 1 and "semen garudaku\\n10 sak" in llm.dilihat[0] and len(tidur) >= 2


# --- Batas pemakaian ---

def test_batas_harian_per_nomor(chat, monkeypatch):  # noqa: F811
    monkeypatch.setitem(aturan_toko()["batas_ai"], "per_nomor_sehari", 2)
    assert "satu" in chat.kirim("a", "satu") and "dua" in chat.kirim("b", "dua")
    assert "dibalas langsung oleh admin" in chat.kirim("c")
    assert chat.kirim("d") == "" and chat.llm.dilihat == []                          # AI tidak dipanggil, customer cukup diberi tahu sekali
    assert len(notif(chat.db, "diteruskan")) == 1 and NOMOR in notif(chat.db, "diteruskan")[0]
    with chat.db() as c:
        c.execute("UPDATE chat_messages SET created_at = created_at - interval '1 day'")
    assert "pagi" in chat.kirim("e", "Selamat pagi.")


def test_satu_nomor_tidak_menghabiskan_jatah_toko(chat, monkeypatch):  # noqa: F811
    monkeypatch.setitem(aturan_toko()["batas_ai"], "per_nomor_sehari", 3)
    monkeypatch.setitem(aturan_toko()["batas_ai"], "seluruh_toko_sehari", 5)
    with chat.db() as c:
        iseng = b.customer(chat.db, "6289999999999")
        c.execute("INSERT INTO chat_messages (customer_id, arah, isi, status_proses) SELECT %s,'masuk','spam','selesai' FROM generate_series(1,50)", (iseng,))
    assert "Halo" in chat.kirim("a", "Halo.") and "Halo" in chat.kirim("b", "Halo.")
    assert "dibalas langsung oleh admin" in chat.kirim("c")                           # 3 (dibatasi) + 3 > 5


# --- Desa ---

@pytest.mark.parametrize("alamat, isi", [
    ("Desa Lewimekar, Kecamatan Leuwiliang", "Yang mirip: Leuwimekar"), ("Desa Wakanda, Kecamatan Leuwiliang", "tidak ada di daftar desa"),
    ("Desa Sibanteng, Kecamatan Leuwiliang", "adanya di Kecamatan Leuwisadeng"), ("Kp. Baru, Desa Cibeber, Kecamatan Leuwiliang", None),
    ("ds karehkel kec leuwiliang", None), ("Jl. Melati 5", None), ("Desa Kalong, Kec. Leuwisadeng, Kab. Bogor", None)])
def test_desa_yang_meragukan(alamat, isi):
    r = estimasi.desa_meragukan(alamat)
    assert r is None if isi is None else isi in r


def test_ai_tahu_barang_merek_dan_desa(db):
    with db() as c:
        info_toko.ubah(c, b.ADMIN, {**dict.fromkeys(info_toko.ISIAN), "wilayah_antar": "Kecamatan Leuwiliang dan Leuwisadeng"})
        teks = info_toko.untuk_ai(c)
    assert "Garudaku" in teks and "tandon" in teks and "Karehkel" in teks and "Sibanteng" in teks
    assert "Cibeber II" not in teks and "Cemplang" not in teks


# --- Memudahkan admin dan pelanggan ---

def test_notifikasi_admin_menyebut_pelanggannya(chat, monkeypatch):  # noqa: F811
    from app.config import pengaturan
    monkeypatch.setattr(pengaturan(), "frontend_origin", "http://localhost:3000, https://toko.example/")
    masuk.simpan(masuk.PesanMasuk(NOMOR, "", nama="  Budi\n Santoso "))
    chat.kirim("kurangin dong", [("teruskan_ke_admin", {"alasan": "Minta kurang"})], "Diteruskan.")
    isi = notif(chat.db, "diteruskan")[0]
    assert f"Pelanggan: Budi Santoso, +{NOMOR}" in isi and "https://toko.example/admin/chat?pelanggan=" in isi
    chat.kirim("pesan", [DRAF], "Ini drafnya.")
    chat.kirim("setuju", [("konfirmasi_order", {"order_id": 1})], "Diteruskan.")
    assert "https://toko.example/admin/transaksi/1" in notif(chat.db, "order_baru")[0]


def test_nama_dari_admin_tidak_ditimpa_whatsapp(db):
    b.customer(db, NOMOR)
    with db() as c:
        c.execute("UPDATE customers SET nama='Pak Budi Tukang' WHERE nomor_wa=%s", (NOMOR,))
    masuk.simpan(masuk.PesanMasuk(NOMOR, "halo", nama="~budi~"))
    with db() as c:
        assert c.execute("SELECT nama FROM customers WHERE nomor_wa=%s", (NOMOR,)).fetchone()["nama"] == "Pak Budi Tukang"


def test_nomor_admin_tidak_ditempel_di_tiap_balasan(chat):  # noqa: F811
    assert "bicara langsung dengan admin" in chat.kirim("halo", "Halo.") and "bicara langsung dengan admin" not in chat.kirim("ada semen?", "Ada.")
    with chat.db() as c:
        c.execute("UPDATE notifications SET created_at = created_at - interval '25 hours'")
    assert "bicara langsung dengan admin" in chat.kirim("halo lagi", "Halo.")


def test_batal_dikabari_sekali(chat):  # noqa: F811
    chat.kirim("pesan", [DRAF], "Ini drafnya.")
    chat.kirim("batal", [("batalkan_order", {"order_id": 1})], "Yakin?")
    r = chat.kirim("batal", [("batalkan_order", {"order_id": 1})], "Order #1 sudah dibatalkan.")
    assert r.count("dibatalkan") == 1 and b.status(chat.db, 1) == "batal"


@pytest.mark.parametrize("asal, jadi", [
    ("Sudah dicatat — nanti dikabari.", "Sudah dicatat, nanti dikabari."),
    ("Cat Interior 5 kg (Warnaria) – Rp135.000", "Cat Interior 5 kg (Warnaria), Rp135.000"),
    ("Kira-kira 10 – 12 sak, buka 07.00–16.00", "Kira-kira 10 – 12 sak, buka 07.00–16.00"),
    ("- Semen\n- Pasir", "- Semen\n- Pasir"),
])
def test_tanda_pisah_panjang_dibuang(asal, jadi):
    assert loop._STRIP.sub(", ", asal) == jadi


def test_pesan_ke_pelanggan_memakai_bahasa_sehari_hari(chat):  # noqa: F811
    r = chat.kirim("pesan", [DRAF], "Siap Kak, ini pesanannya.")
    assert "Pesanan #1" in r and r.count("SETUJU") == 1
    chat.kirim("setuju", [("konfirmasi_order", {"order_id": 1})], "Sudah masuk ke admin.")
    from app.orders import service as order
    with chat.db() as c:
        order.setujui(c, b.ADMIN, 1, 0 if b.status(chat.db, 1) and c.execute(
            "SELECT pengambilan FROM orders WHERE id=1").fetchone()["pengambilan"] == "antar" else None)
        semua = " ".join(x["isi"] for x in c.execute("SELECT isi FROM notifications WHERE tujuan=%s", (NOMOR,)))
    for kaku in ("Anda", "Mohon", "Order #", "draf", "sistem"):
        assert kaku not in semua, kaku
