"""Mengukur pencarian RAG dengan pertanyaan berlabel, lalu menghitung RAG_BATAS_KEMIRIPAN dan RAG_BATAS_KATA.

  python -m scripts.nilai_rag                 model dari EMBED_MODEL
  python -m scripts.nilai_rag --model NAMA    bandingkan model lain
  python -m scripts.nilai_rag --rinci         tampilkan skor tiap pertanyaan

Threshold dipilih HANYA dari bagian 'kalibrasi', lalu diperiksa di bagian 'tes'.
Kalau 'tes' sudah dipakai untuk mengubah metode, pindahkan ke 'kalibrasi' dan tulis pertanyaan tes yang baru.
Tidak menyentuh database. Jalankan ulang setiap kali knowledge/ atau model berubah.
"""
import argparse
import json
from math import sqrt

import numpy as np

from app import ai
from app.config import AKAR, pengaturan
from app.rag.cari import BANGUN, K, nilai, pilih
from app.rag.ingest import baca


def wilson(x: int, n: int) -> str:
    """Rentang kepercayaan 95% untuk proporsi x/n."""
    z, p = 1.96, x / n
    t, s = p + z * z / (2 * n), z * sqrt(p * (1 - p) / n + z * z / (4 * n * n))
    return f"{x}/{n} = {p:.0%} (95%: {(t - s) / (1 + z * z / n):.0%} sampai {(t + s) / (1 + z * z / n):.0%})"


def hitung(soal: list[dict], batas: tuple[float, float], k: int) -> dict:
    """TP: entri yang benar terambil. FP: pertanyaan tanpa jawaban tetap mendapat dokumen."""
    ada, kosong = [s for s in soal if s["jawaban"]], [s for s in soal if not s["jawaban"]]
    tp = fp = dikirim = 0
    for s in soal:
        terambil = pilih(s["mirip"], s["kata"], s["urut"], s["kategori"], batas, k)
        dikirim += len(terambil)
        if s["jawaban"]:
            tp += any(i in s["benar"] for i in terambil)
        else:
            fp += bool(terambil)
    # F2: recall dibobot lebih berat. Dokumen yang kurang cocok masih bisa diabaikan LLM, sedangkan entri yang tidak
    # terambil hilang sama sekali. F2 = 5TP / (5TP + 4FN + FP)
    return {"tp": tp, "fp": fp, "n_ada": len(ada), "n_kosong": len(kosong), "dokumen": dikirim / len(soal),
            "f2": 5 * tp / (5 * tp + 4 * (len(ada) - tp) + fp)}


def _peringkat(urut: list[int], i: int, kategori: list) -> int:
    """Peringkat di kelompoknya sendiri, karena daftar barang bangunan punya jatah terpisah."""
    return [j for j in urut if (kategori[j] == BANGUN) == (kategori[i] == BANGUN)].index(i) + 1


def pilih_batas(soal: list[dict], k: int) -> tuple[float, float]:
    """Mencoba semua pasangan batas yang bisa mengubah hasil: titik tengah antar skor yang teramati.
    F2 terbaik menang. Kalau seri, ambil yang paling longgar, dengan alasan yang sama seperti F2."""
    def calon(nama):
        x = sorted({max(s[nama]) for s in soal} | {s[nama][i] for s in soal for i in s["benar"]})
        return [(a + b) / 2 for a, b in zip(x, x[1:])] + [x[-1] + 0.01]
    pasangan = [(m, w) for m in calon("mirip") for w in calon("kata")]
    return max(pasangan, key=lambda b: (hitung(soal, b, k)["f2"], -b[0], -b[1]))


def main() -> None:
    arg = argparse.ArgumentParser()
    arg.add_argument("--model", default=pengaturan().embed_model)
    arg.add_argument("--rinci", action="store_true")
    a = arg.parse_args()
    potongan, _ = baca(AKAR / "knowledge")
    kunci, kategori = [p.entri_id or p.judul for p in potongan], [p.kategori for p in potongan]
    soal = json.loads((AKAR / "evaluasi" / "pertanyaan_rag.json").read_text(encoding="utf-8"))
    if salah := {j for s in soal for j in s["jawaban"]} - set(kunci):
        raise SystemExit(f"Kunci jawaban tidak ada di knowledge/: {sorted(salah)}")
    dok = np.array(ai.embed([p.teks_embed for p in potongan], "passage", a.model))
    tanya = np.array(ai.embed([s["tanya"] for s in soal], "query", a.model))
    for s, mirip in zip(soal, (tanya @ dok.T).tolist()):
        kata, urut = nilai(s["tanya"], mirip, [p.teks_embed for p in potongan], kategori)
        benar = {i for i, x in enumerate(kunci) if x in s["jawaban"]}
        s |= {"mirip": mirip, "kata": kata, "urut": urut, "benar": benar, "kategori": kategori,
              "peringkat": min((_peringkat(urut, i, kategori) for i in benar), default=None)}
    bagian = {b: [s for s in soal if s["bagian"] == b] for b in ("kalibrasi", "tes")}
    print(f"Model {a.model}: {len(potongan)} potongan, {len(soal)} pertanyaan")
    for nama, isi in bagian.items():
        r = [s["peringkat"] for s in isi if s["jawaban"]]
        print(f"  {nama:9} " + "  ".join(f"Recall@{k}={np.mean([x <= k for x in r]):.0%}" for k in (1, 3, 5, 8))
              + f"  MRR={np.mean([1 / x for x in r]):.3f}  peringkat terburuk={max(r)}")
    batas, p = pilih_batas(bagian["kalibrasi"], K), pengaturan()
    print(f"\nDihitung dari kalibrasi (k={K}): RAG_BATAS_KEMIRIPAN={batas[0]:.4f} RAG_BATAS_KATA={batas[1]:.2f}")
    for sebutan, b in (("hasil hitungan", batas), ("yang dipakai .env", (p.rag_batas_kemiripan, p.rag_batas_kata))):
        print(f"Dengan batas {sebutan}: {b[0]:.4f} / {b[1]:.2f}")
        for nama, isi in bagian.items():
            h = hitung(isi, b, K)
            print(f"  {nama:9} F2={h['f2']:.3f}  benar terambil {wilson(h['tp'], h['n_ada'])}"
                  f"  |  salah menganggap tahu {wilson(h['fp'], h['n_kosong'])}"
                  f"  |  rata-rata {h['dokumen']:.1f} dokumen")
    if a.rinci:
        for s in soal:
            i = next(iter(pilih(s["mirip"], s["kata"], s["urut"], kategori, batas)), None)
            print(f"  {s['bagian'][:3]} {'ADA' if s['jawaban'] else '-- '} mirip {max(s['mirip']):.3f} kata {max(s['kata']):5.2f} "
                  f"benar#{s['peringkat'] or '-'} {s['tanya']}  => {kunci[i] if i is not None else '(belum tahu)'}")


if __name__ == "__main__":
    main()
