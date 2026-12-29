from concurrent.futures import ThreadPoolExecutor
from itertools import product
from threading import Barrier

from app.debts import service as bon
from app.delivery import service as kirim
from app.galat import Galat
from app.inventory import service as gudang
from app.orders import service as order
from app.orders.status import TRANSISI, ambil, pindah
from app.payments import service as bayar
from tests import bantu as b


class gagal:
    """Blok di dalamnya harus gagal dengan kode error ini."""
    def __init__(self, kode): self.kode = kode
    def __enter__(self): return self
    def __exit__(self, jenis, e, tb):
        assert isinstance(e, Galat), f"harusnya gagal {self.kode}, ternyata {e!r}"
        assert e.kode == self.kode, e.kode
        return True


def serempak(fungsi, daftar):
    """Jalankan bersamaan; hasilnya 'ok' atau kode error."""
    mulai = Barrier(len(daftar))
    def satu(x):
        mulai.wait()
        try:
            fungsi(x)
            return "ok"
        except Galat as e:
            return e.kode
    with ThreadPoolExecutor(len(daftar)) as ex:
        return sorted(ex.map(satu, daftar))


# --- Stok ---

def test_tanya_dan_draf_tidak_menahan_stok(db):
    b.draf(db, b.customer(db))
    assert b.stok(db) == (200, 0)


def test_rebutan_stok_terakhir(db):
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=10 WHERE product_id=1")
    pasangan = []
    for n in range(8):
        cid = b.customer(db, f"62811{n}")
        pasangan.append((cid, b.draf(db, cid, jumlah=10)))
    def konfirmasi(p):
        with db() as c:
            order.konfirmasi(c, *p)
    assert serempak(konfirmasi, pasangan) == ["ok"] + ["stok_kurang"] * 7
    assert b.stok(db) == (10, 10)


def test_kasir_tidak_bisa_menjual_stok_yang_ditahan(db):
    with db() as c:
        c.execute("UPDATE stocks SET jumlah_fisik=10 WHERE product_id=1")
    b.terkonfirmasi(db, b.customer(db), jumlah=8)
    with gagal("stok_kurang"), db() as c:
        order.penjualan_langsung(c, b.ADMIN, [{"product_id": 1, "jumlah": 3}], 10**7)
    with db() as c:
        hasil = order.penjualan_langsung(c, b.ADMIN, [{"product_id": 1, "jumlah": 2}], 150000)
    assert (hasil["status"], hasil["kembalian"]) == ("selesai", 150000 - 136000)
    assert "NOTA" in hasil["nota"]
    assert b.stok(db) == (8, 8)


def test_opname_tidak_boleh_di_bawah_stok_ditahan(db):
    b.terkonfirmasi(db, b.customer(db), jumlah=10)
    with gagal("di_bawah_stok_ditahan"), db() as c:
        gudang.opname(c, b.ADMIN, 1, 9, "hilang")
    with db() as c:
        gudang.opname(c, b.ADMIN, 1, 190, "pecah")
    assert b.stok(db) == (190, 10)


# --- Status ---

def test_semua_transisi_ilegal_ditolak(db):
    cid = b.customer(db)
    for dari, ke in product(TRANSISI, TRANSISI):
        if ke in TRANSISI[dari]:
            continue
        with db() as c:
            oid = c.execute("INSERT INTO orders (customer_id,status,metode_bayar,pengambilan,alamat,total) "
                            "VALUES (%s,%s,'transfer','antar','x',1) RETURNING id", (cid, dari)).fetchone()["id"]
        with gagal("transisi_ilegal"), db() as c:
            pindah(c, ambil(c, oid), ke, "sistem")
        assert b.status(db, oid) == dari


def test_jalur_bergantung_metode_dan_pengambilan(db):
    cid = b.customer(db)
    transfer = b.terkonfirmasi(db, cid)
    with gagal("transisi_ilegal"), db() as c:   # transfer tidak boleh melompati pembayaran
        pindah(c, ambil(c, transfer), "disiapkan", "sistem")
    utang = b.disetujui(db, cid, metode="bon")
    assert b.status(db, utang) == "disiapkan"
    with gagal("transisi_ilegal"), db() as c:   # diantar tidak boleh langsung selesai
        pindah(c, ambil(c, utang), "selesai", "sistem")
    with gagal("tidak_ada_cod"):
        b.draf(db, cid, metode="toko", pengambilan="antar")


