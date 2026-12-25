"""Mengukur ketahanan agen terhadap typo, singkatan, dan campur bahasa, memakai LLM asli (memakai token!).

  python -m scripts.nilai_typo                        kalimat bagian 'akhir', sekali per kalimat
  python -m scripts.nilai_typo --tanpa-aturan         pembanding: prompt tanpa ATURAN_KETIKAN
  python -m scripts.nilai_typo --maks-token 100000    berhenti sebelum melewati jatah ini

Kalimatnya di evaluasi/pertanyaan_typo.json. 'pengembangan' sudah dipakai untuk menyusun aturannya, jadi angka yang
jujur ada di 'akhir'. Berjalan di database sementara yang dihapus lagi, jadi data asli aman.
"""
import argparse
import json
import os
import threading
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime

import psycopg

from app import ai
from app.config import AKAR, Pengaturan

CADANGAN = 6000  # perkiraan atas satu panggilan; dipesan dulu supaya panggilan paralel tidak menembus jatah


class JatahHabis(Exception):
    pass


class Meteran:
    """Membungkus panggilan LLM: menghitung token dan menolak panggilan yang bisa melewati jatah."""

    def __init__(self, panggil, maks: int):
        self.panggil, self.maks = panggil, maks
        self.cache = self.masuk = self.keluar = self.dipesan = self.panggilan = self.ditolak = 0
        self.kunci = threading.Lock()

    def __call__(self, **k):
        with self.kunci:
            if self.masuk + self.keluar + self.dipesan + CADANGAN > self.maks:
                self.ditolak += 1
                raise JatahHabis("Jatah token habis")
            self.dipesan += CADANGAN
        try:
            r = self.panggil(**k)
            with self.kunci:
                self.panggilan += 1
                self.masuk += r.usage.prompt_tokens
                self.keluar += r.usage.completion_tokens
                self.cache += ai.token_cache(r.usage) or 0
            return r
        finally:
            with self.kunci:
                self.dipesan -= CADANGAN


def nilai_pencarian(x: dict, id_judul: dict) -> tuple[bool, str]:
    """Satu panggilan LLM, lalu query yang ditulisnya dijalankan lewat cari_produk yang asli."""
    from app.agent import prompt, tools
    from app.db import transaksi
    r = ai.chat([{"role": "system", "content": prompt.sistem()}, {"role": "user", "content": x["tanya"]}],
                tools.definisi())
    query = [json.loads(t["argumen"])["pertanyaan"] for t in r["tool_calls"] if t["nama"] == "cari_produk"]
    produk, dokumen = set(), set()
    with transaksi() as conn:
        for q in query:
            h = tools.cari_produk(conn, tools.Konteks(0, x["tanya"], datetime.now()), tools.CariProduk(pertanyaan=q))
            produk |= {p["product_id"] for p in h.get("produk", [])}
            dokumen |= {d["judul"] for d in h.get("dokumen", [])}
    benar = {"produk": set(x["jawaban"]) <= produk, "asing": not produk,
             "rag": bool({id_judul.get(j, j) for j in x["jawaban"]} & dokumen)}[x["untuk"]]
    return benar and (bool(query) or x["untuk"] == "asing"), str(query or f"tanpa cari_produk: {r['isi'][:90]!r}")


def nilai_pesanan(x: dict, nomor: str) -> tuple[bool, str]:
    """Percakapan penuh. Yang rancu harus ditanyakan; yang jelas harus jadi draf produk yang benar."""
    from app import simulasi
    from app.db import transaksi
    balasan = " ".join(b["isi"] for b in simulasi.kirim(nomor, x["tanya"]))
    with transaksi() as conn:
        draf = [i["product_id"] for r in conn.execute(
            "SELECT l.argumen FROM agent_logs l JOIN customers c ON c.id=l.customer_id "
            "WHERE c.nomor_wa=%s AND l.tool='buat_draf_order'", (nomor,)) for i in r["argumen"].get("items", [])]
    benar = draf == x["jawaban"] if x["jawaban"] else not draf and "?" in balasan
    return benar, f"draf produk {draf}" if draf else " ".join(balasan.split())[:90]


def main() -> None:
    arg = argparse.ArgumentParser()
    arg.add_argument("--bagian", default="akhir", choices=["akhir", "pengembangan"])
    arg.add_argument("--maks-token", type=int, default=250_000)
    arg.add_argument("--tanpa-aturan", action="store_true")
    a = arg.parse_args()
    soal = [x for x in json.loads((AKAR / "evaluasi" / "pertanyaan_typo.json").read_text(encoding="utf-8"))
            if x["bagian"] == a.bagian]
    dasar, nama = Pengaturan().database_url.rsplit("/", 1)[0], f"pandai_nilai_{os.getpid()}"

    def admin(perintah):
        with psycopg.connect(dasar + "/postgres", autocommit=True) as c:
            c.execute(perintah)

    admin(f"CREATE DATABASE {nama}")
    try:
        os.environ.update(DATABASE_URL=f"{dasar}/{nama}", WA_MODE="simulasi")
        from app.agent import prompt
        from app.db.seed import seed
        from app.rag.ingest import baca, ingest
        from migrations.jalankan import jalankan
        jalankan()
        seed("admin-nilai", "supir-nilai")
        ingest()
        if a.tanpa_aturan:
            prompt.ATURAN_KETIKAN = ""
        id_judul = {p.entri_id: p.judul for p in baca(AKAR / "knowledge")[0] if p.entri_id}
        tujuan = ai._klien().chat.completions
        meteran = tujuan.create = Meteran(tujuan.create, a.maks_token)

        def kerjakan(n_x):
            n, x = n_x
            sebelum = meteran.ditolak
            try:
                hasil = nilai_pesanan(x, f"62813{n:08}") if x["untuk"] == "pesanan" else nilai_pencarian(x, id_judul)
            except JatahHabis:
                return x, None, ""
            # Agen menelan semua error, jadi penolakan jatah saat pesanan dinilai juga membuat hasilnya tidak sah.
            return (x, None, "") if x["untuk"] == "pesanan" and meteran.ditolak > sebelum else (x, *hasil)

        with ThreadPoolExecutor(8) as ex:
            semua = list(ex.map(kerjakan, enumerate(soal)))
    finally:
        admin(f"DROP DATABASE {nama} WITH (FORCE)")

    kelompok = defaultdict(list)
    for x, benar, _ in semua:
        if benar is not None:
            kelompok[f"{x['untuk']}/{x['jenis']}"].append(benar)
            if x["untuk"] in ("produk", "rag") and x["jenis"] != "bersih":
                kelompok["TOTAL TYPO"].append(benar)
    print(f"Bagian {a.bagian}, {'TANPA' if a.tanpa_aturan else 'dengan'} aturan ketikan")
    for k, v in kelompok.items():
        print(f"  {k:24} {sum(v)}/{len(v)} = {sum(v) / len(v):.0%}")
    for x, benar, ket in semua:
        if benar is False:
            print(f"  MELESET {x['untuk']}/{x['jenis']}: {x['tanya']!r} -> {ket}")
    if lewat := sum(b is None for _, b, _ in semua):
        print(f"  TIDAK DINILAI karena jatah token habis: {lewat} kalimat")
    print(f"  Token: {meteran.masuk} masuk + {meteran.keluar} keluar = {meteran.masuk + meteran.keluar} "
          f"dalam {meteran.panggilan} panggilan (jatah {a.maks_token})")


if __name__ == "__main__":
    main()
