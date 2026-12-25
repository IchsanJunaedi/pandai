"""Pencarian gabungan: kemiripan makna (vektor) dan kecocokan kata (BM25).

Vektor menangkap parafrase, BM25 menangkap istilah persis seperti 'K-225' atau 'opc'. Dokumennya sedikit, jadi
semuanya dinilai langsung tanpa indeks. Angka batasnya dihitung oleh scripts/nilai_rag.py, bukan ditebak.
"""
import math
import re
from collections import Counter

from pgvector import Vector

from app import ai
from app.config import pengaturan

K = 5
BANGUN, K_BANGUN, SELISIH_BANGUN = "kebutuhan_bangun", 2, 0.01  # lihat pilih(); angkanya dari bagian kalibrasi
K1, B = 1.2, 0.75  # nilai baku BM25
SELISIH_MIRIP, RASIO_KATA = 0.015, 0.4  # dipilih dari bagian kalibrasi evaluasi/pertanyaan_rag.json, lihat saring()
RRF = 60           # nilai baku reciprocal rank fusion
# Kata tanya dan kata sambung. Di kumpulan kecil kata ini bisa tampak langka, lalu "ada wifi di toko?" dianggap cocok.
UMUM = set("""ada apa apaan apakah aja atau berapa bisa buat cara dan dari dengan di dimana dong ga gak gimana bagaimana ini itu
jadi juga kak kalau kalo ke kok mana mau min nggak nya oleh pada saja sama saya sih siapa tidak tolong untuk ya yang""".split())


def _kata(teks: str) -> list[str]:
    return [w for w in re.findall(r"[a-z0-9]+", teks.lower()) if w not in UMUM]


def skor_kata(pertanyaan: str, dokumen: list[str]) -> list[float]:
    """BM25: kata yang jarang muncul di seluruh dokumen bernilai lebih besar."""
    isi = [Counter(_kata(d)) for d in dokumen]
    panjang = [sum(c.values()) for c in isi]
    rata, n = sum(panjang) / max(len(isi), 1) or 1, len(isi)
    skor = [0.0] * n
    for w in set(_kata(pertanyaan)):
        punya = sum(w in c for c in isi)
        idf = math.log(1 + (n - punya + 0.5) / (punya + 0.5))
        for i, c in enumerate(isi):
            if c[w]:
                skor[i] += idf * c[w] * (K1 + 1) / (c[w] + K1 * (1 - B + B * panjang[i] / rata))
    return skor


def urutkan(kemiripan: list[float], kata: list[float]) -> list[int]:
    """Indeks dokumen dari yang terbaik. Yang digabung peringkatnya, karena skala kedua skor berbeda."""
    n = range(len(kemiripan))
    nilai = [0.0] * len(kemiripan)
    for pos, i in enumerate(sorted(n, key=lambda i: -kemiripan[i]), 1):
        nilai[i] += 1 / (RRF + pos)
    for pos, i in enumerate(sorted((i for i in n if kata[i] > 0), key=lambda i: -kata[i]), 1):
        nilai[i] += 1 / (RRF + pos)
    return sorted(n, key=lambda i: -nilai[i])


def lolos(kemiripan: float, kata: float, batas_kemiripan: float, batas_kata: float) -> bool:
    """Cukup salah satu: maknanya sangat mirip, atau kata pentingnya cocok."""
    return kemiripan >= batas_kemiripan or kata >= batas_kata


def saring(skor: list[tuple[float, float]]) -> list[int]:
    """Dari (kemiripan, skor kata) dokumen terpilih, indeks yang dikirim ke LLM. Yang jauh di bawah skor terbaik pada
    KEDUA ukuran dibuang, karena hanya menambah token. Peringkat pertama selalu dikirim."""
    if not skor:
        return []
    mirip, kata = max(m for m, _ in skor), max(w for _, w in skor)
    return [i for i, (m, w) in enumerate(skor)
            if i == 0 or m >= mirip - SELISIH_MIRIP or (kata > 0 and w >= RASIO_KATA * kata)]


def nilai(pertanyaan: str, kemiripan: list[float], teks: list[str], kategori: list[str | None]) -> tuple[list[float], list[int]]:
    """Skor kata dan urutan terbaik. Daftar barang bangunan dinilai terpisah: isinya menyebut hampir semua material,
    jadi kalau dicampur ia menggeser dokumen lain yang lebih tepat."""
    kata, urut = [0.0] * len(teks), []
    for bangun in (False, True):
        kelompok = [i for i, x in enumerate(kategori) if (x == BANGUN) == bangun]
        skor = skor_kata(pertanyaan, [teks[i] for i in kelompok])
        for i, w in zip(kelompok, skor):
            kata[i] = w
        urut += [kelompok[n] for n in urutkan([kemiripan[i] for i in kelompok], skor)]
    return kata, urut


def pilih(kemiripan: list[float], kata: list[float], urut: list[int], kategori: list[str | None],
          batas: tuple[float, float], k: int = K) -> list[int]:
    """Indeks dokumen yang dikirim ke LLM: paling banyak k dokumen umum, ditambah K_BANGUN daftar barang bangunan yang
    kemiripannya tidak kalah dari dokumen umum terbaik."""
    cocok = [i for i in urut if lolos(kemiripan[i], kata[i], *batas)]
    umum = [i for i in cocok if kategori[i] != BANGUN][:k]
    umum = [umum[n] for n in saring([(kemiripan[i], kata[i]) for i in umum])]
    terbaik = max((kemiripan[i] for i in umum), default=0)
    bangun = [i for i in cocok if kategori[i] == BANGUN][:K_BANGUN]
    return umum + [i for i in bangun if kemiripan[i] >= terbaik - SELISIH_BANGUN]


def cari(conn, pertanyaan: str, k: int = K) -> list[dict]:
    """Potongan terbaik yang melewati batas. Daftar kosong berarti 'belum tahu'."""
    v = Vector(ai.embed([pertanyaan], "query")[0]).to_text()
    dok = conn.execute("SELECT sumber, entri_id, kategori, judul, isi, status, referensi, "
                       "1 - (embedding <=> %s::vector) AS kemiripan FROM documents ORDER BY id", (v,)).fetchall()
    mirip, kategori = [d["kemiripan"] for d in dok], [d["kategori"] for d in dok]
    kata, urut = nilai(pertanyaan, mirip, [f"{(d['kategori'] or '').replace('_', ' ')} {d['judul']} {d['isi']}" for d in dok], kategori)
    p = pengaturan()
    return [dok[i] | {"skor_kata": kata[i]}
            for i in pilih(mirip, kata, urut, kategori, (p.rag_batas_kemiripan, p.rag_batas_kata), k)]
