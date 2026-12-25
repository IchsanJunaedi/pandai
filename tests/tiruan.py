"""Pengganti model AI untuk tes dan demo tanpa kunci API. BUKAN untuk dipakai aplikasi.

embed(): menghitung kata, bukan memahami makna. Cukup untuk menguji alur, tidak untuk menilai mutu RAG.
"""
import hashlib
import math
import re

from app.ai import DIMENSI

ABAIKAN = {"dan", "yang", "untuk", "di", "ke", "dari", "apa", "ada", "atau", "per", "kg", "tidak", "dengan", "saya",
           "bisa", "sekitar", "berapa", "itu", "ini"}


def embed(teks: list[str], awalan: str = "") -> list[list[float]]:
    hasil = []
    for t in teks:
        v = [0.0] * DIMENSI
        for kata in set(re.findall(r"[a-z0-9]+", t.lower())) - ABAIKAN:
            h = hashlib.md5(kata.encode()).digest()
            for i in range(0, 16, 4):  # 4 posisi bertanda per kata, supaya dua kata yang kebetulan bertabrakan tetap beda
                n = int.from_bytes(h[i:i + 4], "big")
                v[n % DIMENSI] += 1 if n >> 31 else -1
        panjang = math.sqrt(sum(x * x for x in v))
        hasil.append([x / panjang for x in v] if panjang else [1.0] + [0.0] * (DIMENSI - 1))
    return hasil


class LLM:
    """LLM yang mengikuti naskah. Tiap langkah: teks balasan, atau daftar (nama_tool, argumen).
    Langkah boleh berupa fungsi(pesan) kalau perlu melihat hasil tool sebelumnya."""

    def __init__(self, *naskah):
        self.naskah, self.dilihat = list(naskah), []

    def __call__(self, pesan, tools):
        import json
        self.dilihat.append(json.dumps(pesan, ensure_ascii=False))
        langkah = self.naskah.pop(0)
        if isinstance(langkah, Exception):
            raise langkah
        if callable(langkah):
            langkah = langkah(pesan)
        if isinstance(langkah, str):
            return {"isi": langkah, "tool_calls": []}
        return {"isi": "", "tool_calls": [
            {"id": f"t{i}", "nama": n, "argumen": a if isinstance(a, str) else json.dumps(a)}
            for i, (n, a) in enumerate(langkah)]}
