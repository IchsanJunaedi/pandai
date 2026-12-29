"""Mesin status order. SEMUA perubahan status lewat pindah(); tidak ada UPDATE status di tempat lain."""
from datetime import datetime, timedelta

from psycopg import sql

from app.audit import catat
from app.config import ZONA, aturan_toko
from app.debts import service as bon
from app.galat import Galat, tidak_ada
from app.inventory import service as stok

TRANSISI = {
    "draf": {"menunggu_admin", "batal"},
    "menunggu_admin": {"menunggu_bayar", "disiapkan", "draf", "batal"},  # ke draf = diubah admin
    "menunggu_bayar": {"cek_bayar", "batal"},
    "cek_bayar": {"disiapkan", "menunggu_bayar", "batal"},               # kembali = bukti ditolak
    "disiapkan": {"dikirim", "selesai", "batal"},
    "dikirim": {"cek_bukti"},
    "cek_bukti": {"selesai", "disiapkan", "batal"},
    "batal": {"disiapkan"},                                              # uang masuk setelah batal
    "selesai": set(),
}
MENAHAN_STOK = {"menunggu_admin", "menunggu_bayar", "cek_bayar", "disiapkan", "dikirim", "cek_bukti"}
PUNYA_BATAS_WAKTU = {"menunggu_admin", "menunggu_bayar"}


def ambil(conn, order_id: int) -> dict:
    """Ambil order sambil mengunci barisnya sampai transaksi selesai."""
    o = conn.execute("SELECT * FROM orders WHERE id=%s FOR UPDATE", (order_id,)).fetchone()
    if not o:
        raise tidak_ada("Order")
    return o


def wajib_status(order: dict, *boleh: str) -> None:
    if order["status"] not in boleh:
        raise Galat("status_tidak_sesuai",
                    f"Order #{order['id']} berstatus {order['status']}; aksi ini hanya untuk {', '.join(boleh)}.")


def _boleh(o: dict, ke: str) -> bool:
    dari = o["status"]
    if ke not in TRANSISI[dari]:
        return False
    if dari == "menunggu_admin" and ke in ("menunggu_bayar", "disiapkan"):
        return (ke == "menunggu_bayar") == (o["metode_bayar"] == "transfer")
    if dari == "batal":
        return o["metode_bayar"] == "transfer"
    if ke == "dikirim":
        return o["pengambilan"] == "antar"
    if dari == "disiapkan" and ke == "selesai":
        return o["pengambilan"] == "ambil"
    return True


def pindah(conn, order: dict, ke: str, aktor: str, **kolom) -> dict:
    """Pindahkan status order yang SUDAH dikunci lewat ambil(). Efek stok dan bon ikut di sini,
    jadi tidak mungkin status berubah tanpa stoknya ikut berubah."""
    dari = order["status"]
    if not _boleh(order, ke):
        raise Galat("transisi_ilegal", f"Order #{order['id']} tidak bisa pindah dari {dari} ke {ke}.")

    if ke == "selesai":
        user_id = int(aktor.split(":")[1]) if aktor.startswith("user:") else None
        stok.potong(conn, order["id"], user_id)
        if order["metode_bayar"] == "bon":
            sudah_ada = conn.execute("SELECT 1 FROM debts WHERE order_id=%s", (order["id"],)).fetchone()
            if not sudah_ada:
                bon.catat_utang(conn, order)
    elif ke in MENAHAN_STOK and dari not in MENAHAN_STOK:
        stok.tahan(conn, order["id"])
    elif dari in MENAHAN_STOK and ke not in MENAHAN_STOK:
        stok.lepas(conn, order["id"])

    ubah = {"status": ke, **kolom}
    if ke != "cek_bayar":  # di cek_bayar, batas 24 jam tetap berjalan sampai lunas
        ubah |= {"batas_waktu": None, "pengingat_dikirim": False}
    if ke in PUNYA_BATAS_WAKTU:
        ubah["batas_waktu"] = datetime.now(ZONA) + timedelta(hours=aturan_toko()["waktu"]["batas_jam"])
    if ke == "selesai":
        ubah["selesai_pada"] = datetime.now(ZONA)
    kolom_sql = sql.SQL(", ").join(sql.SQL("{}=%s").format(sql.Identifier(k)) for k in ubah)
    baru = conn.execute(sql.SQL("UPDATE orders SET {} WHERE id=%s RETURNING *").format(kolom_sql),
                        [*ubah.values(), order["id"]]).fetchone()
    catat(conn, aktor, "pindah_status", "orders", order["id"], {"status": dari}, {"status": ke, **kolom})
    return baru
