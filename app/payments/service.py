"""Pembayaran transfer/QR. Hanya admin yang bisa menandai lunas, setelah mencocokkan mutasi."""
import secrets

from psycopg.errors import UniqueViolation

from app.audit import catat
from app.format import rupiah
from app.galat import Galat
from app.orders.status import ambil, pindah, wajib_status
from app.whatsapp import notifikasi


KODE_KECIL = 99  # supaya tambahan yang ditanggung customer paling banyak Rp99


def pilih_kode_unik(conn, total: int) -> int:
    """Kode 1..99 supaya total+kode tidak sama dengan order aktif atau order 7 hari terakhir.

    Kode 100..999 hanya dipakai kalau semua kode kecil untuk total ini sedang terpakai."""
    conn.execute("SELECT pg_advisory_xact_lock(724002)")  # dua persetujuan bersamaan harus antre
    terpakai = {r["nominal"] for r in conn.execute(
        "SELECT p.nominal FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.kode_unik IS NOT NULL "
        "AND p.nominal BETWEEN %s AND %s AND (o.status NOT IN ('selesai','batal') "
        "  OR greatest(o.created_at, p.created_at) > now() - interval '7 days')", (total + 1, total + 999))}
    bebas = [k for k in range(1, 1000) if total + k not in terpakai]
    if not bebas:
        raise Galat("kode_unik_habis", "Semua kode unik untuk total ini sedang dipakai. Ubah ongkir atau coba lagi nanti.")
    return secrets.choice([k for k in bebas if k <= KODE_KECIL] or bebas)


def sudah_lunas(conn, order_id: int) -> bool:
    return conn.execute("SELECT 1 FROM payments WHERE order_id=%s AND status='lunas'", (order_id,)).fetchone() is not None


def _ambil_bayar(conn, order_id: int) -> dict:
    p = conn.execute("SELECT * FROM payments WHERE order_id=%s FOR UPDATE", (order_id,)).fetchone()
    if not p:
        raise Galat("tidak_ada_tagihan", "Order ini tidak punya tagihan transfer.")
    return p


def terima_bukti(conn, order_id: int, path: str) -> dict:
    """Foto dari customer. Ini BUKAN tanda lunas. Bukti yang sedang dicek tidak bisa ditimpa."""
    o = ambil(conn, order_id)
    wajib_status(o, "menunggu_bayar")
    p = _ambil_bayar(conn, order_id)
    conn.execute("UPDATE payments SET status='bukti_masuk', bukti_path=%s WHERE id=%s", (path, p["id"]))
    o = pindah(conn, o, "cek_bayar", f"customer:{o['customer_id']}")
    notifikasi.ke_admin(conn, "cek_pembayaran", f"Bukti bayar order #{order_id} masuk. Cocokkan {rupiah(p['nominal'])} "
                        "di mutasi rekening.", o["customer_id"], ("order", order_id), path)
    return o


def _catat_masuk(conn, p: dict, admin_id: int, nominal: int, ref: str, catatan: str | None, status: str) -> None:
    ref = " ".join(ref.upper().split())
    try:
        conn.execute(
            "UPDATE payments SET status=%s, nominal_masuk=%s, ref_mutasi=%s, diverifikasi_oleh=%s, catatan=%s, "
            "lunas_pada=now() WHERE id=%s", (status, nominal, ref, admin_id, catatan, p["id"]))
    except UniqueViolation:
        raise Galat("ref_mutasi_dipakai", "Referensi mutasi ini sudah dipakai order lain.") from None
    catat(conn, f"user:{admin_id}", f"pembayaran_{status}", "payments", p["id"], {"status": p["status"]},
          {"status": status, "nominal_masuk": nominal, "ref_mutasi": ref, "catatan": catatan})


def tandai_lunas(conn, admin_id: int, order_id: int, nominal_masuk: int, ref_mutasi: str,
                 terima_selisih=False, catatan: str | None = None) -> dict:
    """Berlaku juga untuk order batal yang uangnya telat masuk: order aktif lagi kalau stoknya ada."""
    o = ambil(conn, order_id)
    wajib_status(o, "menunggu_bayar", "cek_bayar", "batal")
    p = _ambil_bayar(conn, order_id)
    if p["status"] in ("lunas", "refund"):
        raise Galat("sudah_diproses", f"Pembayaran order ini sudah berstatus {p['status']}.")
    if nominal_masuk != p["nominal"] and not (terima_selisih and catatan):
        raise Galat("nominal_beda", f"Tagihan {rupiah(p['nominal'])}, uang masuk {rupiah(nominal_masuk)}. "
                                    "Kalau tetap diterima, kirim terima_selisih=true dan catatan.")
    _catat_masuk(conn, p, admin_id, nominal_masuk, ref_mutasi, catatan, "lunas")
    aktor = f"user:{admin_id}"
    if o["status"] == "menunggu_bayar":  # uang ditemukan di mutasi walau customer belum kirim foto
        o = pindah(conn, o, "cek_bayar", aktor)
    o = pindah(conn, o, "disiapkan", aktor, perlu_cek_mutasi=False, alasan_batal=None)
    notifikasi.ke_customer(conn, o["customer_id"], "pembayaran_lunas",
                           f"Pembayaran pesanan #{order_id} sudah masuk. Terima kasih, Kak, barangnya kami siapkan. "
                           f"Kalau perlu nota, balas NOTA {order_id}.", ("order", order_id))
    return o


