import psycopg
import pytest


def test_migrasi_hanya_sekali(skema):
    from migrations.jalankan import jalankan
    assert skema == ["001_awal.sql", "002_batal_dan_penggantian.sql", "003_rag_json.sql",
                     "004_link_bukti.sql", "005_rencana.sql", "006_tarif_ongkir.sql", "007_info_toko.sql",
                     "008_perkiraan_tiba.sql", "009_foto_dan_etalase.sql", "009_perbaikan_logika.sql",
                     "010_ongkir_per_order.sql", "011_restok_dari_penjualan.sql", "012_penyelamat_jualan.sql",
                     "013_kasir_antar.sql", "014_pesanan_lepas.sql", "015_chat_owner.sql"]
    assert jalankan() == []


def test_seed_lengkap_dan_aman_diulang(db):
    from app.db.seed import PRODUK, seed
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik = 7 WHERE product_id = 1")
    seed("admin-tes", "supir-tes")
    with db() as c:
        peran = c.execute("SELECT role, count(*) n FROM users GROUP BY role ORDER BY role").fetchall()
        assert [(r["role"], r["n"]) for r in peran] == [("admin", 1), ("supir", 2)]
        assert c.execute("SELECT count(*) n FROM products").fetchone()["n"] == len(PRODUK)
        assert c.execute("SELECT jumlah_fisik f FROM stocks WHERE product_id=1").fetchone()["f"] == 7
        assert c.execute("SELECT password_hash h FROM users LIMIT 1").fetchone()["h"].startswith("$argon2")


@pytest.mark.parametrize("perintah", [
    "UPDATE stocks SET jumlah_fisik = -1 WHERE product_id = 1",
    "UPDATE stocks SET jumlah_ditahan = jumlah_fisik + 1 WHERE product_id = 1",
    # COD: bayar di toko tapi minta diantar
    "WITH c AS (INSERT INTO customers (nomor_wa) VALUES ('6281300000001') RETURNING id) "
    "INSERT INTO orders (customer_id,status,metode_bayar,pengambilan,alamat,total) SELECT id,'draf','toko','antar','x',1 FROM c",
])
def test_database_menolak_data_mustahil(db, perintah):
    with pytest.raises(psycopg.errors.CheckViolation), db() as c:
        c.execute(perintah)
