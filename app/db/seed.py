"""Data awal: 1 admin, 2 supir, 25 produk bermerek FIKTIF. Aman dijalankan ulang.

Cara pakai: python -m app.db.seed
"""
from argon2 import PasswordHasher

from app.config import pengaturan
from app.db import transaksi

# nama, merek, kategori, spesifikasi, kegunaan, satuan, berat_kg, harga, stok, stok_minimum
PRODUK = [
    ("Semen Portland 50 kg", "Garudaku", "semen", "Semen portland komposit, sak 50 kg", "Cor, pasangan bata, plester", "sak", 50, 68000, 200, 40),
    ("Semen Portland 50 kg", "Batukokoh", "semen", "Semen portland pozolan, sak 50 kg", "Pasangan bata, plester, acian", "sak", 50, 64000, 150, 40),
    ("Semen Portland 40 kg", "Garudaku", "semen", "Semen portland komposit, sak 40 kg", "Cor, pasangan bata, plester", "sak", 40, 56000, 120, 30),
    ("Semen Putih 40 kg", "Salju Jaya", "semen", "Semen putih, sak 40 kg", "Nat keramik dan acian dekoratif", "sak", 40, 98000, 30, 10),
    ("Perekat Bata Ringan 40 kg", "Rekatindo", "semen", "Mortar perekat tipis 3 mm, sak 40 kg", "Memasang bata ringan", "sak", 40, 82000, 60, 15),
    ("Bata Merah", "Tanah Priangan", "bata", "Ukuran sekitar 20x10x5 cm, dibakar", "Dinding", "buah", 1.5, 900, 10000, 2000),
    ("Bata Ringan 60x20x10", "Ringanblok", "bata", "Bata ringan AAC tebal 10 cm", "Dinding non-struktural", "buah", 7.5, 9500, 1200, 200),
    ("Batako Press 40x20x10", "Pressindo", "bata", "Batako semen press", "Dinding pagar", "buah", 10, 4500, 1500, 300),
    ("Pasir Pasang", "Kali Contoh", "agregat", "Pasir ayak halus", "Pasangan bata dan plester", "m3", 1400, 285000, 25, 5),
    ("Pasir Cor", "Kali Contoh", "agregat", "Pasir kasar", "Campuran beton", "m3", 1400, 310000, 25, 5),
    ("Batu Split 1-2 cm", "Gunung Contoh", "agregat", "Batu pecah 1-2 cm", "Campuran beton", "m3", 1450, 330000, 20, 5),
    ("Besi Beton Polos 8 mm", "Bajaraya", "besi", "Diameter 8 mm, panjang 12 m", "Begel dan plat ringan", "batang", 4.74, 52000, 300, 50),
    ("Besi Beton Polos 10 mm", "Bajaraya", "besi", "Diameter 10 mm, panjang 12 m", "Tulangan kolom praktis", "batang", 7.4, 79000, 250, 50),
    ("Besi Beton Ulir 13 mm", "Ulirkuat", "besi", "Diameter 13 mm, panjang 12 m, ulir", "Tulangan utama", "batang", 12.5, 138000, 150, 30),
    ("Kawat Bendrat 1 kg", "Bajaraya", "besi", "Kawat ikat diameter 1 mm", "Mengikat tulangan", "kg", 1, 24000, 80, 15),
    ("Paku Kayu 5 cm", "Tancap", "besi", "Paku baja 5 cm", "Rangka kayu dan bekisting", "kg", 1, 21000, 60, 10),
    ("Cat Tembok Interior 5 kg", "Warnaria", "cat", "Cat emulsi interior, putih, 5 kg", "Dinding dalam", "kaleng", 5, 135000, 40, 10),
    ("Cat Tembok Interior 5 kg", "Pelangiku", "cat", "Cat emulsi interior mudah dibersihkan, putih, 5 kg", "Dinding dalam", "kaleng", 5, 178000, 35, 10),
    ("Cat Tembok Eksterior 20 kg", "Warnaria", "cat", "Cat emulsi eksterior, putih, 20 kg", "Dinding luar", "pail", 20, 890000, 12, 4),
    ("Keramik Lantai 40x40", "Lantaindah", "keramik", "Keramik polos putih, 1 dus isi 1 m2", "Lantai dalam", "dus", 14, 62000, 180, 30),
    ("Keramik Lantai 40x40", "Granitama", "keramik", "Keramik motif batu, 1 dus isi 1 m2", "Lantai dalam dan teras", "dus", 15, 74000, 140, 30),
    ("Pipa PVC 1/2 inci", "Alirpipa", "pipa", "Tipe AW, panjang 4 m", "Air bersih bertekanan", "batang", 1.2, 28000, 100, 20),
    ("Pipa PVC 3 inci", "Alirpipa", "pipa", "Tipe D, panjang 4 m", "Air buangan", "batang", 3.6, 72000, 70, 15),
    ("Genteng Metal 80x100", "Atapjaya", "atap", "Baja lapis pasir, 0,25 mm", "Atap rumah", "lembar", 2.6, 48000, 260, 50),
    ("Triplek 9 mm", "Lapiskayu", "kayu", "122x244 cm, tebal 9 mm", "Bekisting dan furnitur", "lembar", 15, 118000, 55, 10),
]


def seed(password_admin: str, password_supir: str) -> None:
    if not password_admin or not password_supir:
        raise SystemExit("Isi ADMIN_PASSWORD dan SUPIR_PASSWORD di .env dulu.")
    hasher = PasswordHasher()
    with transaksi() as conn:
        for username, pw, role, nama, wa in [
            ("admin", password_admin, "admin", "Admin Contoh", pengaturan().admin_wa or None),
            ("supir1", password_supir, "supir", "Supir Satu", "6281200000001"),
            ("supir2", password_supir, "supir", "Supir Dua", "6281200000002"),
        ]:
            conn.execute(
                "INSERT INTO users (username, password_hash, role, nama, nomor_wa) "
                "VALUES (%s,%s,%s,%s,%s) ON CONFLICT (username) DO NOTHING",
                (username, hasher.hash(pw), role, nama, wa))
        for *kolom, stok, minimum in PRODUK:
            p = conn.execute(
                "INSERT INTO products (nama, merek, kategori, spesifikasi, kegunaan, satuan, berat_kg, harga) "
                "VALUES (%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT (nama, merek) DO NOTHING RETURNING id",
                kolom).fetchone()
            if p:  # produk lama tidak disentuh supaya stoknya tidak tertimpa
                conn.execute("INSERT INTO stocks (product_id, jumlah_fisik, stok_minimum) VALUES (%s,%s,%s)",
                             (p["id"], stok, minimum))
                conn.execute("INSERT INTO stock_movements (product_id, jenis, jumlah, ref_type, catatan) "
                             "VALUES (%s,'masuk',%s,'seed','Stok awal (data contoh)')", (p["id"], stok))


if __name__ == "__main__":
    seed(pengaturan().admin_password, pengaturan().supir_password)
    print("Seed selesai.")