def tolak_bukti(conn, admin_id: int, order_id: int, alasan: str) -> dict:
    o = ambil(conn, order_id)
    wajib_status(o, "cek_bayar")
    p = _ambil_bayar(conn, order_id)
    conn.execute("UPDATE payments SET status='ditolak', diverifikasi_oleh=%s, catatan=%s WHERE id=%s",
                 (admin_id, alasan, p["id"]))
    catat(conn, f"user:{admin_id}", "tolak_bukti_bayar", "payments", p["id"], {"status": p["status"]},
          {"status": "ditolak", "alasan": alasan})
    # Batas bayarnya dimulai lagi, jadi tandanya ikut dihapus. Kalau tidak, lewat batas berikutnya tidak dikabarkan.
    o = pindah(conn, o, "menunggu_bayar", f"user:{admin_id}", perlu_cek_mutasi=False)
    from app.payments import link  # di sini supaya tidak impor melingkar
    url = link.buat(conn, order_id)
    ulang = f"Kirim lagi bukti yang benar lewat link baru ini ya:\n{url}" if url else "Kirim lagi bukti yang benar ke sini ya."
    notifikasi.ke_customer(conn, o["customer_id"], "pembayaran_ditolak",
                           f"Bukti bayar pesanan #{order_id} belum bisa diterima, Kak. Alasannya: {alasan}\n"
                           f"Tagihannya tetap {rupiah(p['nominal'])}. {ulang}", ("order", order_id))
    return o


def refund(conn, admin_id: int, order_id: int, alasan: str, kesalahan_toko: bool,
           nominal_masuk: int | None = None, ref_mutasi: str | None = None) -> dict:
    """Mencatat keputusan refund. Uangnya sendiri dikembalikan manual oleh admin.
    - Sudah lunas: hanya untuk kesalahan toko, dan barang tidak sedang di jalan.
    - Order batal yang uangnya telat masuk: wajib isi nominal dan ref mutasi."""
    o = ambil(conn, order_id)
    p = _ambil_bayar(conn, order_id)
    if p["status"] == "refund":
        raise Galat("sudah_diproses", "Pembayaran ini sudah direfund.")
    if p["status"] == "lunas":
        if not kesalahan_toko:
            raise Galat("bukan_kesalahan_toko", "Refund setelah lunas hanya untuk kesalahan toko.")
        wajib_status(o, "disiapkan", "selesai")
        if conn.execute("SELECT 1 FROM replacements WHERE order_id=%s AND status='diproses'", (order_id,)).fetchone():
            raise Galat("penggantian_berjalan", "Barang pengganti sedang diproses. Batalkan dulu kalau mau refund.")
        if conn.execute("SELECT 1 FROM replacements WHERE order_id=%s AND status='selesai'", (order_id,)).fetchone():
            raise Galat("sudah_diganti", "Barang order ini sudah diganti, jadi uangnya tidak bisa dikembalikan juga. "
                                         "Kalau penggantinya bermasalah, buat penggantian lagi.")
    else:
        wajib_status(o, "batal")
        if not nominal_masuk or not ref_mutasi:
            raise Galat("data_mutasi_kurang", "Isi nominal_masuk dan ref_mutasi dari mutasi rekening.", 422)
        _catat_masuk(conn, p, admin_id, nominal_masuk, ref_mutasi, alasan, "refund")
    jumlah = conn.execute("UPDATE payments SET status='refund', refund_pada=now(), catatan=%s WHERE id=%s "
                          "RETURNING nominal_masuk", (alasan, p["id"])).fetchone()["nominal_masuk"]
    catat(conn, f"user:{admin_id}", "refund", "payments", p["id"], {"status": p["status"]},
          {"status": "refund", "nominal": jumlah, "alasan": alasan})
    if o["status"] == "disiapkan":
        from app.orders.service import batalkan  # di sini supaya tidak impor melingkar
        o = batalkan(conn, o, f"user:{admin_id}", alasan)
    notifikasi.ke_customer(conn, o["customer_id"], "refund",
                           f"Uang pesanan #{order_id} sebesar {rupiah(jumlah)} dikembalikan. Alasannya: {alasan}",
                           ("order", order_id))
    return o
