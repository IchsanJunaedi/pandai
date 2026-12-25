"""Mengirim isi antrean notifications. Dipanggil job tiap beberapa detik."""
import logging
from datetime import timedelta

from app.db import transaksi
from app.whatsapp.adapter import KirimGagal, penyedia

log = logging.getLogger("pandai.wa")
MAKS_PERCOBAAN = 5


def _ambil_satu() -> dict | None:
    """Klaim satu pesan. Pesan berikutnya untuk nomor yang sama menunggu supaya urutannya terjaga."""
    with transaksi() as conn:
        return conn.execute(
            "UPDATE notifications SET status_kirim='mengirim', percobaan=percobaan+1, coba_lagi_pada=now() WHERE id = ("
            "  SELECT id FROM notifications n WHERE status_kirim='antre' AND coba_lagi_pada <= now() AND NOT EXISTS ("
            "    SELECT 1 FROM notifications x WHERE x.tujuan=n.tujuan AND x.id < n.id AND x.status_kirim IN ('antre','mengirim'))"
            "  ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED) RETURNING *").fetchone()


def kirim_antrean() -> int:
    p, jumlah = penyedia(), 0
    with transaksi() as conn:  # sisa proses yang mati di tengah pengiriman
        conn.execute("UPDATE notifications SET status_kirim='antre' "
                     "WHERE status_kirim='mengirim' AND coba_lagi_pada < now() - interval '5 minutes'")
    while n := _ambil_satu():
        galat, status, jeda = None, p.status_sukses, timedelta(0)
        try:
            p.kirim(n["tujuan"], n["isi"])
            jumlah += 1
        except Exception as e:
            permanen = isinstance(e, KirimGagal) and e.permanen
            galat = (str(e) if isinstance(e, KirimGagal) else type(e).__name__)[:300]
            status = "gagal" if permanen or n["percobaan"] >= MAKS_PERCOBAAN else "antre"
            jeda = timedelta(seconds=10 * 2 ** n["percobaan"])  # 20, 40, 80, 160 detik
            log.warning("Notifikasi %s gagal (%s): %s", n["id"], status, galat)
        with transaksi() as conn:
            conn.execute("UPDATE notifications SET status_kirim=%s, galat=%s, coba_lagi_pada=now()+%s WHERE id=%s",
                         (status, galat, jeda, n["id"]))
            if not galat and n["ref_type"] == "reminder":
                conn.execute("UPDATE reminders SET status='terkirim' WHERE id=%s", (n["ref_id"],))
    return jumlah