def test_transisi_gagal_tidak_meninggalkan_perubahan(db):
    """Stok kurang di barang kedua: barang pertama tidak boleh ikut tertahan."""
    cid = b.customer(db)
    with db() as c:
        o = order.buat_draf(c, cid, [{"product_id": 1, "jumlah": 5}, {"product_id": 2, "jumlah": 5}], "bon", "ambil", None)
        order._tandai_ringkasan(c, o["id"])
        c.execute("UPDATE stocks SET jumlah_fisik=1 WHERE product_id=2")
    with gagal("stok_kurang"), db() as c:
        order.konfirmasi(c, cid, o["id"])
    assert b.stok(db, 1) == (200, 0) and b.status(db, o["id"]) == "draf"
    with db() as c:
        assert c.execute("SELECT count(*) n FROM notifications").fetchone()["n"] == 0


def test_konfirmasi_butuh_ringkasan_dan_pemilik(db):
    cid, lain = b.customer(db), b.customer(db, "62822")
    with db() as c:
        o = order.buat_draf(c, cid, [{"product_id": 1, "jumlah": 1}], "bon", "ambil", None)
    with gagal("ringkasan_belum_dikirim"), db() as c:
        order.konfirmasi(c, cid, o["id"])
    with gagal("tidak_ditemukan"), db() as c:
        order.konfirmasi(c, lain, o["id"])


def test_audit_tercatat(db):
    oid = b.lunas(db, b.customer(db))
    with db() as c:
        jejak = [(r["sebelum"]["status"], r["sesudah"]["status"]) for r in c.execute(
            "SELECT * FROM audit_logs WHERE aksi='pindah_status' AND entitas_id=%s ORDER BY id", (oid,))]
    assert jejak == [("draf", "menunggu_admin"), ("menunggu_admin", "menunggu_bayar"),
                     ("menunggu_bayar", "cek_bayar"), ("cek_bayar", "disiapkan")]


# --- Keputusan admin ---

def test_tolak_melepas_stok_dan_mengabari(db):
    oid = b.terkonfirmasi(db, b.customer(db))
    assert b.stok(db) == (200, 10)
    with db() as c:
        order.tolak(c, b.ADMIN, oid, "di luar jangkauan")
        n = c.execute("SELECT isi FROM notifications WHERE jenis='order_ditolak'").fetchone()
    assert "di luar jangkauan" in n["isi"] and "Hubungi admin: 6281200000000" in n["isi"]
    assert b.stok(db) == (200, 0)


def test_ubah_mewajibkan_konfirmasi_ulang(db):
    cid = b.customer(db)
    oid = b.terkonfirmasi(db, cid, jumlah=10)
    with db() as c:
        o = order.ubah(c, b.ADMIN, oid, items=[{"product_id": 1, "jumlah": 6}], ongkir=0)
    assert (o["status"], o["total"]) == ("draf", 6 * 68000)
    assert b.stok(db) == (200, 0)
    with gagal("status_tidak_sesuai"), db() as c:
        order.setujui(c, b.ADMIN, oid)
    with db() as c:
        order.konfirmasi(c, cid, oid)
    assert b.stok(db) == (200, 6)


def test_harga_berubah_sebelum_disetujui_lalu_terkunci_sesudahnya(db):
    cid = b.customer(db)
    oid = b.terkonfirmasi(db, cid, metode="bon", pengambilan="ambil")
    with db() as c:
        c.execute("UPDATE products SET harga=99000 WHERE id=1")
    with gagal("harga_berubah"), db() as c:
        order.setujui(c, b.ADMIN, oid)
    with db() as c:
        c.execute("UPDATE products SET harga=68000 WHERE id=1")
        order.setujui(c, b.ADMIN, oid)
        c.execute("UPDATE products SET harga=99000 WHERE id=1")
        kirim.siapkan(c, b.ADMIN, oid, True)
        assert order.serahkan(c, b.ADMIN, oid, None)["total"] == 680000


# --- Pembayaran ---

def test_nominal_unik_saat_disetujui_bersamaan(db):
    ids = [b.terkonfirmasi(db, b.customer(db, f"62833{n}"), jumlah=1) for n in range(15)]
    def setuju(oid):
        with db() as c:
            order.setujui(c, b.ADMIN, oid, 25000)
    assert serempak(setuju, ids) == ["ok"] * 15
    with db() as c:
        r = c.execute("SELECT count(DISTINCT nominal) beda, count(*) n FROM payments").fetchone()
        assert r["beda"] == r["n"] == 15
        assert c.execute("SELECT count(*) n FROM payments p JOIN orders o ON o.id=order_id "
                         "WHERE p.nominal <> o.total + o.kode_unik OR kode_unik NOT BETWEEN 1 AND 999").fetchone()["n"] == 0


