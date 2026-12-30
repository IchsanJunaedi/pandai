"""Semua endpoint di sini khusus admin. Aturannya ada di modul orders, payments, dan delivery."""
from fastapi import APIRouter

from app.api import skema as s
from app.auth.akses import Admin
from app.db import transaksi
from app.debts import service as bon
from app.delivery import estimasi
from app.delivery import service as kirim
from app.galat import tidak_ada
from app.orders import nota, service
from app.payments import link
from app.payments import service as bayar

router = APIRouter(prefix="/orders", tags=["Order (admin)"])


@router.get("", response_model=s.Halaman[s.Order])
def daftar(_: Admin, p: s.Paginasi, status: s.StatusOrder | None = None, customer_id: int | None = None,
           perlu_cek_mutasi: bool | None = None):
    with transaksi() as conn:
        return s.halaman(conn, p, "SELECT * FROM orders WHERE (%s::text IS NULL OR status=%s) "
                         "AND (%s::bigint IS NULL OR customer_id=%s) AND (%s::boolean IS NULL OR perlu_cek_mutasi=%s)",
                         (status, status, customer_id, customer_id, perlu_cek_mutasi, perlu_cek_mutasi))


@router.get("/{id}", response_model=s.OrderDetail)
def detail(id: s.Id, _: Admin):
    with transaksi() as conn:
        o = conn.execute("SELECT * FROM orders WHERE id=%s", (id,)).fetchone()
        if not o:
            raise tidak_ada("Order")
        cid = o["customer_id"]
        antar = o["pengambilan"] == "antar" and o["status"] not in ("selesai", "batal")
        toko = estimasi.titik_toko(conn) if antar else None
        isi = {
            **o,
            "items": nota.daftar_item(conn, id),
            "customer": conn.execute("SELECT id, nomor_wa, nama FROM customers WHERE id=%s", (cid,)).fetchone(),
            "bon": bon.ringkasan(conn, cid, o) if cid and o["metode_bayar"] == "bon" else None,
            "utang": conn.execute("SELECT jumlah, sisa, jatuh_tempo FROM debts WHERE order_id=%s", (id,)).fetchone(),
            "saran_ongkir": service.saran_ongkir(conn, o) if antar and o["status"] == "menunggu_admin" else None,
            "pembayaran": conn.execute("SELECT * FROM payments WHERE order_id=%s", (id,)).fetchone(),
            "pengiriman": conn.execute("SELECT * FROM deliveries WHERE order_id=%s ORDER BY id", (id,)).fetchall(),
            "riwayat": conn.execute("SELECT * FROM audit_logs WHERE entitas='orders' AND entitas_id=%s ORDER BY id",
                                    (id,)).fetchall(),
        }
    return {**isi, "perjalanan": estimasi.perjalanan(o["alamat"], toko)}  # di luar transaksi, karena menunggu layanan rute


@router.get("/{id}/nota", response_model=s.Nota)
def lihat_nota(id: s.Id, _: Admin):
    with transaksi() as conn:
        o = conn.execute("SELECT * FROM orders WHERE id=%s", (id,)).fetchone()
        if not o:
            raise tidak_ada("Order")
        return {"nota": nota.nota(conn, o)}


@router.post("/{id}/nota/kirim")
def kirim_nota(id: s.Id, admin: Admin, isi: s.KirimNota | None = None):
    """Kirim teks nota order ke WhatsApp pelanggan (atau nomor tujuan yang diberikan)."""
    from app.audit import catat
    from app.galat import Galat
    from app.whatsapp import notifikasi
    from app.whatsapp.webhook import normalkan_nomor

    with transaksi() as conn:
        o = conn.execute("SELECT * FROM orders WHERE id=%s", (id,)).fetchone()
        if not o:
            raise tidak_ada("Order")
        tujuan = normalkan_nomor(isi.nomor_wa) if isi and isi.nomor_wa else None
        if isi and isi.nomor_wa and not tujuan:
            raise Galat("nomor_tidak_valid", "Format nomor WhatsApp tidak valid. Contoh: 6281234567890.")
        if not tujuan and o["customer_id"]:
            c = conn.execute("SELECT nomor_wa FROM customers WHERE id=%s", (o["customer_id"],)).fetchone()
            tujuan = c["nomor_wa"] if c else None
        if not tujuan:
            raise Galat("nomor_kosong", "Order ini belum memiliki nomor WhatsApp. Masukkan nomor tujuan terlebih dahulu.")
        teks = nota.nota(conn, o)
        notifikasi._antrekan(conn, tujuan, "nota", notifikasi.format_wa(teks) + notifikasi.footer(), o["customer_id"], ("order", id))
        catat(conn, f"user:{admin['id']}", "kirim_nota", "orders", id, None, {"tujuan": tujuan})
        return {"ok": True, "tujuan": tujuan}


