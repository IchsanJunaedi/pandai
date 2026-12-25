"""Opsional: ekspor rekap ke Google Sheets, satu arah, lewat Web App Apps Script (contohnya di README)."""
import httpx

from app.config import pengaturan


def baris_rekap(r: dict) -> list:
    m = r["uang_masuk"]
    return [r["tanggal"].isoformat(), r["penjualan"]["jumlah_order"], r["penjualan"]["total"], m["transfer"], m["toko"],
            m["pelunasan_bon"], m["total"], m["kode_unik"], r["refund"], r["bon"]["baru"], r["bon"]["sisa_semua"],
            len(r["stok_menipis"]), len(r["kiriman_tertunda"])]


def ekspor(r: dict, klien: httpx.Client | None = None) -> bool:
    p = pengaturan()
    if not p.sheets_webhook_url:
        return False
    # Apps Script menjawab dengan pengalihan ke googleusercontent.com, jadi redirect harus diikuti.
    with klien or httpx.Client(timeout=30, follow_redirects=True) as k:
        jawab = k.post(p.sheets_webhook_url, json={"secret": p.sheets_webhook_secret, "baris": baris_rekap(r)})
        jawab.raise_for_status()
        if jawab.text.strip() != "ok":  # Apps Script tetap membalas 200 walau scriptnya error
            raise RuntimeError("Apps Script tidak membalas 'ok'")
    return True
