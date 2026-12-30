"""Isi job terjadwal. Semua aman dijalankan berulang, dan tiap order diproses di transaksinya sendiri."""
import logging
from datetime import date, datetime, timedelta

from app.config import ZONA, aturan_toko
from app.db import transaksi
from app.debts import service as bon
from app.format import rupiah
from app.galat import Galat
from app.inventory import service as gudang
from app.orders.service import batalkan
from app.orders.status import ambil, pindah
from app.penyelamat import laporan as penyelamat
from app.penyelamat import lepas, permintaan
from app.reports import service as laporan
from app.reports import sheets
from app.whatsapp import notifikasi

log = logging.getLogger("pandai.job")


def _tiap_order(syarat: str, params: tuple, kerjakan) -> int:
    """Kunci order satu per satu lalu periksa ulang syaratnya, karena admin bisa saja baru mengubahnya."""
    with transaksi() as conn:
        ids = [r["id"] for r in conn.execute(f"SELECT id FROM orders WHERE {syarat} ORDER BY id", params)]
    jumlah = 0
    for i in ids:
        try:
            with transaksi() as conn:
                o = ambil(conn, i)
                if conn.execute(f"SELECT 1 FROM orders WHERE id=%s AND {syarat}", (i, *params)).fetchone():
                    kerjakan(conn, o)
                    jumlah += 1
        except Galat as e:
            log.warning("Job untuk order %s dilewati: %s", i, e.kode)
        except Exception:  # satu order bermasalah tidak boleh menghentikan order lain
            log.exception("Job untuk order %s gagal", i)
    return jumlah


def periksa_persetujuan() -> None:
    w = aturan_toko()["waktu"]

    def ingatkan(conn, o):
        conn.execute("UPDATE orders SET pengingat_dikirim=true WHERE id=%s", (o["id"],))
        notifikasi.ke_admin(conn, "ingat_persetujuan", f"Order #{o['id']} ({rupiah(o['total'])}) belum diputuskan. Batal "
                            f"otomatis pada {o['batas_waktu'].astimezone(ZONA):%d-%m-%Y %H:%M}.", o["customer_id"], ("order", o["id"]))
    _tiap_order("status='menunggu_admin' AND NOT pengingat_dikirim AND batas_waktu > now() AND batas_waktu <= now() + %s",
                (timedelta(hours=w["ingatkan_sebelum_jam"]),), ingatkan)

    def batal(conn, o):
        batalkan(conn, o, "sistem", f"Belum sempat diproses toko dalam {w['batas_jam']} jam. Kalau masih perlu, silakan pesan lagi.")
        notifikasi.ke_admin(conn, "order_kedaluwarsa", f"Order #{o['id']} batal otomatis karena tidak diputuskan.",
                            o["customer_id"], ("order", o["id"]))
    _tiap_order("status='menunggu_admin' AND batas_waktu <= now()", (), batal)


def ingatkan_setuju(kini: datetime | None = None) -> None:
    """Customer menunggu totalnya, jadi admin diingatkan sekali. Digabung satu pesan, dan hanya di jam kerja."""
    w, kini = aturan_toko()["waktu"], kini or datetime.now(ZONA)
    if not w["jam_ingatkan"][0] <= kini.hour < w["jam_ingatkan"][1]:
        return
    with transaksi() as conn:
        daftar = conn.execute(
            "UPDATE orders SET diingatkan_pada=%s WHERE status='menunggu_admin' AND dikonfirmasi_pada <= %s "
            "AND (diingatkan_pada IS NULL OR diingatkan_pada < dikonfirmasi_pada) RETURNING id, total",
            (kini, kini - timedelta(minutes=w["ingatkan_setuju_menit"]))).fetchall()
        if daftar:
            isi = "\n".join(f"- Order #{o['id']}, {rupiah(o['total'])}" for o in sorted(daftar, key=lambda o: o["id"]))
            notifikasi.ke_admin(conn, "ingat_setuju", f"{len(daftar)} pesanan menunggu persetujuan:\n{isi}")


def periksa_pembayaran() -> None:
    """Lewat 24 jam belum lunas: TIDAK dibatalkan, hanya ditandai supaya admin mengecek mutasi."""
    def tandai(conn, o):
        conn.execute("UPDATE orders SET perlu_cek_mutasi=true WHERE id=%s", (o["id"],))
        notifikasi.ke_admin(conn, "perlu_cek_mutasi", f"Order #{o['id']} lewat batas bayar. Cek mutasi "
                            f"{rupiah(o['total'] + o['kode_unik'])} dulu, baru batalkan kalau memang kosong.",
                            o["customer_id"], ("order", o["id"]))
    _tiap_order("status IN ('menunggu_bayar','cek_bayar') AND NOT perlu_cek_mutasi AND batas_waktu <= now()", (), tandai)


