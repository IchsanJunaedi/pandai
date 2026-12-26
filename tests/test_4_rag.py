import json

import pytest

from app import ai
from app.config import AKAR
from app.rag.cari import cari, skor_kata
from app.rag.ingest import ingest, potong
from tests import tiruan


@pytest.fixture
def rag(db, monkeypatch):
    panggilan = []
    monkeypatch.setattr(ai, "embed", lambda t, awalan: panggilan.append(len(t)) or tiruan.embed(t))
    ingest()
    db.panggilan = panggilan
    return db


def test_ingest_aman_diulang(rag):
    awal = sum(rag.panggilan)
    assert awal >= 50
    assert ingest() == {"baru": 0, "tetap": awal, "dihapus": 0, "dobel_dilewati": []}
    assert sum(rag.panggilan) == awal          # tidak ada embedding yang dibayar dua kali


def test_ingest_mengikuti_perubahan_file(rag, tmp_path):
    f = tmp_path / "a.md"
    f.write_text("# x\n\n## Satu\n\nisi lama\n\n## Dua\n\ntetap\n")
    ingest(tmp_path)
    f.write_text("# x\n\n## Satu\n\nisi baru\n\n## Dua\n\ntetap\n")
    assert ingest(tmp_path) == {"baru": 1, "tetap": 1, "dihapus": 1, "dobel_dilewati": []}
    with rag() as c:
        assert {r["isi"] for r in c.execute("SELECT isi FROM documents")} == {"isi baru", "tetap"}


def test_pencarian_dan_batas_kemiripan(rag):
    with rag() as c:
        assert cari(c, "memasang bata ringan pakai perekat")[0]["judul"] in (
            "Memasang bata ringan", "Perekat Bata Ringan 40 kg (Rekatindo)")
        assert cari(c, "resep rendang sapi padang") == []


def test_judul_dokumen_cocok_dengan_produk(rag):
    with rag() as c:
        yatim = c.execute("SELECT judul FROM documents WHERE sumber='spesifikasi_produk.md' AND judul NOT IN "
                          "(SELECT nama || ' (' || merek || ')' FROM products)").fetchall()
        n = c.execute("SELECT count(DISTINCT judul) n FROM documents WHERE sumber='spesifikasi_produk.md'").fetchone()["n"]
    assert yatim == [] and n == 25


def test_dokumen_ditandai_contoh_dan_tanpa_harga():
    for f in (AKAR / "knowledge").glob("*.md"):
        teks = f.read_text()
        assert "DATA CONTOH" in teks and "Rp" not in teks


def test_bagian_panjang_dipecah():
    potongan = potong("# x\n\n## Judul\n\n" + "\n\n".join(["kata " * 100] * 6))
    assert len(potongan) > 1 and {j for j, _ in potongan} == {"Judul"}


ENTRI = {"id": "x-01", "kategori": "masalah_rumah", "judul": "Tembok rembes", "teks": "Cari sumber airnya dulu.",
         "sumber": ["https://contoh.id/a"], "status": "belum_diverifikasi"}


def tulis(folder, *entri, nama="k.json"):
    (folder / nama).write_text(json.dumps(list(entri)))


def test_json_satu_objek_satu_potongan_dengan_metadata(rag):
    asli = json.loads((AKAR / "knowledge" / "knowledge.json").read_text())
    with rag() as c:
        baris = {r["entri_id"]: r for r in c.execute("SELECT * FROM documents WHERE entri_id IS NOT NULL")}
        md = c.execute("SELECT count(DISTINCT sumber) n FROM documents WHERE entri_id IS NULL").fetchone()["n"]
    assert len(baris) == len(asli) and md == 3
    for e in asli:
        b = baris[e["id"]]
        assert (b["judul"], b["isi"], b["kategori"], b["status"], b["referensi"], b["sumber"]) == (
            e["judul"], e["teks"], e["kategori"], e["status"], e["sumber"], "knowledge.json")


def test_yang_diembed_kategori_judul_teks(db, tmp_path, monkeypatch):
    dilihat = []
    monkeypatch.setattr(ai, "embed", lambda t, awalan: dilihat.append((t, awalan)) or tiruan.embed(t))
    tulis(tmp_path, ENTRI)
    ingest(tmp_path)
    assert dilihat == [(["masalah rumah\nTembok rembes\nCari sumber airnya dulu."], "passage")]


def test_status_berubah_tanpa_embed_ulang(rag, tmp_path):
    tulis(tmp_path, ENTRI)
    ingest(tmp_path)
    sebelum = len(rag.panggilan)
    tulis(tmp_path, ENTRI | {"status": "terverifikasi", "sumber": []})
    assert ingest(tmp_path)["baru"] == 0 and len(rag.panggilan) == sebelum
    with rag() as c:
        assert c.execute("SELECT status, referensi FROM documents").fetchall() == [
            {"status": "terverifikasi", "referensi": []}]


