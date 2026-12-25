"""Hitung kebutuhan material. Rumus dari config_toko.toml, bukan dari LLM."""
from decimal import ROUND_CEILING, Decimal

from app.config import aturan_toko
from app.galat import Galat


def hitung(jenis: str, ukuran: dict[str, float]) -> dict:
    semua = aturan_toko()["kebutuhan"]
    if jenis not in semua:
        raise Galat("jenis_tidak_dikenal", f"Pilihan: {', '.join(semua)}.", 422)
    rumus = semua[jenis]
    kali = Decimal(1)
    for nama in rumus["input"]:
        nilai = ukuran.get(nama)
        if nilai is None or not 0 < nilai <= 100_000:
            raise Galat("ukuran_kurang", f"Butuh ukuran {', '.join(rumus['input'])} (lebih dari 0).", 422)
        kali *= Decimal(str(nilai))
    kali *= 1 + Decimal(str(rumus["cadangan"]))
    return {
        "estimasi": True,
        "keterangan": rumus["keterangan"],
        "cadangan_persen": round(rumus["cadangan"] * 100),
        "bahan": [{
            "nama": b["nama"], "satuan": b["satuan"],
            # m3 boleh pecahan, yang lain dibulatkan ke atas supaya tidak kurang
            "jumlah": float((kali * Decimal(str(b["koefisien"]))).quantize(
                Decimal("0.01") if b["satuan"] == "m3" else Decimal(1), ROUND_CEILING)),
        } for b in rumus["bahan"]],
    }
