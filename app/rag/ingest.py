"""Memasukkan isi knowledge/*.json dan knowledge/*.md ke pgvector.

Cara pakai: python -m app.rag.ingest
Aman dijalankan ulang: potongan yang teksnya sama tidak di-embed lagi (metadatanya tetap diperbarui), potongan
yang sudah hilang dari file ikut dihapus.
"""
import hashlib
import json
from dataclasses import dataclass, field
from pathlib import Path

from pgvector import Vector
from psycopg.types.json import Jsonb
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter, ValidationError

from app import ai
from app.config import AKAR, pengaturan
from app.db import transaksi

MAKS_KARAKTER = 1200  # masih di bawah batas 512 token model E5; lebih dari itu ekornya terpotong diam-diam


class Entri(BaseModel):
    """Satu objek di file .json."""
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    id: str = Field(min_length=1)
    kategori: str = Field(min_length=1)
    judul: str = Field(min_length=1)
    teks: str = Field(min_length=1, max_length=MAKS_KARAKTER)
    sumber: list[str]
    status: str = Field(min_length=1)


@dataclass
class Potongan:
    file: str
    judul: str
    isi: str
    entri_id: str | None = None
    kategori: str | None = None
    status: str | None = None
    referensi: list[str] = field(default_factory=list)

    @property
    def teks_embed(self) -> str:
        return "\n".join(filter(None, [self.kategori and self.kategori.replace("_", " "), self.judul, self.isi]))

    @property
    def hash(self) -> str:
        # Nama model ikut di-hash: ganti model berarti semua di-embed ulang. Metadata sengaja tidak ikut.
        return hashlib.sha256(f"{pengaturan().embed_model}\0{self.teks_embed}".encode()).hexdigest()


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


def baca(folder: Path) -> tuple[list[Potongan], list[str]]:
    """Semua potongan tanpa dobel, dan keterangan potongan yang dilewati karena isinya sama.
    JSON dibaca lebih dulu, jadi kalau isinya sama yang disimpan adalah yang punya id dan sumber."""
    semua, id_dipakai = [], {}
    for file in sorted(folder.glob("*.json")):
        try:
            entri = TypeAdapter(list[Entri]).validate_python(json.loads(file.read_text(encoding="utf-8")))
        except (json.JSONDecodeError, ValidationError) as e:
            raise SystemExit(f"{file.name} tidak valid; database tidak diubah.\n{e}") from None
        for e in entri:
            if e.id in id_dipakai:
                raise SystemExit(f"id '{e.id}' dobel ({id_dipakai[e.id]} dan {file.name}); database tidak diubah.")
            id_dipakai[e.id] = file.name
            semua.append(Potongan(file.name, e.judul, e.teks, e.id, e.kategori, e.status, e.sumber))
    for file in sorted(folder.glob("*.md")):
        semua += [Potongan(file.name, j, i) for j, i in potong(file.read_text(encoding="utf-8"))]

    unik, dobel = {}, []
    for p in semua:
        kunci = " ".join(f"{p.judul} {p.isi}".casefold().split())  # beda spasi atau huruf besar tetap dianggap sama
        if kunci in unik:
            dobel.append(f"{p.file} '{p.judul}' sama dengan {unik[kunci].file}")
        else:
            unik[kunci] = p
    return list(unik.values()), dobel


def ingest(folder: Path = AKAR / "knowledge") -> dict:
    potongan, dobel = baca(folder)
    if not potongan:
        raise SystemExit(f"Tidak ada dokumen di {folder}; database tidak diubah.")
    with transaksi() as conn:
        ada = {r["hash"] for r in conn.execute("SELECT hash FROM documents")}
    baru = [p for p in potongan if p.hash not in ada]
    vektor = ai.embed([p.teks_embed for p in baru], "passage") if baru else []
    with transaksi() as conn:
        # Hapus dulu, supaya entri yang teksnya berubah tidak bentrok dengan versi lamanya (entri_id unik).
        hapus = conn.execute("DELETE FROM documents WHERE NOT hash = ANY(%s)", ([p.hash for p in potongan],)).rowcount
        for p, v in zip(baru, vektor, strict=True):
            conn.execute("INSERT INTO documents (sumber, judul, isi, hash, embedding) VALUES (%s,%s,%s,%s,%s::vector) "
                         "ON CONFLICT (hash) DO NOTHING", (p.file, p.judul, p.isi, p.hash, Vector(v).to_text()))
        conn.execute("UPDATE documents SET entri_id=NULL")  # id boleh berpindah antar entri
        for p in potongan:
            conn.execute("UPDATE documents SET sumber=%s, entri_id=%s, kategori=%s, status=%s, referensi=%s WHERE hash=%s",
                         (p.file, p.entri_id, p.kategori, p.status, Jsonb(p.referensi), p.hash))
    return {"baru": len(baru), "tetap": len(potongan) - len(baru), "dihapus": hapus, "dobel_dilewati": dobel}


def paling_mirip(conn, n: int = 5) -> list[dict]:
    """Pasangan potongan paling mirip dari file berbeda, untuk diperiksa manusia. Tidak ada yang dihapus otomatis."""
    return conn.execute(
        "SELECT a.sumber AS file_a, a.judul AS judul_a, b.sumber AS file_b, b.judul AS judul_b, "
        "1 - (a.embedding <=> b.embedding) AS kemiripan FROM documents a JOIN documents b "
        "ON a.id < b.id AND a.sumber <> b.sumber ORDER BY a.embedding <=> b.embedding LIMIT %s", (n,)).fetchall()


if __name__ == "__main__":
    print("Ingest:", ingest())
    with transaksi() as c:
        print("\nPasangan paling mirip antar file (periksa kalau isinya bertentangan):")
        for m in paling_mirip(c):
            print(f"  {m['kemiripan']:.3f}  {m['file_a']} '{m['judul_a']}'  <->  {m['file_b']} '{m['judul_b']}'")
