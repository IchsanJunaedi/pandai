"""Demo utama dari awal sampai rekap, lewat REST API dan chat simulasi.

  python -m scripts.demo                 memakai LLM asli (butuh CHAT_API_KEY)
  python -m scripts.demo --tanpa-openai  balasan AI memakai NASKAH TIRUAN; sisanya sungguhan

Berjalan di database terpisah 'pandai_demo' yang dibuat ulang setiap kali, jadi data asli aman.
"""
import argparse
import os
from datetime import datetime, timedelta

import psycopg

from app.config import ZONA, Pengaturan

NOMOR = "6281234567890"
JPG = b"\xff\xd8\xff\xe0" + b"foto contoh"


def siapkan_database() -> None:
    dasar = Pengaturan().database_url.rsplit("/", 1)[0]
    with psycopg.connect(dasar + "/postgres", autocommit=True) as c:
        c.execute("DROP DATABASE IF EXISTS pandai_demo WITH (FORCE)")
        c.execute("CREATE DATABASE pandai_demo")
    os.environ.update(DATABASE_URL=dasar + "/pandai_demo", WA_MODE="simulasi")
    from app.db.seed import seed
    from migrations.jalankan import jalankan
    jalankan()
    seed("admin-demo", "supir-demo")


def pasang_tiruan() -> None:
    from app import ai
    from tests import tiruan
    ai.embed = tiruan.embed
    ai.chat = tiruan.LLM(
        [("cari_produk", {"pertanyaan": "semen portland 50 kg"})],
        [("cek_stok_harga", {"items": [{"product_id": 1}, {"product_id": 2}]})],
        "Ada Garudaku Rp68.000 dan Batukokoh Rp64.000 per sak 50 kg.",
        [("bandingkan_produk", {"product_ids": [1, 2]})],
        "Batukokoh lebih murah per kg dan dianjurkan untuk pasangan bata. Garudaku cocok untuk cor maupun pasangan.",
        [("buat_draf_order", {"items": [{"product_id": 2, "jumlah": 10}], "metode_bayar": "transfer",
                              "pengambilan": "antar", "alamat": "Jl. Melati 5, Karehkel, Leuwiliang"})],
        "Draf pesanannya sudah siap, mohon diperiksa.",
        [("konfirmasi_order", {"order_id": 1})],
        "Terima kasih, pesanan sudah kami teruskan ke admin.")


def main() -> None:
    a = argparse.ArgumentParser()
    a.add_argument("--tanpa-openai", action="store_true")
    tiruan = a.parse_args().tanpa_openai
    if not tiruan and not Pengaturan().chat_api_key:
        raise SystemExit("CHAT_API_KEY kosong. Isi .env, atau pakai --tanpa-openai.")
    siapkan_database()
    if tiruan:
        print("*** Balasan AI di demo ini NASKAH TIRUAN, bukan hasil LLM. ***")
        pasang_tiruan()

    from fastapi.testclient import TestClient

    from app.berkas import lokasi_aman
    from app.main import app
    from app.rag.ingest import ingest
    print("Ingest RAG:", ingest())

    with TestClient(app) as api:
        def masuk(u, p):
            t = api.post("/api/auth/login", json={"username": u, "password": p}).raise_for_status().json()["token"]
            return {"Authorization": f"Bearer {t}"}

        def aksi(siapa, url, h, isi=None, **k):
            r = api.post(url, headers=h, json=isi, **k)
            if r.is_error:
                raise SystemExit(f"GAGAL {url}: {r.text}")
            print(f"\n[{siapa}] POST {url} -> {r.json().get('status', 'ok')}")
            return r.json()

        def chat(teks):
            print(f"\n[Customer] {teks}")
            for p in api.post("/api/simulasi/chat", json={"nomor": NOMOR, "pesan": teks}).raise_for_status().json():
                print("[PANDAI]", p["isi"].replace("\n", "\n         "))

        admin, supir = masuk("admin", "admin-demo"), masuk("supir1", "supir-demo")
        chat("Semen 50 kg ada apa saja dan berapa harganya?")
        chat("Bandingkan Garudaku dengan Batukokoh untuk pasang bata")
        chat("Pesan Batukokoh 10 sak, transfer, antar ke Jl. Melati 5, Karehkel, Leuwiliang")
        chat("SETUJU")

        daftar = api.get("/api/orders?status=menunggu_admin", headers=admin).json()["data"]
        if not daftar:
            raise SystemExit("Order belum sampai ke admin. Dengan LLM asli, percakapannya mungkin perlu dilanjutkan manual.")
        o = f"/api/orders/{daftar[0]['id']}"
        aksi("Admin", f"{o}/setujui", admin, {"ongkir": 25000})
        foto = api.post("/api/simulasi/foto", data={"nomor": NOMOR}, files={"foto": ("b.jpg", JPG)}).raise_for_status().json()
        print(f"\n[Customer] (foto bukti)\n[PANDAI] {foto[-1]['isi']}")
        detail = api.get(o, headers=admin).json()
        aksi("Admin", f"{o}/pembayaran/lunas", admin,
             {"nominal_masuk": detail["pembayaran"]["nominal"], "ref_mutasi": "DEMO-001"})
        aksi("Admin", f"{o}/siapkan", admin, {"hitung_fisik_sesuai": True, "supir_id": 2,
             "jadwal": (datetime.now(ZONA) + timedelta(hours=1)).isoformat()})
        t = f"/api/supir/tugas/{api.get('/api/supir/tugas', headers=supir).json()['data'][0]['id']}"
        aksi("Supir", f"{t}/berangkat", supir)
        aksi("Supir", f"{t}/bukti", supir, files={"foto": ("a.jpg", JPG)})
        aksi("Admin", f"{o}/bukti/terima", admin)
        chat("nota")

        from app.db import transaksi
        from app.reports.service import rekap, teks
        with transaksi() as conn:
            print("\n[Rekap]\n" + teks(rekap(conn, datetime.now(ZONA).date())))
        akhir = api.get(o, headers=admin).json()
        print("\nPerjalanan status:", " -> ".join(
            ["draf"] + [r["sesudah"]["status"] for r in akhir["riwayat"] if r["aksi"] == "pindah_status"]))
        for f in (akhir["pembayaran"]["bukti_path"], akhir["pengiriman"][-1]["foto_path"]):
            lokasi_aman(f).unlink()  # foto contoh milik demo ini


if __name__ == "__main__":
    main()
