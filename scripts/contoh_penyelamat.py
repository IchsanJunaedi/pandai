"""Data contoh untuk halaman "Penyelamat jualan". Hanya untuk mencoba dan demo, jangan dijalankan di toko sungguhan.

Cara pakai: python -m scripts.contoh_penyelamat

Pelanggan dan barangnya bertanda "contoh", dan nomornya sengaja tidak mungkin ada (62000...), jadi tidak ada orang sungguhan
yang menerima pesan. Barang dan stok yang sudah ada tidak diubah. Hanya jalan kalau WA_MODE=simulasi.
"""
from datetime import timedelta
from decimal import Decimal

from app.config import pengaturan
from app.db import transaksi
from app.delivery import service as kirim
from app.inventory import service as gudang
from app.orders import service as order
from app.penyelamat import lepas, permintaan, sisa

ORANG = ("Asep", "Dewi", "Ujang", "Rina", "Dadang", "Yanti")
# nama, merek, kategori, spesifikasi, satuan, harga, stok, harga sisa (kosong = belum ditawarkan)
BARANG = [
    ("Keramik Lantai 40x40", "Contoh Motif Kayu", "keramik", "Keramik motif kayu cokelat, 1 dus isi 1 m2", "dus", 78000, 7, 55000),
    ("Cat Tembok Interior 5 kg", "Contoh Hijau Tosca", "cat", "Cat emulsi interior, hijau tosca, 5 kg", "kaleng", 142000, 4, None),
    ("Pompa Air 125 watt", "Contoh Sumberair", "pompa", "Pompa sumur dangkal, daya hisap 9 m", "unit", 465000, 0, None),
    ("Semen Portland 50 kg", "Contoh Tiga Gunung", "semen", "Semen portland komposit, sak 50 kg", "sak", 67000, 5, None),
]


def isi() -> None:
    if pengaturan().wa_mode != "simulasi":
        raise SystemExit("WA_MODE bukan simulasi. Data contoh tidak dibuat.")
    with transaksi() as conn:
        if conn.execute("SELECT 1 FROM customers WHERE nomor_wa='6200000000001'").fetchone():
            raise SystemExit("Data contohnya sudah ada.")
        admin = conn.execute("SELECT id FROM users WHERE role='admin' ORDER BY id LIMIT 1").fetchone()["id"]
        orang = [conn.execute("INSERT INTO customers (nomor_wa, nama) VALUES (%s,%s) RETURNING id",
                              (f"62000000000{n:02d}", f"{nama} (contoh)")).fetchone()["id"] for n, nama in enumerate(ORANG, 1)]
        produk = []
        for nama, merek, kategori, spesifikasi, satuan, harga, stok, harga_sisa in BARANG:
            pid = conn.execute("INSERT INTO products (nama, merek, kategori, spesifikasi, satuan, harga, created_at) "
                               "VALUES (%s,%s,%s,%s,%s,%s, now() - interval '120 days') RETURNING id",
                               (nama, merek, kategori, spesifikasi, satuan, harga)).fetchone()["id"]
            conn.execute("INSERT INTO stocks (product_id, jumlah_fisik) VALUES (%s,%s)", (pid, stok))
            if harga_sisa:
                sisa.tawarkan(conn, admin, pid, harga_sisa)
            produk.append(pid)

        def cari(siapa, barang, product_id, jumlah, satuan, lalu):
            m = permintaan.catat_baru(conn, orang[siapa], barang, product_id, Decimal(jumlah), satuan)
            conn.execute("UPDATE permintaan SET created_at=now() - %(l)s, diubah_pada=now() - %(l)s WHERE id=%(i)s",
                         {"l": timedelta(days=lalu), "i": m["id"]})

        def pesan(siapa, product_id, jumlah, ditanya=False):
            o = order.buat_draf(conn, orang[siapa], [{"product_id": product_id, "jumlah": jumlah}], "toko", "ambil", None)
            order._tandai_ringkasan(conn, o["id"])
            if ditanya:
                conn.execute("UPDATE orders SET ditanya_jadi_pada=now() - interval '1 hour' WHERE id=%s", (o["id"],))
            return o

        def tidak_jadi(siapa, product_id, jumlah, alasan, kata, lalu):
            o = pesan(siapa, product_id, jumlah, ditanya=True)
            order.batal_oleh_customer(conn, orang[siapa], o["id"], terapkan=True)
            lepas.catat(conn, o["id"], alasan, kata)
            conn.execute("UPDATE pesanan_lepas SET pada=now() - %s WHERE order_id=%s", (timedelta(days=lalu), o["id"]))

        def beli(siapa, product_id, jumlah, ditanya=False):
            o = pesan(siapa, product_id, jumlah, ditanya)
            order.konfirmasi(conn, orang[siapa], o["id"])
            order.setujui(conn, admin, o["id"])
            return o["id"]

        # Pompa air: dua orang menunggu, barangnya datang 3 unit, satu orang jadi beli.
        cari(0, "", produk[2], 1, "unit", 4)
        cari(3, "", produk[2], 1, "unit", 3)
        gudang.barang_masuk(conn, admin, produk[2], Decimal(3), catatan="contoh")
        pompa = beli(0, produk[2], 1)
        kirim.siapkan(conn, admin, pompa, True)
        order.serahkan(conn, admin, pompa, 500000)
        beli(1, produk[0], 5)  # 5 dari 7 dus keramik sisa
        # Pesanan yang sempat didiamkan: satu jadi setelah ditanya lagi, empat tidak jadi.
        beli(4, produk[2], 1, ditanya=True)
        tidak_jadi(5, produk[1], 2, "ongkir", "ga jadi kak, ongkirnya kemahalan padahal deket", 1)
        tidak_jadi(3, produk[1], 1, "ongkir", "ongkirnya mahal, ga jadi dulu", 3)
        tidak_jadi(2, produk[3], 4, "beli_lain", "udah dapet di toko sebelah", 2)
        tidak_jadi(1, produk[1], 1, "tidak_menjawab", None, 0)
        # Yang masih menunggu.
        cari(0, "", produk[3], 50, "sak", 1)
        cari(4, "", produk[3], 20, "sak", 0)
        for siapa, jumlah, lalu in ((1, 1, 5), (2, 2, 2), (5, 1, 0)):
            cari(siapa, "shower mandi (contoh)", None, jumlah, "buah", lalu)
        cari(2, "toren stainless 1100 liter (contoh)", None, 1, "unit", 1)
    print("Data contoh dibuat. Buka halaman Penyelamat jualan.")


if __name__ == "__main__":
    isi()
