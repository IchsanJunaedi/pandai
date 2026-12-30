"""Chat percobaan tanpa WhatsApp. Hanya hidup kalau WA_MODE=simulasi.

CLI: python -m app.simulasi --nomor 6281234567890
Ketik pesan seperti customer, atau seperti owner kalau nomornya sama dengan ADMIN_WA. /foto <path> mengirim foto, /keluar berhenti.
"""
import argparse
from pathlib import Path

from app.berkas import simpan_foto
from app.agent import owner
from app.config import pengaturan
from app.db import transaksi
from app.galat import Galat
from app.whatsapp import masuk
from app.whatsapp.pengirim import kirim_antrean


def wajib_simulasi() -> None:
    if pengaturan().wa_mode != "simulasi":
        raise Galat("http_error", "Not Found", 404)


def wajib_tidak_publik() -> None:
    """Endpoint simulasi tanpa login dan bisa membaca pesan nomor mana pun, jadi mati begitu server punya alamat publik."""
    wajib_simulasi()
    if pengaturan().public_base_url.startswith("https://"):
        raise Galat("http_error", "Not Found", 404)


def pesan_keluar(nomor: str, setelah_id: int = 0) -> list[dict]:
    with transaksi() as conn:
        return conn.execute("SELECT id, jenis, isi FROM notifications WHERE tujuan=%s AND id > %s ORDER BY id",
                            (nomor, setelah_id)).fetchall()


def kirim(nomor: str, pesan: str, foto: bytes | None = None) -> list[dict]:
    """Proses satu pesan sampai selesai dan kembalikan semua balasannya."""
    wajib_simulasi()
    lampiran = simpan_foto(foto, "chat") if foto is not None else None
    lama = pesan_keluar(nomor)
    if nomor == pengaturan().admin_wa:
        owner.simpan(pesan, "foto" if foto is not None else "teks")
        owner.proses(tunggu=True)
        kirim_antrean()
        return pesan_keluar(nomor, lama[-1]["id"] if lama else 0)
    cid, _ = masuk.simpan(masuk.PesanMasuk(nomor, pesan, "foto" if foto is not None else "teks", lampiran))
    masuk.proses(cid, tunggu=True)
    kirim_antrean()
    return pesan_keluar(nomor, lama[-1]["id"] if lama else 0)


def main() -> None:
    a = argparse.ArgumentParser()
    a.add_argument("--nomor", default="6281234567890")
    nomor = a.parse_args().nomor
    if pengaturan().wa_mode != "simulasi":
        raise SystemExit("CLI ini hanya untuk WA_MODE=simulasi.")
    terakhir = 0
    print("Mode simulasi. /foto <path> untuk kirim foto, /keluar untuk berhenti.")
    while True:
        for p in pesan_keluar(nomor, terakhir):  # termasuk notifikasi yang masuk di antara dua ketikan
            print(f"\nPANDAI [{p['jenis']}]:\n{p['isi']}\n")
            terakhir = p["id"]
        try:
            teks = input("Anda> ").strip()
        except (EOFError, KeyboardInterrupt):
            return
        if teks == "/keluar":
            return
        try:
            if teks.startswith("/foto "):
                kirim(nomor, "", Path(teks[6:].strip()).expanduser().read_bytes())
            elif teks:
                kirim(nomor, teks)
        except (Galat, OSError) as e:
            print("Gagal:", e)


if __name__ == "__main__":
    main()
