"""Teks ringkasan, tagihan, dan nota. Semua angka dari database, tidak ada yang ditulis LLM."""
from app.config import ZONA, aturan_toko, pengaturan
from app.format import angka, bulat, rupiah

METODE = {"transfer": "Transfer/QR", "bon": "Bon", "toko": "Bayar di toko"}


def daftar_item(conn, order_id: int) -> list[dict]:
    return conn.execute(
        "SELECT i.product_id, p.nama, p.merek, p.satuan, i.jumlah, i.harga_satuan, i.harga_khusus "
        "FROM order_items i JOIN products p ON p.id=i.product_id WHERE i.order_id=%s ORDER BY i.id",
        (order_id,)).fetchall()


def teks_ongkir(o: dict) -> str:
    return rupiah(o["ongkir"]) if o["ongkir_diisi"] else "dihitung admin sesuai jarak"


def _rincian(conn, o: dict) -> str:
    baris = [f"- {i['nama']} ({i['merek']}) {angka(i['jumlah'])} {i['satuan']} x {rupiah(i['harga_satuan'])} "
             f"= {rupiah(bulat(i['jumlah'] * i['harga_satuan']))}" for i in daftar_item(conn, o["id"])]
    if o["pengambilan"] == "antar":
        baris.append(f"Ongkir: {teks_ongkir(o)}")
    baris.append(f"Total{'' if o['ongkir_diisi'] else ' barang'}: {rupiah(o['total'])}")
    return "\n".join(baris)


def ringkasan(conn, o: dict) -> str:
    kirim = f"Diantar ke: {o['alamat']}" if o["pengambilan"] == "antar" else "Diambil sendiri di toko"
    return (f"Pesanan #{o['id']}\n{_rincian(conn, o)}\n{kirim}\nPembayaran: {METODE[o['metode_bayar']]}\n\n"
            f"Kalau sudah cocok, balas SETUJU #{o['id']}. "
            f"{'Nanti dicek admin dulu.' if o['ongkir_diisi'] else 'Nanti admin mengabari ongkir dan totalnya.'}")


def tagihan(o: dict, nominal: int, link: str | None = None) -> str:
    p = pengaturan()
    qris = f"\nQRIS: {p.qris_url}" if p.qris_url else ""
    jam = aturan_toko()["waktu"]["batas_jam"]
    bukti = (f"Kalau sudah, kirim foto buktinya lewat link ini (berlaku {jam} jam, jangan dibagikan):\n{link}" if link else
             "Kalau sudah, kirim foto buktinya ke sini.")
    rinci = (f"Barang {rupiah(o['total'] - o['ongkir'])} + ongkir {rupiah(o['ongkir'])} = {rupiah(o['total'])}\n"
             if o["pengambilan"] == "antar" else "")
    lebih = f" (lebih {rupiah(o['kode_unik'])} supaya gampang dicek)" if o["kode_unik"] else ""
    return (f"Pesanan #{o['id']} sudah disetujui, Kak.\n{rinci}\nTransfer pas {rupiah(nominal)} ya{lebih}, ke:\n"
            f"{p.info_rekening}{qris}\n\n{bukti}")


def _status_bon(conn, o: dict) -> str:
    d = conn.execute("SELECT jumlah, sisa FROM debts WHERE order_id=%s", (o["id"],)).fetchone()
    if o["status"] == "batal":
        return "BATAL"
    if not d or d["sisa"] == d["jumlah"]:
        return "BON"
    return f"BON, sudah dibayar {rupiah(d['jumlah'] - d['sisa'])}, sisa {rupiah(d['sisa'])}" if d["sisa"] else "LUNAS"


def nota(conn, o: dict) -> str:
    bayar = conn.execute("SELECT nominal_masuk, status FROM payments WHERE order_id=%s", (o["id"],)).fetchone()
    lunas = bayar and bayar["status"] == "lunas"
    status = f"LUNAS, diterima {rupiah(bayar['nominal_masuk'])}" if lunas else (
        _status_bon(conn, o) if o["metode_bayar"] == "bon" else "UANG DIKEMBALIKAN" if bayar and bayar["status"] == "refund" else "BELUM LUNAS")
    kode = f"\nKode unik: {rupiah(o['kode_unik'])}" if o["kode_unik"] else ""
    waktu = (o["selesai_pada"] or o["created_at"]).astimezone(ZONA)
    return (f"NOTA {aturan_toko()['nama_toko']}\nNo. {o['id']} | {waktu:%d-%m-%Y %H:%M}\n"
            f"{_rincian(conn, o)}{kode}\nPembayaran: {METODE[o['metode_bayar']]} ({status})")
