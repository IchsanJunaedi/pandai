"""Bon (utang customer)."""
from datetime import timedelta

from app.audit import catat
from app.config import aturan_toko
from app.format import rupiah
from app.galat import Galat, tidak_ada
from app.whatsapp import notifikasi


def ringkasan(conn, customer_id: int) -> dict:
    """Bahan keputusan admin. Sistem tidak menolak bon otomatis, hanya memberi peringatan."""
    r = conn.execute(
        "SELECT c.limit_bon, coalesce(sum(d.sisa),0)::bigint AS tunggakan, "
        "coalesce(sum(d.sisa) FILTER (WHERE d.jatuh_tempo < current_date),0)::bigint AS lewat_jatuh_tempo "
        "FROM customers c LEFT JOIN debts d ON d.customer_id=c.id WHERE c.id=%s GROUP BY c.id",
        (customer_id,)).fetchone()
    return dict(r)


def catat_utang(conn, order: dict) -> None:
    hari = aturan_toko()["waktu"]["jatuh_tempo_hari"]
    conn.execute("INSERT INTO debts (customer_id, order_id, jumlah, sisa, jatuh_tempo) "
                 "VALUES (%s,%s,%s,%s,current_date + %s::int)",
                 (order["customer_id"], order["id"], order["total"], order["total"], hari))


def bayar(conn, user_id: int, debt_id: int, jumlah: int) -> dict:
    d = conn.execute("SELECT * FROM debts WHERE id=%s FOR UPDATE", (debt_id,)).fetchone()
    if not d:
        raise tidak_ada("Bon")
    if jumlah > d["sisa"]:
        raise Galat("melebihi_sisa", f"Sisa bon {rupiah(d['sisa'])}, pembayaran tidak boleh lebih.")
    conn.execute("INSERT INTO debt_payments (debt_id, jumlah, user_id) VALUES (%s,%s,%s)", (debt_id, jumlah, user_id))
    baru = conn.execute("UPDATE debts SET sisa = sisa - %s WHERE id=%s RETURNING *", (jumlah, debt_id)).fetchone()
    catat(conn, f"user:{user_id}", "bayar_bon", "debts", debt_id, {"sisa": d["sisa"]}, {"sisa": baru["sisa"]})
    notifikasi.ke_customer(conn, d["customer_id"], "bon_dibayar",
                           f"Pembayaran bon {rupiah(jumlah)} untuk order #{d['order_id']} sudah kami catat. "
                           f"Sisa: {rupiah(baru['sisa'])}.", ("debt", debt_id))
    return baru


def buat_draf_pengingat(conn) -> int:
    w = aturan_toko()["waktu"]
    baris = conn.execute(
        "SELECT d.* FROM debts d WHERE d.sisa > 0 AND d.jatuh_tempo <= current_date + %s::int "
        "AND NOT EXISTS (SELECT 1 FROM reminders r WHERE r.debt_id=d.id "
        "  AND (r.status='draf' OR r.created_at > now() - %s))",
        (w["ingatkan_bon_hari"], timedelta(days=w["jeda_pengingat_hari"]))).fetchall()
    for d in baris:
        conn.execute("INSERT INTO reminders (debt_id, isi_draf) VALUES (%s,%s) ON CONFLICT DO NOTHING", (
            d["id"], f"Halo, kami mengingatkan bon order #{d['order_id']} dengan sisa {rupiah(d['sisa'])}, "
                     f"jatuh tempo {d['jatuh_tempo']:%d-%m-%Y}. Abaikan pesan ini kalau sudah membayar. Terima kasih."))
    if baris:
        notifikasi.ke_admin(conn, "draf_pengingat", f"Ada {len(baris)} draf pengingat bon menunggu persetujuan.")
    return len(baris)


def setujui_pengingat(conn, user_id: int, reminder_id: int) -> dict:
    r = conn.execute("SELECT r.*, d.customer_id, d.sisa FROM reminders r JOIN debts d ON d.id=r.debt_id "
                     "WHERE r.id=%s FOR UPDATE OF r", (reminder_id,)).fetchone()
    if not r:
        raise tidak_ada("Pengingat")
    if r["status"] != "draf":
        raise Galat("bukan_draf", "Pengingat ini sudah disetujui.")
    if r["sisa"] == 0:
        raise Galat("bon_lunas", "Bon sudah lunas, pengingat tidak perlu dikirim.")
    conn.execute("UPDATE reminders SET status='disetujui' WHERE id=%s", (reminder_id,))
    catat(conn, f"user:{user_id}", "setujui_pengingat", "reminders", reminder_id)
    # Status menjadi 'terkirim' setelah pesannya benar-benar terkirim (lihat pengirim.py).
    notifikasi.ke_customer(conn, r["customer_id"], "pengingat_bon", r["isi_draf"], ("reminder", reminder_id))
    return conn.execute("SELECT * FROM reminders WHERE id=%s", (reminder_id,)).fetchone()
