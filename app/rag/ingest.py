"""Memasukkan isi knowledge/*.md ke pgvector.

Cara pakai: python -m app.rag.ingest
Aman dijalankan ulang: potongan yang hash-nya sama tidak di-embed lagi, potongan yang sudah
hilang dari file ikut dihapus.
"""
import hashlib
from pathlib import Path

from pgvector import Vector

from app import ai
from app.config import AKAR, pengaturan
from app.db import transaksi

MAKS_KARAKTER = 1200


def potong(teks: str) -> list[tuple[str, str]]:
    """Satu potongan per judul '## '. Bagian yang panjang dipecah per paragraf."""
    hasil = []
    for bagian in teks.split("\n## ")[1:]:  # bagian sebelum judul pertama hanya keterangan file
        judul, _, isi = bagian.partition("\n")
        kumpul = ""
        for par in filter(None, (p.strip() for p in isi.split("\n\n"))):
            if kumpul and len(kumpul) + len(par) > MAKS_KARAKTER:
                hasil.append((judul.strip(), kumpul))
                kumpul = ""
            kumpul = f"{kumpul}\n\n{par}".strip()
        if kumpul:
            hasil.append((judul.strip(), kumpul))
    return hasil


def ingest(folder: Path = AKAR / "knowledge") -> dict:
    potongan = {}
    for file in sorted(folder.glob("*.md")):
        for judul, isi in potong(file.read_text(encoding="utf-8")):
            # Nama model ikut di-hash: ganti model berarti semua di-embed ulang.
            h = hashlib.sha256("\0".join([pengaturan().embed_model, file.name, judul, isi]).encode()).hexdigest()
            potongan[h] = (file.name, judul, isi)
    if not potongan:
        raise SystemExit(f"Tidak ada dokumen di {folder}; database tidak diubah.")
    with transaksi() as conn:
        ada = {r["hash"] for r in conn.execute("SELECT hash FROM documents")}
    baru = [h for h in potongan if h not in ada]
    vektor = ai.embed([f"{potongan[h][1]}\n{potongan[h][2]}" for h in baru]) if baru else []
    with transaksi() as conn:
        for h, v in zip(baru, vektor, strict=True):
            conn.execute("INSERT INTO documents (sumber, judul, isi, hash, embedding) VALUES (%s,%s,%s,%s,%s::vector) "
                         "ON CONFLICT (hash) DO NOTHING", (*potongan[h], h, Vector(v).to_text()))
        hapus = conn.execute("DELETE FROM documents WHERE NOT hash = ANY(%s)", (list(potongan),)).rowcount
    return {"baru": len(baru), "tetap": len(potongan) - len(baru), "dihapus": hapus}


if __name__ == "__main__":
    print("Ingest:", ingest())
