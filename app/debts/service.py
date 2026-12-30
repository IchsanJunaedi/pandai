"""Bon (utang customer)."""
from datetime import timedelta

from app.audit import catat
from app.config import aturan_toko
from app.format import rupiah
from app.galat import Galat, tidak_ada
from app.whatsapp import notifikasi


BERJALAN = ("menunggu_admin", "disiapkan", "dikirim", "cek_bukti")


def ringkasan(conn, customer_id: int, order: dict | None = None) -> dict:
    """Bahan keputusan admin. Sistem tidak menolak bon otomatis, hanya memberi peringatan.
    Utang baru tercatat saat barang diterima, jadi order bon lain yang masih berjalan disebut terpisah (belum_selesai)."""
    r = dict(conn.execute(
        "SELECT c.limit_bon, coalesce(sum(d.sisa),0)::bigint AS tunggakan, "
        "coalesce(sum(d.sisa) FILTER (WHERE d.jatuh_tempo < current_date),0)::bigint AS lewat_jatuh_tempo, "
        "(SELECT coalesce(sum(o.total),0)::bigint FROM orders o WHERE o.customer_id=c.id AND o.metode_bayar='bon' "
        " AND o.status = ANY(%s) AND o.id IS DISTINCT FROM %s "
        " AND NOT EXISTS (SELECT 1 FROM debts x WHERE x.order_id=o.id)) AS belum_selesai "
        "FROM customers c LEFT JOIN debts d ON d.customer_id=c.id WHERE c.id=%s GROUP BY c.id",
        (list(BERJALAN), order and order["id"], customer_id)).fetchone())
    # Order kasir dengan DP utangnya sudah tercatat sejak awal, jadi tidak dihitung dua kali.
    tercatat = order and conn.execute("SELECT 1 FROM debts WHERE order_id=%s", (order["id"],)).fetchone()
    ini = order["total"] if order and not tercatat and order["status"] in ("draf", *BERJALAN) else 0
    r["lewat_limit"] = max(0, r["tunggakan"] + r["belum_selesai"] + ini - r["limit_bon"])
    return r


def catat_utang(conn, order: dict) -> None:
    hari = aturan_toko()["waktu"]["jatuh_tempo_hari"]
    conn.execute("INSERT INTO debts (customer_id, order_id, jumlah, sisa, jatuh_tempo) "
                 "VALUES (%s,%s,%s,%s,current_date + %s::int)",
                 (order["customer_id"], order["id"], order["total"], order["total"], hari))


def batalkan_order(conn, order_id: int, aktor: str) -> int:
    """Order kasir dengan DP sudah punya utang sebelum barangnya sampai. Kalau ordernya batal, sisanya dihapus supaya tidak
    ditagih. Hasilnya DP yang sudah diterima dan perlu dikembalikan."""
    d = conn.execute("SELECT * FROM debts WHERE order_id=%s FOR UPDATE", (order_id,)).fetchone()
    if not d:
        return 0
    if d["sisa"]:
        conn.execute("INSERT INTO debt_corrections (debt_id, jumlah, alasan, user_id) VALUES (%s,%s,'Pesanan dibatalkan',%s)",
                     (d["id"], d["sisa"], int(aktor.split(":")[1])))
        _kurangi_sisa(conn, d["id"], d["sisa"])
    return conn.execute("SELECT coalesce(sum(jumlah),0)::bigint n FROM debt_payments WHERE debt_id=%s", (d["id"],)).fetchone()["n"]


def _kunci_bon(conn, debt_id: int) -> dict:
    d = conn.execute("SELECT * FROM debts WHERE id=%s FOR UPDATE", (debt_id,)).fetchone()
    if not d:
        raise tidak_ada("Bon")
    return d


def bayar(conn, user_id: int, debt_id: int, jumlah: int, kunci: str | None = None) -> dict:
    """kunci: pembayaran yang terkirim dua kali dengan kunci sama hanya tercatat sekali."""
    d = _kunci_bon(conn, debt_id)
    if kunci:
        conn.execute("SELECT pg_advisory_xact_lock(724004, hashtext(%s))", (kunci,))
        lama = conn.execute("SELECT debt_id, jumlah FROM debt_payments WHERE kunci=%s", (kunci,)).fetchone()
        if lama and (lama["debt_id"], lama["jumlah"]) != (debt_id, jumlah):
            raise Galat("kunci_dipakai", "Kunci transaksi ini sudah dipakai pembayaran lain. Buat transaksi baru.")
        if lama:
            return d
    if jumlah > d["sisa"]:
        raise Galat("melebihi_sisa", f"Sisa bon {rupiah(d['sisa'])}, pembayaran tidak boleh lebih.")
    conn.execute("INSERT INTO debt_payments (debt_id, jumlah, user_id, kunci) VALUES (%s,%s,%s,%s)",
                 (debt_id, jumlah, user_id, kunci))
    baru = _kurangi_sisa(conn, debt_id, jumlah)
    catat(conn, f"user:{user_id}", "bayar_bon", "debts", debt_id, {"sisa": d["sisa"]}, {"sisa": baru["sisa"]})
    notifikasi.ke_customer(conn, d["customer_id"], "bon_dibayar",
                           f"Pembayaran bon {rupiah(jumlah)} untuk pesanan #{d['order_id']} sudah dicatat. "
                           + (f"Sisa bonnya {rupiah(baru['sisa'])}." if baru["sisa"] else "Bonnya lunas, terima kasih Kak."), ("debt", debt_id))
    return baru


