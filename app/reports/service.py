"""Rekap harian. Semua angka dihitung SQL, bukan LLM. Hari mengikuti zona Asia/Jakarta (diatur di koneksi)."""
from datetime import date

from app.format import angka, rupiah
from app.whatsapp.notifikasi import BELUM_DIBALAS

HARI = ">= %(t)s::date AND {k} < %(s)s::date + 1"


def _hari(kolom: str) -> str:
    return f"{kolom} {HARI.format(k=kolom)}"


def rekap(conn, tanggal: date, sampai: date | None = None) -> dict:
    """Satu hari, atau dari tanggal sampai sampai. Sisa bon, stok, dan kiriman selalu keadaan sekarang."""
    p = {"t": tanggal, "s": sampai or tanggal}

    def satu(q):
        return conn.execute(q, p).fetchone()
    penjualan = satu(
        "SELECT count(*) AS jumlah_order, coalesce(sum(total),0)::bigint AS total, "
        "coalesce(sum(total) FILTER (WHERE sumber='kasir'),0)::bigint AS kasir, "
        "coalesce(sum(total) FILTER (WHERE sumber='whatsapp'),0)::bigint AS whatsapp, "
        "coalesce(sum(ongkir),0)::bigint AS ongkir "
        f"FROM orders WHERE status='selesai' AND {_hari('selesai_pada')}")
    # Uang masuk dihitung pada hari diterima, walau belakangan direfund; refund punya baris sendiri.
    masuk = satu(
        "SELECT coalesce(sum(p.nominal_masuk) FILTER (WHERE o.metode_bayar='transfer'),0)::bigint AS transfer, "
        "coalesce(sum(p.nominal_masuk) FILTER (WHERE o.metode_bayar='toko'),0)::bigint AS toko, "
        "coalesce(sum(o.kode_unik),0)::bigint AS kode_unik, "
        "coalesce(sum(p.nominal_masuk - p.nominal),0)::bigint AS selisih_lain "
        f"FROM payments p JOIN orders o ON o.id=p.order_id WHERE {_hari('p.lunas_pada')}")
    masuk["pelunasan_bon"] = satu(f"SELECT coalesce(sum(jumlah),0)::bigint n FROM debt_payments WHERE {_hari('created_at')}")["n"]
    masuk["total"] = masuk["transfer"] + masuk["toko"] + masuk["pelunasan_bon"]
    refund = satu(f"SELECT coalesce(sum(nominal_masuk),0)::bigint n FROM payments WHERE {_hari('refund_pada')}")["n"]
    bon = satu(
        f"SELECT coalesce(sum(jumlah) FILTER (WHERE {_hari('created_at')}),0)::bigint AS baru, "
        f"(SELECT coalesce(sum(jumlah),0)::bigint FROM debt_corrections WHERE {_hari('created_at')}) AS koreksi, "
        "coalesce(sum(sisa),0)::bigint AS sisa_semua, "
        "coalesce(sum(sisa) FILTER (WHERE jatuh_tempo < current_date),0)::bigint AS lewat_jatuh_tempo FROM debts")
    menipis = conn.execute(
        "SELECT p.id AS product_id, p.nama, p.merek, p.satuan, s.jumlah_fisik - s.jumlah_ditahan AS tersedia, s.stok_minimum "
        "FROM stocks s JOIN products p ON p.id=s.product_id WHERE p.aktif "
        "AND s.jumlah_fisik - s.jumlah_ditahan < s.stok_minimum ORDER BY p.nama, p.id").fetchall()
    tertunda = conn.execute(
        "SELECT o.id AS order_id, o.status, d.jadwal FROM orders o LEFT JOIN deliveries d ON d.order_id=o.id "
        "AND d.status='dijadwalkan' WHERE o.pengambilan='antar' AND o.status='disiapkan' "
        "AND (d.jadwal IS NULL OR d.jadwal < now()) ORDER BY o.id").fetchall()
    return {"tanggal": tanggal, "penjualan": penjualan, "uang_masuk": masuk, "refund": refund, "bon": bon,
            "stok_menipis": menipis, "kiriman_tertunda": tertunda}


def teks(r: dict) -> str:
    p, m, b = r["penjualan"], r["uang_masuk"], r["bon"]
    baris = [
        f"Rekap {r['tanggal']:%d-%m-%Y}",
        f"Penjualan selesai: {p['jumlah_order']} order, {rupiah(p['total'])}",
        f"Uang masuk: {rupiah(m['total'])} (transfer {rupiah(m['transfer'])}, toko {rupiah(m['toko'])}, "
        f"pelunasan bon {rupiah(m['pelunasan_bon'])})",
        f"Termasuk kode unik: {rupiah(m['kode_unik'])}",
        f"Refund: {rupiah(r['refund'])}",
        f"Bon baru: {rupiah(b['baru'])}, sisa semua bon: {rupiah(b['sisa_semua'])}",
        *([f"Bon dikurangi karena batal atau kesalahan toko: {rupiah(b['koreksi'])}"] if b["koreksi"] else []),
        f"Kiriman tertunda: {', '.join('#' + str(k['order_id']) for k in r['kiriman_tertunda']) or 'tidak ada'}",
        "Stok menipis: " + (", ".join(f"{s['nama']} {s['merek']} ({angka(s['tersedia'])} {s['satuan']})"
                                      for s in r["stok_menipis"]) or "tidak ada")]
    return "\n".join(baris)


def ringkasan(conn) -> dict:
    return conn.execute(
        "SELECT o.*, n.*, "
        "(SELECT count(*) FROM replacements WHERE status='diproses') AS penggantian_diproses, "
        "(SELECT count(*) FROM reminders WHERE status='draf') AS pengingat_menunggu, "
        "(SELECT count(*) FROM restock_suggestions WHERE status='draf') AS restok_menunggu, "
        "(SELECT count(*) FROM stocks s JOIN products p ON p.id=s.product_id WHERE p.aktif "
        "AND s.jumlah_fisik - s.jumlah_ditahan < s.stok_minimum) AS stok_menipis "
        "FROM (SELECT count(*) FILTER (WHERE status='menunggu_admin') AS order_menunggu_admin, "
        "count(*) FILTER (WHERE status='cek_bayar') AS bukti_bayar_perlu_dicek, "
        "count(*) FILTER (WHERE status='cek_bukti') AS bukti_kirim_perlu_dicek, "
        "count(*) FILTER (WHERE perlu_cek_mutasi) AS order_perlu_cek_mutasi FROM orders) o, "
        f"(SELECT count(*) FILTER (WHERE {BELUM_DIBALAS}) AS pertanyaan_belum_dibalas, "
        "count(*) FILTER (WHERE status_kirim='gagal') AS pesan_gagal_terkirim FROM notifications) n").fetchone()
