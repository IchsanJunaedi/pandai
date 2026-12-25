from pgvector import Vector

from app import ai
from app.config import pengaturan


def cari(conn, pertanyaan: str, k: int = 5) -> list[dict]:
    """Top-k potongan termirip di atas batas kemiripan. Daftar kosong berarti 'belum tahu'.
    Dokumennya sedikit, jadi pencarian eksak tanpa indeks sudah cukup cepat."""
    v = Vector(ai.embed([pertanyaan])[0]).to_text()
    return conn.execute(
        "SELECT * FROM (SELECT sumber, judul, isi, 1 - (embedding <=> %s::vector) AS kemiripan FROM documents) q "
        "WHERE kemiripan >= %s ORDER BY kemiripan DESC LIMIT %s",
        (v, pengaturan().rag_batas_kemiripan, k)).fetchall()