def _kurangi_sisa(conn, debt_id: int, jumlah: int) -> dict:
    """Draf pengingat yang belum dikirim ikut menyebut sisa yang baru, dan hilang kalau bonnya sudah lunas."""
    d = conn.execute("UPDATE debts SET sisa = sisa - %s WHERE id=%s RETURNING *", (jumlah, debt_id)).fetchone()
    if d["sisa"]:
        conn.execute("UPDATE reminders SET isi_draf=%s WHERE debt_id=%s AND status='draf'", (_isi_pengingat(d), debt_id))
    else:
        conn.execute("DELETE FROM reminders WHERE debt_id=%s AND status='draf'", (debt_id,))
    return d


def koreksi(conn, user_id: int, debt_id: int, jumlah: int, alasan: str, kesalahan_toko: bool) -> dict:
    """Mengurangi bon karena kesalahan toko, misalnya barang salah kirim. Bukan uang masuk."""
    d = _kunci_bon(conn, debt_id)
    if not kesalahan_toko:
        raise Galat("bukan_kesalahan_toko", "Bon hanya bisa dikurangi untuk kesalahan toko.")
    if jumlah > d["sisa"]:
        raise Galat("melebihi_sisa", f"Sisa bon {rupiah(d['sisa'])}, pengurangan tidak boleh lebih.")
    conn.execute("INSERT INTO debt_corrections (debt_id, jumlah, alasan, user_id) VALUES (%s,%s,%s,%s)",
                 (debt_id, jumlah, alasan, user_id))
    baru = _kurangi_sisa(conn, debt_id, jumlah)
    catat(conn, f"user:{user_id}", "koreksi_bon", "debts", debt_id, {"sisa": d["sisa"]},
          {"sisa": baru["sisa"], "jumlah": jumlah, "alasan": alasan})
    notifikasi.ke_customer(conn, d["customer_id"], "bon_dikoreksi",
                           f"Bon pesanan #{d['order_id']} dikurangi {rupiah(jumlah)}. Alasannya: {alasan}\n"
                           f"Sisa bonnya {rupiah(baru['sisa'])}.", ("debt", debt_id))
    return baru


def _isi_pengingat(d: dict) -> str:
    return (f"Halo Kak, bon pesanan #{d['order_id']} masih sisa {rupiah(d['sisa'])}, jatuh tempo {d['jatuh_tempo']:%d-%m-%Y}. "
            "Kalau sudah dibayar, abaikan saja pesan ini. Terima kasih.")


def buat_draf_pengingat(conn) -> int:
    w = aturan_toko()["waktu"]
    baris = conn.execute(
        "SELECT d.* FROM debts d WHERE d.sisa > 0 AND d.jatuh_tempo <= current_date + %s::int "
        "AND NOT EXISTS (SELECT 1 FROM reminders r WHERE r.debt_id=d.id "
        "  AND (r.status='draf' OR r.created_at > now() - %s))",
        (w["ingatkan_bon_hari"], timedelta(days=w["jeda_pengingat_hari"]))).fetchall()
    for d in baris:
        conn.execute("INSERT INTO reminders (debt_id, isi_draf) VALUES (%s,%s) ON CONFLICT DO NOTHING",
                     (d["id"], _isi_pengingat(d)))
    if baris:
        notifikasi.ke_admin(conn, "draf_pengingat", f"Ada {len(baris)} draf pengingat bon menunggu persetujuan.")
    return len(baris)


def setujui_pengingat(conn, user_id: int, reminder_id: int) -> dict:
    r = conn.execute("SELECT r.*, d.customer_id, d.order_id, d.sisa, d.jatuh_tempo FROM reminders r "
                     "JOIN debts d ON d.id=r.debt_id WHERE r.id=%s FOR UPDATE OF r", (reminder_id,)).fetchone()
    if not r:
        raise tidak_ada("Pengingat")
    if r["status"] != "draf":
        raise Galat("bukan_draf", "Pengingat ini sudah disetujui.")
    if r["sisa"] == 0:
        raise Galat("bon_lunas", "Bon sudah lunas, pengingat tidak perlu dikirim.")
    isi = _isi_pengingat(r)  # ditulis ulang, supaya draf lama pun menyebut sisa yang benar
    conn.execute("UPDATE reminders SET status='disetujui', isi_draf=%s WHERE id=%s", (isi, reminder_id))
    catat(conn, f"user:{user_id}", "setujui_pengingat", "reminders", reminder_id)
    # Status menjadi 'terkirim' setelah pesannya benar-benar terkirim (lihat pengirim.py).
    notifikasi.ke_customer(conn, r["customer_id"], "pengingat_bon", isi, ("reminder", reminder_id))
    return conn.execute("SELECT * FROM reminders WHERE id=%s", (reminder_id,)).fetchone()