def test_nominal_tidak_dipakai_ulang_7_hari_walau_batal(db, monkeypatch):
    cid = b.customer(db)
    oid = b.disetujui(db, cid)
    with db() as c:
        o = c.execute("SELECT total, kode_unik FROM orders WHERE id=%s", (oid,)).fetchone()
        order.batal_oleh_admin(c, b.ADMIN, oid, "tes", sudah_cek_mutasi=True)
    monkeypatch.setattr(bayar.secrets, "choice", lambda bebas: bebas)
    with db() as c:
        assert o["kode_unik"] not in bayar.pilih_kode_unik(c, o["total"])
        assert o["kode_unik"] + 1 not in bayar.pilih_kode_unik(c, o["total"] - 1)  # total lain, nominal sama
        c.execute("UPDATE orders SET created_at = now() - interval '8 days'")
        c.execute("UPDATE payments SET created_at = now() - interval '8 days'")
        assert o["kode_unik"] in bayar.pilih_kode_unik(c, o["total"])


def test_kode_unik_kecil_dan_baru_membesar_kalau_penuh(db, monkeypatch):
    b.disetujui(db, b.customer(db))
    monkeypatch.setattr(bayar.secrets, "choice", lambda bebas: bebas)
    with db() as c:
        assert bayar.pilih_kode_unik(c, 5_000_000) == list(range(1, 100))
        # Rentang nominal digeser supaya satu tagihan menutup satu-satunya kode kecil.
        nominal = c.execute("SELECT nominal FROM payments").fetchone()["nominal"]
        monkeypatch.setattr(bayar, "KODE_KECIL", 1)
        assert bayar.pilih_kode_unik(c, nominal - 1) == list(range(2, 1000))


def test_ref_mutasi_ganda_ditolak(db):
    cid = b.customer(db)
    b.lunas(db, cid, ref="TRX 001")
    kedua = b.disetujui(db, cid)
    with gagal("ref_mutasi_dipakai"), db() as c:
        bayar.tandai_lunas(c, b.ADMIN, kedua, b.nominal(c, kedua), " trx  001 ")
    assert b.status(db, kedua) == "menunggu_bayar"


def test_foto_bukti_dan_nominal_beda_tidak_membuat_lunas(db):
    oid = b.disetujui(db, b.customer(db))
    with db() as c:
        bayar.terima_bukti(c, oid, "bukti/x.jpg")
    assert b.status(db, oid) == "cek_bayar"
    with gagal("nominal_beda"), db() as c:
        bayar.tandai_lunas(c, b.ADMIN, oid, b.nominal(c, oid) - 1, "R1")
    with db() as c:
        bayar.tolak_bukti(c, b.ADMIN, oid, "foto buram")
    assert b.status(db, oid) == "menunggu_bayar"
    with db() as c:
        bayar.tandai_lunas(c, b.ADMIN, oid, b.nominal(c, oid) - 1, "R1", True, "kurang Rp1, diterima")
    assert b.status(db, oid) == "disiapkan"


def test_batal_wajib_cek_mutasi_dan_lunas_tidak_bisa_batal(db):
    cid = b.customer(db)
    oid = b.disetujui(db, cid)
    with gagal("cek_mutasi_dulu"), db() as c:
        order.batal_oleh_admin(c, b.ADMIN, oid, "lama")
    with gagal("sudah_lunas"), db() as c:
        order.batal_oleh_admin(c, b.ADMIN, b.lunas(db, cid), "berubah pikiran")


def test_uang_masuk_setelah_batal(db):
    cid = b.customer(db)
    a, d = b.disetujui(db, cid), b.disetujui(db, cid)
    with db() as c:
        for x in (a, d):
            order.batal_oleh_admin(c, b.ADMIN, x, "tidak bayar", True)
        c.execute("UPDATE stocks SET jumlah_fisik=10 WHERE product_id=1")
        bayar.tandai_lunas(c, b.ADMIN, a, b.nominal(c, a), "T1")
    assert b.status(db, a) == "disiapkan" and b.stok(db) == (10, 10)
    with gagal("stok_kurang"), db() as c:
        bayar.tandai_lunas(c, b.ADMIN, d, b.nominal(c, d), "T2")
    with db() as c:
        bayar.refund(c, b.ADMIN, d, "stok habis", False, b.nominal(c, d), "T2")
        assert c.execute("SELECT status s FROM payments WHERE order_id=%s", (d,)).fetchone()["s"] == "refund"
    assert b.status(db, d) == "batal"