@router.post("/{id}/setujui", response_model=s.Order)
def setujui(id: s.Id, admin: Admin, isi: s.SetujuiOrder | None = None):
    """Harga dan ongkir terkunci. Untuk transfer, tagihan dengan kode unik dikirim ke customer. Untuk bon yang ongkirnya baru
    diisi atau berubah, order kembali ke draf sampai customer menyetujui totalnya."""
    with transaksi() as conn:
        return service.setujui(conn, admin["id"], id, isi.ongkir if isi else None)


@router.post("/{id}/tolak", response_model=s.Order)
def tolak(id: s.Id, isi: s.Alasan, admin: Admin):
    with transaksi() as conn:
        return service.tolak(conn, admin["id"], id, isi.alasan)


@router.post("/{id}/ubah", response_model=s.Order)
def ubah(id: s.Id, isi: s.UbahOrder, admin: Admin):
    """Order kembali ke draf sampai customer mengonfirmasi ulang."""
    with transaksi() as conn:
        return service.ubah(conn, admin["id"], id, [i.model_dump() for i in isi.items] if isi.items else None,
                            isi.ongkir, isi.metode_bayar, isi.pengambilan, isi.alamat, isi.catatan)


@router.post("/{id}/batal", response_model=s.Order)
def batal(id: s.Id, isi: s.BatalOrder, admin: Admin):
    with transaksi() as conn:
        return service.batal_oleh_admin(conn, admin["id"], id, isi.alasan, isi.sudah_cek_mutasi)


@router.post("/{id}/pembayaran/lunas", response_model=s.Order)
def lunas(id: s.Id, isi: s.Lunas, admin: Admin):
    """Setelah mencocokkan mutasi. Juga mengaktifkan lagi order batal yang uangnya telat masuk, kalau stok ada."""
    with transaksi() as conn:
        return bayar.tandai_lunas(conn, admin["id"], id, **isi.model_dump())


@router.post("/{id}/pembayaran/tolak", response_model=s.Order)
def tolak_bayar(id: s.Id, isi: s.Alasan, admin: Admin):
    with transaksi() as conn:
        return bayar.tolak_bukti(conn, admin["id"], id, isi.alasan)


@router.post("/{id}/pembayaran/link", response_model=s.Order)
def link_baru(id: s.Id, admin: Admin):
    """Kirim link upload bukti yang baru ke customer. Link lama mati. Butuh PUBLIC_BASE_URL."""
    with transaksi() as conn:
        return link.kirim_ulang(conn, admin["id"], id)


@router.post("/{id}/pembayaran/refund", response_model=s.Order)
def refund(id: s.Id, isi: s.Refund, admin: Admin):
    """Mencatat keputusan; uang dikembalikan manual oleh admin."""
    with transaksi() as conn:
        return bayar.refund(conn, admin["id"], id, **isi.model_dump())


@router.post("/{id}/siapkan", response_model=s.Order)
def siapkan(id: s.Id, isi: s.Siapkan, admin: Admin):
    with transaksi() as conn:
        return kirim.siapkan(conn, admin["id"], id, **isi.model_dump())


@router.post("/{id}/serahkan", response_model=s.OrderDiserahkan)
def serahkan(id: s.Id, isi: s.Serahkan, admin: Admin):
    """Khusus ambil sendiri."""
    with transaksi() as conn:
        return service.serahkan(conn, admin["id"], id, isi.uang_diterima)


@router.post("/{id}/bukti/terima", response_model=s.Order)
def bukti_terima(id: s.Id, admin: Admin):
    with transaksi() as conn:
        return kirim.terima_bukti(conn, admin["id"], id)


@router.post("/{id}/bukti/gagal", response_model=s.Order)
def bukti_gagal(id: s.Id, isi: s.KeputusanGagal, admin: Admin):
    with transaksi() as conn:
        return kirim.putuskan_gagal(conn, admin["id"], id, isi.aksi, isi.alasan, isi.barang_sudah_dicek)