def periksa_pengambilan() -> None:
    def ingatkan(conn, o):
        conn.execute("UPDATE orders SET pengingat_dikirim=true WHERE id=%s", (o["id"],))
        notifikasi.ke_customer(conn, o["customer_id"], "belum_diambil",
                               f"Pesanan #{o['id']} sudah siap dan belum diambil. Ditunggu di toko ya, Kak.", ("order", o["id"]))
        saran = "Sudah lunas, hubungi customer." if o["metode_bayar"] == "transfer" else "Belum dibayar, boleh dibatalkan."
        notifikasi.ke_admin(conn, "belum_diambil", f"Order #{o['id']} belum diambil. {saran}", o["customer_id"], ("order", o["id"]))
    _tiap_order("status='disiapkan' AND pengambilan='ambil' AND NOT pengingat_dikirim AND siap_pada <= now() - %s",
                (timedelta(hours=aturan_toko()["waktu"]["batas_jam"]),), ingatkan)


def tanya_jadi(kini: datetime | None = None) -> None:
    """Customer yang tidak membalas ringkasan pesanannya ditanya satu kali, hanya di jam kerja."""
    buka, tutup = aturan_toko()["waktu"]["jam_ingatkan"]
    if buka <= (kini or datetime.now(ZONA)).hour < tutup:
        _tiap_order(*lepas.syarat_ditanya(), lepas.tanya)


def bersihkan_draf() -> None:
    """Draf lama tidak menunggu selamanya: harga dan ongkirnya bisa sudah berbeda."""
    hari = aturan_toko()["waktu"]["masa_draf_hari"]

    def hapus(conn, o):
        lepas.kedaluwarsa(conn, o["id"])
        alasan = f"Belum disetujui dalam {hari} hari."
        if o["dikonfirmasi_pada"]:  # pernah dipesan lalu disesuaikan admin, jadi customer perlu tahu
            batalkan(conn, o, "sistem", f"{alasan} Silakan pesan lagi kalau masih perlu.")
        else:
            pindah(conn, o, "batal", "sistem", alasan_batal=alasan)
    _tiap_order("status='draf' AND coalesce(ringkasan_dikirim_pada, created_at) < now() - %s", (timedelta(days=hari),), hapus)


def pagi() -> None:
    bersihkan_draf()
    with transaksi() as conn:
        bon.buat_draf_pengingat(conn)
        if saran := gudang.buat_saran_restok(conn):
            isi = "".join(f"\n- {s['nama']} ({s['merek']}), " + (
                "tidak cukup untuk hari ini" if s["sisa_hari"] == 0 else f"habis kira-kira {s['sisa_hari']} hari lagi")
                for s in saran[:5] if s["sisa_hari"] is not None)
            notifikasi.ke_admin(conn, "stok_menipis", f"{len(saran)} barang perlu dibeli lagi. Periksa saran restok.{isi}\n\n"
                                "Kalau barangnya sudah datang, balas saja di sini. Contoh: semen garudaku masuk 100.")
        permintaan.bersihkan(conn)
        permintaan.kabari_semua(conn)
        conn.execute("DELETE FROM sessions WHERE kedaluwarsa < now()")


def mingguan(hari_ini: date | None = None) -> None:
    """Tujuh hari penuh sebelum hari ini. Dijadwalkan Senin pagi, jadi isinya Senin sampai Minggu."""
    kini = hari_ini or datetime.now(ZONA).date()
    with transaksi() as conn:
        if isi := penyelamat.teks(penyelamat.hitung(conn, kini - timedelta(days=7), kini - timedelta(days=1))):
            notifikasi.ke_admin(conn, "laporan_mingguan", isi)


def malam() -> None:
    with transaksi() as conn:
        r = laporan.rekap(conn, datetime.now(ZONA).date())
        notifikasi.ke_admin(conn, "rekap_harian", laporan.teks(r) + permintaan.teks_hari_ini(conn) + penyelamat.teks_lepas_hari_ini(conn))
    try:
        sheets.ekspor(r)
    except Exception as e:  # ekspor opsional, jangan sampai mengganggu rekap
        log.error("Ekspor Google Sheets gagal: %s", type(e).__name__)
        with transaksi() as conn:
            notifikasi.ke_admin(conn, "ekspor_gagal", "Rekap hari ini gagal diekspor ke Google Sheets.")