def test_refund_hanya_kesalahan_toko(db):
    oid = b.lunas(db, b.customer(db))
    with gagal("bukan_kesalahan_toko"), db() as c:
        bayar.refund(c, b.ADMIN, oid, "berubah pikiran", False)
    with db() as c:
        bayar.refund(c, b.ADMIN, oid, "barang rusak", True)
    assert b.status(db, oid) == "batal" and b.stok(db) == (200, 0)


# --- Pengiriman dan bon ---

def test_antar_sampai_selesai_dengan_bon(db):
    cid = b.customer(db)
    oid = b.disetujui(db, cid, metode="bon")
    did = b.dikirim(db, oid)
    with db() as c:
        assert bon.ringkasan(c, cid)["tunggakan"] == 0      # belum diterima, belum jadi utang
        kirim.kirim_bukti(c, b.SUPIR1, did, "kirim/a.jpg")
    assert b.stok(db) == (200, 10)
    with db() as c:
        o = kirim.terima_bukti(c, b.ADMIN, oid)
        assert bon.ringkasan(c, cid)["tunggakan"] == o["total"]
        d = c.execute("SELECT id FROM debts").fetchone()["id"]
        assert bon.bayar(c, b.ADMIN, d, 1000)["sisa"] == o["total"] - 1000
    assert b.stok(db) == (190, 0)
    with gagal("melebihi_sisa"), db() as c:
        bon.bayar(c, b.ADMIN, d, o["total"])


def test_supir_tidak_bisa_menyentuh_tugas_orang_lain(db):
    did = b.dikirim(db, b.lunas(db, b.customer(db)))
    with gagal("tidak_ditemukan"), db() as c:
        kirim.kirim_bukti(c, b.SUPIR2, did, "x.jpg")


def test_gagal_kirim(db):
    cid = b.customer(db)
    dibayar, utang = b.lunas(db, cid), b.disetujui(db, cid, metode="bon")
    for oid in (dibayar, utang):
        did = b.dikirim(db, oid)
        with db() as c:
            kirim.lapor_gagal(c, b.SUPIR1, did, "rumah kosong")
        with gagal("kiriman_gagal"), db() as c:
            kirim.terima_bukti(c, b.ADMIN, oid)
    with gagal("sudah_lunas"), db() as c:
        kirim.putuskan_gagal(c, b.ADMIN, dibayar, "batal", "x", True)
    with gagal("barang_belum_dicek"), db() as c:
        kirim.putuskan_gagal(c, b.ADMIN, utang, "batal", "x", False)
    with db() as c:
        kirim.putuskan_gagal(c, b.ADMIN, dibayar, "kirim_ulang", "x", False)
        kirim.putuskan_gagal(c, b.ADMIN, utang, "batal", "x", True)
    assert b.stok(db) == (200, 10)
    b.dikirim(db, dibayar)                                   # bisa dijadwalkan lagi
    assert (b.status(db, dibayar), b.status(db, utang)) == ("dikirim", "batal")


def test_ambil_sendiri_bayar_di_toko(db):
    oid = b.disetujui(db, b.customer(db), jumlah=2, metode="toko", pengambilan="ambil")
    with gagal("belum_hitung_fisik"), db() as c:
        order.serahkan(c, b.ADMIN, oid, 200000)
    with db() as c:
        kirim.siapkan(c, b.ADMIN, oid, True)
    with gagal("uang_kurang"), db() as c:
        order.serahkan(c, b.ADMIN, oid, 100000)
    with db() as c:
        assert order.serahkan(c, b.ADMIN, oid, 150000)["kembalian"] == 14000
    assert b.stok(db) == (198, 0)


def test_jumlah_pecahan_dan_barang_kembar(db):
    cid = b.customer(db)
    with gagal("jumlah_tidak_valid"):
        b.draf(db, cid, jumlah=1.5, produk=1)                # sak harus utuh
    with db() as c:
        o = order.buat_draf(c, cid, [{"product_id": 9, "jumlah": 1.5}, {"product_id": 9, "jumlah": 1}], "bon", "ambil", None)
    assert o["total"] == 712500                              # 2,5 m3 x 285.000
