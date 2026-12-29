"""Info toko yang diisi admin (alamat, jam buka, aturan retur, dan lainnya), dipakai AI untuk menjawab customer."""
from psycopg.types.json import Jsonb

from app.audit import catat

# Nama kolom isian dan sebutannya di instruksi AI. Urutannya sama dengan urutan di formulir.
ISIAN = {
    "alamat": "alamat toko",
    "jam_buka": "hari dan jam buka",
    "jadwal_antar": "jadwal pengantaran",
    "wilayah_antar": "wilayah pengantaran",
    "beli_eceran": "pembelian eceran",
    "retur": "pengembalian sisa barang",
    "uang_muka": "uang muka (DP)",
    "harga_grosir": "harga grosir",
    "pesan_barang": "pemesanan barang yang tidak ada di toko",
    "isi_angkutan": "isi satu pikap atau truk pasir dan batu",
}


def baca(conn) -> dict:
    r = conn.execute("SELECT isi, created_at FROM info_toko ORDER BY id DESC LIMIT 1").fetchone()
    isi = r["isi"] if r else {}
    return {k: isi.get(k) for k in ISIAN} | {"diubah_pada": r["created_at"] if r else None}


def ubah(conn, admin_id: int, isi: dict) -> dict:
    lama = baca(conn)
    iid = conn.execute("INSERT INTO info_toko (isi, user_id) VALUES (%s,%s) RETURNING id", (Jsonb(isi), admin_id)).fetchone()["id"]
    catat(conn, f"user:{admin_id}", "ubah_info_toko", "info_toko", iid, {k: lama[k] for k in ISIAN}, isi)
    return baca(conn)


def untuk_ai(conn) -> str:
    """Potongan instruksi AI. Yang kosong disebut juga, supaya AI bilang belum tahu dan tidak menebak."""
    from app.delivery import estimasi  # estimasi juga memakai modul ini
    isi = baca(conn)
    ada = [f"\n  {sebutan}: {isi[k]}" for k, sebutan in ISIAN.items() if isi[k]]
    kosong = [sebutan for k, sebutan in ISIAN.items() if not isi[k]]
    b = conn.execute("SELECT string_agg(DISTINCT kategori, ', ') AS jenis, string_agg(DISTINCT merek, ', ') AS merek "
                     "FROM products WHERE aktif").fetchone()
    barang = (f"\n- Jenis barang yang dijual toko: {b['jenis']}.\n- Merek yang dijual toko: {b['merek']}. Merek lain tidak ada."
              if b["jenis"] else "")
    teks = barang + ("\n- Info toko dari admin, boleh langsung dipakai menjawab:" + "".join(ada) if ada else "")
    if isi["wilayah_antar"] and (desa := estimasi.daftar_desa(isi["wilayah_antar"])):
        teks += f"\n- Daftar desa di wilayah antar. {desa}."
    if kosong:
        teks += (f"\n- Info toko yang BELUM diisi admin: {', '.join(kosong)}. Kalau ditanya, katakan belum tahu dan tawarkan "
                 "meneruskan ke admin. Jangan menebak.")
    return teks
