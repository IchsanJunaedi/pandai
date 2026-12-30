"""Jalan pintas untuk menyiapkan order di status tertentu."""
from datetime import datetime, timedelta, timezone

from app.delivery import service as kirim
from app.orders import service as order
from app.payments import service as bayar

ADMIN, SUPIR1, SUPIR2 = 1, 2, 3


def customer(db, nomor="6281111111111"):
    with db() as c:
        return c.execute("INSERT INTO customers (nomor_wa) VALUES (%s) ON CONFLICT (nomor_wa) "
                         "DO UPDATE SET nomor_wa=excluded.nomor_wa RETURNING id", (nomor,)).fetchone()["id"]


def draf(db, cid, jumlah=10, metode="transfer", pengambilan="antar", produk=1):
    with db() as c:
        o = order.buat_draf(c, cid, [{"product_id": produk, "jumlah": jumlah}], metode, pengambilan, "Jl. Tes 1")
        order._tandai_ringkasan(c, o["id"])
        return o["id"]


def terkonfirmasi(db, cid, **k):
    oid = draf(db, cid, **k)
    with db() as c:
        order.konfirmasi(c, cid, oid)
    return oid


def disetujui(db, cid, **k):
    oid = terkonfirmasi(db, cid, **k)
    setujui(db, cid, oid)
    return oid


def setujui(db, cid, oid):
    """Ongkir memakai tarif pengaturan. Bon yang diantar perlu persetujuan customer sekali lagi atas ongkirnya."""
    with db() as c:
        o = c.execute("SELECT * FROM orders WHERE id=%s", (oid,)).fetchone()
        ongkir = tarif(c, oid) if o["pengambilan"] == "antar" else None
        if order.setujui(c, ADMIN, oid, ongkir)["status"] == "draf":
            order.konfirmasi(c, cid, oid)
            order.setujui(c, ADMIN, oid)


def tarif(c, oid):
    return order.hitung_ongkir(c, c.execute("SELECT i.jumlah, p.berat_kg FROM order_items i JOIN products p "
                                            "ON p.id=i.product_id WHERE order_id=%s", (oid,)).fetchall(), "antar")


def lunas(db, cid, ref=None, **k):
    oid = disetujui(db, cid, **k)
    with db() as c:
        bayar.tandai_lunas(c, ADMIN, oid, nominal(c, oid), ref or f"REF{oid}")
    return oid


def dikirim(db, oid, supir=SUPIR1):
    with db() as c:
        kirim.siapkan(c, ADMIN, oid, True, supir, datetime.now(timezone.utc) + timedelta(hours=1))
        did = c.execute("SELECT max(id) i FROM deliveries WHERE order_id=%s", (oid,)).fetchone()["i"]
        kirim.berangkat(c, supir, did)
    return did


def nominal(c, oid):
    return c.execute("SELECT nominal n FROM payments WHERE order_id=%s", (oid,)).fetchone()["n"]


def status(db, oid):
    with db() as c:
        return c.execute("SELECT status s FROM orders WHERE id=%s", (oid,)).fetchone()["s"]


def stok(db, pid=1):
    with db() as c:
        s = c.execute("SELECT * FROM stocks WHERE product_id=%s", (pid,)).fetchone()
        return int(s["jumlah_fisik"]), int(s["jumlah_ditahan"])