def test_teks_berubah_dengan_id_sama(rag, tmp_path):
    tulis(tmp_path, ENTRI)
    ingest(tmp_path)
    tulis(tmp_path, ENTRI | {"teks": "Isi baru."})
    assert ingest(tmp_path) == {"baru": 1, "tetap": 0, "dihapus": 1, "dobel_dilewati": []}


def test_isi_sama_di_json_dan_md_disimpan_sekali(rag, tmp_path):
    tulis(tmp_path, ENTRI)
    (tmp_path / "a.md").write_text("# x\n\n## tembok  REMBES\n\nCari sumber\nairnya dulu.\n")
    hasil = ingest(tmp_path)
    assert hasil["baru"] == 1 and len(hasil["dobel_dilewati"]) == 1
    with rag() as c:
        assert [r["entri_id"] for r in c.execute("SELECT entri_id FROM documents")] == ["x-01"]


@pytest.mark.parametrize("entri", [
    [ENTRI, ENTRI | {"teks": "lain"}],            # id dobel
    [{k: v for k, v in ENTRI.items() if k != "teks"}],
    [ENTRI | {"teks": "a" * 1201}],               # akan terpotong diam-diam oleh model
])
def test_json_salah_tidak_mengubah_database(rag, tmp_path, entri):
    tulis(tmp_path, *entri)
    with pytest.raises(SystemExit):
        ingest(tmp_path)
    with rag() as c:
        assert c.execute("SELECT count(*) n FROM documents").fetchone()["n"] >= 50


def test_bm25_mengutamakan_kata_langka_dan_mengabaikan_kata_umum():
    dok = ["pipa AW air bersih", "pipa D air buangan", "ada di toko"]
    aw = skor_kata("pipa AW", dok)
    assert aw[0] > aw[1] > aw[2] == 0
    assert skor_kata("ada apa saja di", dok) == [0, 0, 0]


def test_status_sampai_ke_llm(rag):
    from datetime import datetime

    from app.agent import tools
    with rag() as c:
        h = tools.cari_produk(c, tools.Konteks(1, "", datetime.now()), tools.CariProduk(pertanyaan="besi banci"))
    assert {"Besi beton": "belum_diverifikasi"}.items() <= {d["judul"]: d.get("status") for d in h["dokumen"]}.items()


def test_label_set_uji_masih_sah(rag):
    """Kunci jawaban di evaluasi/ harus tetap ada di produk dan knowledge/."""
    with rag() as c:
        produk = {r["id"] for r in c.execute("SELECT id FROM products")}
        kunci = {r["k"] for r in c.execute("SELECT coalesce(entri_id, judul) k FROM documents")}
    tanya = json.loads((AKAR / "evaluasi" / "pertanyaan_rag.json").read_text())
    typo = json.loads((AKAR / "evaluasi" / "pertanyaan_typo.json").read_text())
    assert {j for x in tanya + [t for t in typo if t["untuk"] == "rag"] for j in x["jawaban"]} <= kunci
    assert {j for x in typo if x["untuk"] in ("produk", "pesanan") for j in x["jawaban"]} <= produk


def test_meteran_berhenti_sebelum_jatah_habis():
    from types import SimpleNamespace

    from scripts.nilai_typo import CADANGAN, JatahHabis, Meteran
    m = Meteran(lambda **k: SimpleNamespace(usage=SimpleNamespace(prompt_tokens=3000, completion_tokens=100)),
                CADANGAN + 3100)
    m(), m()
    with pytest.raises(JatahHabis):
        m()
    assert m.masuk + m.keluar == 6200 <= m.maks


def test_dokumen_lemah_tidak_dikirim():
    from app.rag.cari import saring
    assert saring([]) == []
    assert saring([(0.90, 10.0), (0.89, 1.0), (0.86, 5.0), (0.86, 1.0)]) == [0, 1, 2]   # lemah di kedua ukuran = dibuang
    assert saring([(0.84, 0.0), (0.80, 0.0)]) == [0]
    assert saring([(0.80, 1.0), (0.90, 10.0)]) == [0, 1]                                # peringkat pertama selalu ikut


def test_daftar_bangunan_punya_jatah_sendiri():
    """Daftar barang bangunan tidak boleh menggeser dokumen umum, dan tidak ikut kalau jauh kalah mirip."""
    from app.rag.cari import BANGUN, nilai, pilih
    teks = [f"semen jenis {i}" for i in range(7)] + ["semen pondasi", "semen pagar", "semen atap", "semen dak"]
    kategori = ["material"] * 7 + [BANGUN] * 4
    mirip = [0.90] * 7 + [0.95, 0.94, 0.93, 0.92]
    kata, urut = nilai("semen", mirip, teks, kategori)
    assert pilih(mirip, kata, urut, kategori, (0.8, 99)) == [0, 1, 2, 3, 4, 5, 7, 8, 9]
    assert pilih(mirip[:7] + [0.85] * 4, kata, urut, kategori, (0.8, 99)) == [0, 1, 2, 3, 4, 5]
