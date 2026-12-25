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


def cari(conn, pertanyaan: str, k: int = K) -> list[dict]:
    """Paling banyak k potongan terbaik yang melewati batas. Daftar kosong berarti 'belum tahu'."""
    v = Vector(ai.embed([pertanyaan], "query")[0]).to_text()
    dok = conn.execute("SELECT sumber, entri_id, kategori, judul, isi, status, referensi, "
                       "1 - (embedding <=> %s::vector) AS kemiripan FROM documents ORDER BY id", (v,)).fetchall()
    kata = skor_kata(pertanyaan, [f"{(d['kategori'] or '').replace('_', ' ')} {d['judul']} {d['isi']}" for d in dok])
    p, hasil = pengaturan(), []
    for i in urutkan([d["kemiripan"] for d in dok], kata):
        if lolos(dok[i]["kemiripan"], kata[i], p.rag_batas_kemiripan, p.rag_batas_kata):
            hasil.append(dok[i] | {"skor_kata": kata[i]})
    hasil = hasil[:k]
    return [hasil[i] for i in saring([(d["kemiripan"], d["skor_kata"]) for d in hasil])]
