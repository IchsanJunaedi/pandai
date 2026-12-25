import pytest

from app import ai
from app.config import AKAR
from app.rag.cari import cari
from app.rag.ingest import ingest, potong
from tests import tiruan


@pytest.fixture
def rag(db, monkeypatch):
    panggilan = []
    monkeypatch.setattr(ai, "embed", lambda t: panggilan.append(len(t)) or tiruan.embed(t))
    ingest()
    db.panggilan = panggilan
    return db


def test_ingest_aman_diulang(rag):
    awal = sum(rag.panggilan)
    assert awal >= 38
    assert ingest() == {"baru": 0, "tetap": awal, "dihapus": 0}
    assert sum(rag.panggilan) == awal          # tidak ada embedding yang dibayar dua kali


def test_ingest_mengikuti_perubahan_file(rag, tmp_path):
    f = tmp_path / "a.md"
    f.write_text("# x\n\n## Satu\n\nisi lama\n\n## Dua\n\ntetap\n")
    ingest(tmp_path)
    f.write_text("# x\n\n## Satu\n\nisi baru\n\n## Dua\n\ntetap\n")
    assert ingest(tmp_path) == {"baru": 1, "tetap": 1, "dihapus": 1}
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
