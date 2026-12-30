"""Produk, stok, kasir, bon, pelanggan, restok, notifikasi, log agen (semua khusus admin)."""
from typing import Literal

from fastapi import APIRouter, UploadFile
from fastapi.responses import FileResponse
from psycopg import sql
from psycopg.errors import UniqueViolation

from app import info_toko
from app.api import skema as s
from app.audit import catat
from app.auth.akses import Admin
from app.berkas import MAKS_BYTE, hapus, lokasi_aman, simpan_gambar_admin
from app.config import FOLDER_UPLOAD, aturan_toko
from app.db import transaksi
from app.debts import service as bon
from app.delivery import estimasi
from app.galat import Galat, tidak_ada
from app.inventory import service as gudang
from app.orders import service as order
from app.whatsapp import notifikasi

router = APIRouter()
PRODUK = ("SELECT p.*, s.jumlah_fisik, s.jumlah_ditahan, s.jumlah_fisik - s.jumlah_ditahan AS tersedia, s.stok_minimum "
          "FROM products p JOIN stocks s ON s.product_id=p.id")


def _status_produk(tersedia: float, stok_minimum: float) -> Literal["tersedia", "terbatas", "habis"]:
    if tersedia <= 0:
        return "habis"
    if tersedia < stok_minimum:
        return "terbatas"
    return "tersedia"


@router.get("/publik/beranda", tags=["Publik"])
def beranda_publik(cari: str = "", kategori: str | None = None,
                   status: Literal["tersedia", "terbatas", "habis"] | None = None):
    """Info etalase dan katalog produk aktif untuk halaman beranda (tanpa login dan tanpa angka stok)."""
    with transaksi() as conn:
        info = info_toko.baca(conn)
        etalase = info_toko.baca_etalase(conn)
        semua = conn.execute(
            "SELECT p.id, p.nama, p.merek, p.kategori, p.satuan, p.harga, p.foto_path, "
            "s.jumlah_fisik - s.jumlah_ditahan AS tersedia, s.stok_minimum "
            "FROM products p JOIN stocks s ON s.product_id=p.id "
            "WHERE p.aktif ORDER BY p.nama, p.merek, p.id"
        ).fetchall()
    daftar_kategori = sorted({r["kategori"] for r in semua})
    q = cari.strip().lower()
    terfilter = []
    for r in semua:
        st = _status_produk(float(r["tersedia"]), float(r["stok_minimum"]))
        if q and q not in f"{r['nama']} {r['merek']} {r['kategori']}".lower():
            continue
        if kategori and r["kategori"] != kategori:
            continue
        if status and st != status:
            continue
        terfilter.append({
            "id": r["id"],
            "nama": r["nama"],
            "merek": r["merek"],
            "kategori": r["kategori"],
            "satuan": r["satuan"],
            "harga": int(r["harga"]),
            "foto_path": r["foto_path"],
            "status": st,
        })
    koordinat = ({"lintang": float(etalase["lintang"]), "bujur": float(etalase["bujur"])}
                 if etalase["lintang"] is not None and etalase["bujur"] is not None else _koordinat_bawaan())
    return {
        "nama_toko": aturan_toko()["nama_toko"],
        "penawaran": etalase["penawaran"],
        "nomor_wa": etalase["nomor_wa_toko"],
        "foto_toko": etalase["foto_toko"],
        "alamat": info.get("alamat"),
        "jam_buka": info.get("jam_buka"),
        "wilayah_antar": info.get("wilayah_antar"),
        "koordinat": koordinat,
        "kategori": daftar_kategori,
        "produk": terfilter,
    }


@router.get("/publik/files/{path:path}", tags=["Publik"], response_class=FileResponse)
def file_publik(path: str):
    """Hanya menyajikan gambar publik di folder produk/ dan toko/ (tanpa login)."""
    bersih = path.lstrip("/")
    p = lokasi_aman(bersih)
    akar = FOLDER_UPLOAD.resolve()
    if not (p.is_relative_to(akar / "produk") or p.is_relative_to(akar / "toko")):
        raise tidak_ada("File")
    return FileResponse(p, headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "public, max-age=3600"})


@router.get("/produk", tags=["Produk dan stok"], response_model=s.Halaman[s.Produk])
def daftar_produk(_: Admin, p: s.Paginasi, cari: str = "", kategori: str | None = None, stok_menipis: bool = False):
    with transaksi() as conn:
        return s.halaman(conn, p, PRODUK + " WHERE position(lower(%s) IN lower(p.nama || ' ' || p.merek)) > 0 "
                         "AND (%s::text IS NULL OR p.kategori=%s) "
                         "AND (NOT %s OR s.jumlah_fisik - s.jumlah_ditahan < s.stok_minimum)",
                         (cari, kategori, kategori, stok_menipis), "nama, merek, id")


@router.post("/produk", tags=["Produk dan stok"], response_model=s.Produk, status_code=201)
def tambah_produk(isi: s.ProdukBaru, admin: Admin):
    """Stok awal 0; isi lewat /stok/masuk."""
    d = isi.model_dump()
    minimum = d.pop("stok_minimum")
    try:
        with transaksi() as conn:
            pid = conn.execute(sql.SQL("INSERT INTO products ({}) VALUES ({}) RETURNING id").format(
                sql.SQL(",").join(map(sql.Identifier, d)), sql.SQL(",").join([sql.Placeholder()] * len(d))),
                list(d.values())).fetchone()["id"]
            conn.execute("INSERT INTO stocks (product_id, stok_minimum) VALUES (%s,%s)", (pid, minimum))
            catat(conn, f"user:{admin['id']}", "tambah_produk", "products", pid, None, d)
            return conn.execute(PRODUK + " WHERE p.id=%s", (pid,)).fetchone()
    except UniqueViolation:
        raise Galat("produk_sudah_ada", "Produk dengan nama dan merek ini sudah ada.") from None


@router.patch("/produk/{id}", tags=["Produk dan stok"], response_model=s.Produk)
def ubah_produk(id: s.Id, isi: s.ProdukUbah, admin: Admin):
    """Harga order yang sudah disetujui tidak ikut berubah."""
    d = {k: v for k, v in isi.model_dump(exclude_unset=True).items() if v is not None or k == "berat_kg"}
    minimum = d.pop("stok_minimum", None)
    try:
        with transaksi() as conn:
            lama = conn.execute("SELECT p.*, s.stok_minimum FROM products p JOIN stocks s ON s.product_id=p.id "
                                "WHERE p.id=%s FOR UPDATE", (id,)).fetchone()
            if not lama:
                raise tidak_ada("Produk")
            if d:
                conn.execute(sql.SQL("UPDATE products SET {} WHERE id=%s").format(sql.SQL(",").join(
                    sql.SQL("{}=%s").format(sql.Identifier(k)) for k in d)), [*d.values(), id])
            if minimum is not None:
                conn.execute("UPDATE stocks SET stok_minimum=%s WHERE product_id=%s", (minimum, id))
                d["stok_minimum"] = minimum
            if d:
                catat(conn, f"user:{admin['id']}", "ubah_produk", "products", id, {k: lama[k] for k in d}, d)
            return conn.execute(PRODUK + " WHERE p.id=%s", (id,)).fetchone()
    except UniqueViolation:
        raise Galat("produk_sudah_ada", "Produk dengan nama dan merek ini sudah ada.") from None


def _set_foto_produk(id: int, admin_id: int, path: str | None) -> tuple[dict, str | None]:
    with transaksi() as conn:
        lama = conn.execute("SELECT foto_path FROM products WHERE id=%s FOR UPDATE", (id,)).fetchone()
        if not lama:
            raise tidak_ada("Produk")
        conn.execute("UPDATE products SET foto_path=%s WHERE id=%s", (path, id))
        aksi = "ubah_foto_produk" if path else "hapus_foto_produk"
        catat(conn, f"user:{admin_id}", aksi, "products", id,
              {"foto_path": lama["foto_path"]}, {"foto_path": path})
        return conn.execute(PRODUK + " WHERE p.id=%s", (id,)).fetchone(), lama["foto_path"]


@router.post("/produk/{id}/foto", tags=["Produk dan stok"], response_model=s.Produk)
def unggah_foto_produk(id: s.Id, foto: UploadFile, admin: Admin):
    path = simpan_gambar_admin(foto.file.read(MAKS_BYTE + 1), "produk")
    try:
        produk, foto_lama = _set_foto_produk(id, admin["id"], path)
    except Exception:
        hapus(path)
        raise
    if foto_lama and foto_lama != path:
        hapus(foto_lama)
    return produk


@router.delete("/produk/{id}/foto", tags=["Produk dan stok"], response_model=s.Produk)
def hapus_foto_produk(id: s.Id, admin: Admin):
    produk, foto_lama = _set_foto_produk(id, admin["id"], None)
    if foto_lama:
        hapus(foto_lama)
    return produk


@router.get("/ongkir", tags=["Ongkir"], response_model=s.TarifOngkir)
def lihat_ongkir(_: Admin):
    """Ongkir = dasar + per_kg x berat total barang."""
    with transaksi() as conn:
        return order.tarif_ongkir(conn)


@router.put("/ongkir", tags=["Ongkir"], response_model=s.TarifOngkir)
def ubah_ongkir(isi: s.TarifOngkirBaru, admin: Admin):
    """Angka awal untuk daerah yang belum pernah dikirimi. Ongkir sebenarnya diisi admin di tiap order."""
    with transaksi() as conn:
        return order.ubah_tarif_ongkir(conn, admin["id"], isi.dasar, isi.per_kg)


def _dengan_lokasi(info: dict) -> dict:
    tempat = estimasi.cari_tempat(info["alamat"] or "")
    return {**info, "lokasi_terbaca": tempat and tempat[1]}


@router.get("/info-toko", tags=["Info toko"], response_model=s.InfoToko)
def lihat_info_toko(_: Admin):
    """Isian yang null belum diisi; kalau customer menanyakannya, AI bilang belum tahu dan menawarkan ke admin."""
    with transaksi() as conn:
        return _dengan_lokasi(info_toko.baca(conn))


def _koordinat_bawaan() -> dict | None:
    e = aturan_toko().get("estimasi_tiba")
    if not e:
        return None
    return {"lintang": float(e["toko_lintang"]), "bujur": float(e["toko_bujur"])}


@router.put("/info-toko", tags=["Info toko"], response_model=s.InfoToko)
def ubah_info_toko(isi: s.InfoTokoBaru, admin: Admin):
    """Kirim formulir LENGKAP: isian yang tidak dikirim menjadi kosong. Langsung dipakai AI di balasan berikutnya."""
    with transaksi() as conn:
        return _dengan_lokasi(info_toko.ubah(conn, admin["id"], {k: v or None for k, v in isi.model_dump().items()}))


@router.get("/etalase", tags=["Etalase"], response_model=s.Etalase)
def lihat_etalase(_: Admin):
    with transaksi() as conn:
        return info_toko.baca_etalase(conn) | {"koordinat_bawaan": _koordinat_bawaan()}


@router.put("/etalase", tags=["Etalase"], response_model=s.Etalase)
def ubah_etalase(isi: s.EtalaseBaru, admin: Admin):
    with transaksi() as conn:
        return info_toko.ubah_etalase(conn, admin["id"], isi.model_dump()) | {"koordinat_bawaan": _koordinat_bawaan()}


@router.post("/etalase/foto", tags=["Etalase"], response_model=s.Etalase)
def unggah_foto_toko(foto: UploadFile, admin: Admin):
    path = simpan_gambar_admin(foto.file.read(MAKS_BYTE + 1), "toko")
    try:
        with transaksi() as conn:
            data, foto_lama = info_toko.ubah_foto_toko(conn, admin["id"], path)
    except Exception:
        hapus(path)
        raise
    if foto_lama and foto_lama != path:
        hapus(foto_lama)
    return data | {"koordinat_bawaan": _koordinat_bawaan()}


@router.delete("/etalase/foto", tags=["Etalase"], response_model=s.Etalase)
def hapus_foto_toko(admin: Admin):
    with transaksi() as conn:
        data, foto_lama = info_toko.ubah_foto_toko(conn, admin["id"], None)
    if foto_lama:
        hapus(foto_lama)
    return data | {"koordinat_bawaan": _koordinat_bawaan()}


@router.post("/stok/masuk", tags=["Produk dan stok"], response_model=s.Stok)
def stok_masuk(isi: s.StokMasuk, admin: Admin):
    with transaksi() as conn:
        return gudang.catat_masuk(conn, admin["id"], **isi.model_dump())


@router.post("/stok/opname", tags=["Produk dan stok"], response_model=s.Stok)
def opname(isi: s.Opname, admin: Admin):
    with transaksi() as conn:
        return gudang.opname(conn, admin["id"], **isi.model_dump())


@router.get("/restok", tags=["Produk dan stok"], response_model=s.Halaman[s.SaranRestok])
def saran_restok(_: Admin, p: s.Paginasi, status: str | None = None):
    with transaksi() as conn:
        return s.halaman(conn, p, "SELECT * FROM restock_suggestions WHERE (%s::text IS NULL OR status=%s)",
                         (status, status))


@router.post("/restok/{id}/setujui", tags=["Produk dan stok"], response_model=s.SaranRestok)
def setujui_restok(id: s.Id, admin: Admin):
    """Hanya mencatat persetujuan. Pemesanan ke supplier tetap dilakukan manusia."""
    with transaksi() as conn:
        return gudang.putuskan_restok(conn, admin["id"], id, "disetujui")


@router.post("/restok/{id}/tolak", tags=["Produk dan stok"], response_model=s.SaranRestok)
def tolak_restok(id: s.Id, admin: Admin):
    with transaksi() as conn:
        return gudang.putuskan_restok(conn, admin["id"], id, "ditolak")


@router.post("/kasir/penjualan", tags=["Kasir dan bon"], response_model=s.HasilKasir, status_code=201)
def penjualan(isi: s.Penjualan, admin: Admin):
    with transaksi() as conn:
        return order.penjualan_langsung(
            conn,
            admin["id"],
            [i.model_dump() for i in isi.items],
            uang_diterima=isi.uang_diterima,
            metode_bayar=isi.metode_bayar,
            pengambilan=isi.pengambilan,
            ongkir=isi.ongkir,
            alamat=isi.alamat,
            customer_id=isi.customer_id,
            nama_customer=isi.nama_customer,
            nomor_wa=isi.nomor_wa,
            ref_mutasi=isi.ref_mutasi,
            nominal_dp=isi.nominal_dp,
            kunci=isi.kunci,
        )


BON = "SELECT d.*, c.nomor_wa, c.nama FROM debts d JOIN customers c ON c.id=d.customer_id"


@router.get("/bon", tags=["Kasir dan bon"], response_model=s.Halaman[s.Bon])
def daftar_bon(_: Admin, p: s.Paginasi, belum_lunas: bool = True, customer_id: int | None = None):
    with transaksi() as conn:
        return s.halaman(conn, p, BON + " JOIN orders o ON o.id=d.order_id WHERE o.status <> 'batal' "  # DP yang batal bukan bon lunas
                         "AND (NOT %s OR d.sisa > 0) AND (%s::bigint IS NULL OR d.customer_id=%s)",
                         (belum_lunas, customer_id, customer_id), "jatuh_tempo, id")


@router.post("/bon/{id}/bayar", tags=["Kasir dan bon"], response_model=s.Bon)
def bayar_bon(id: s.Id, isi: s.BayarBon, admin: Admin):
    with transaksi() as conn:
        bon.bayar(conn, admin["id"], id, isi.jumlah, isi.kunci)
        return conn.execute(BON + " WHERE d.id=%s", (id,)).fetchone()


@router.post("/bon/{id}/koreksi", tags=["Kasir dan bon"], response_model=s.Bon)
def koreksi_bon(id: s.Id, isi: s.KoreksiBon, admin: Admin):
    """Mengurangi bon karena kesalahan toko, misalnya salah kirim. Tidak dihitung sebagai uang masuk."""
    with transaksi() as conn:
        bon.koreksi(conn, admin["id"], id, **isi.model_dump())
        return conn.execute(BON + " WHERE d.id=%s", (id,)).fetchone()


@router.get("/pengingat", tags=["Kasir dan bon"], response_model=s.Halaman[s.Pengingat])
def daftar_pengingat(_: Admin, p: s.Paginasi, status: str | None = None):
    with transaksi() as conn:
        return s.halaman(conn, p, "SELECT * FROM reminders WHERE (%s::text IS NULL OR status=%s)", (status, status))


@router.post("/pengingat/{id}/setujui", tags=["Kasir dan bon"], response_model=s.Pengingat)
def setujui_pengingat(id: s.Id, admin: Admin):
    with transaksi() as conn:
        return bon.setujui_pengingat(conn, admin["id"], id)


PELANGGAN = ("SELECT c.*, (SELECT coalesce(sum(sisa),0)::bigint FROM debts d WHERE d.customer_id=c.id) AS tunggakan, "
             "(SELECT count(*) FROM orders o WHERE o.customer_id=c.id) AS jumlah_order FROM customers c")


@router.get("/pelanggan", tags=["Pelanggan"], response_model=s.Halaman[s.Pelanggan])
def daftar_pelanggan(_: Admin, p: s.Paginasi):
    with transaksi() as conn:
        return s.halaman(conn, p, PELANGGAN)


@router.patch("/pelanggan/{id}", tags=["Pelanggan"], response_model=s.Pelanggan)
def ubah_pelanggan(id: s.Id, isi: s.UbahPelanggan, admin: Admin):
    with transaksi() as conn:
        lama = conn.execute("SELECT nama, limit_bon FROM customers WHERE id=%s FOR UPDATE", (id,)).fetchone()
        if not lama:
            raise tidak_ada("Pelanggan")
        conn.execute("UPDATE customers SET nama=coalesce(%s,nama), limit_bon=coalesce(%s,limit_bon) WHERE id=%s",
                     (isi.nama, isi.limit_bon, id))
        catat(conn, f"user:{admin['id']}", "ubah_pelanggan", "customers", id, lama, isi.model_dump(exclude_none=True))
        return conn.execute(PELANGGAN + " WHERE c.id=%s", (id,)).fetchone()


# Balasan bot ada di chat_messages dan notifications; yang dipakai notifications, karena itulah teks yang diterima customer.
CHAT = ("SELECT 'masuk-' || id AS id, created_at AS waktu, 'customer' AS pengirim, jenis, isi, lampiran, "
        "NULL::text AS status_kirim, 0 AS arah, id AS nomor FROM chat_messages WHERE customer_id=%s AND arah='masuk' "
        "UNION ALL SELECT 'keluar-' || n.id, n.created_at, CASE n.jenis WHEN 'balasan_ai' THEN 'ai' "
        "WHEN 'balasan_admin' THEN 'admin' ELSE 'sistem' END, n.jenis, n.isi, n.lampiran, n.status_kirim, 1, n.id "
        "FROM notifications n JOIN customers c ON c.id=n.customer_id AND n.tujuan=c.nomor_wa WHERE n.customer_id=%s")


@router.get("/pelanggan/{id}/chat", tags=["Pelanggan"], response_model=s.Halaman[s.PesanChat])
def riwayat_chat(id: s.Id, _: Admin, p: s.Paginasi):
    """Percakapan customer dengan bot, termasuk pesan otomatis dan jawaban admin. Terbaru lebih dulu."""
    with transaksi() as conn:
        if not conn.execute("SELECT 1 FROM customers WHERE id=%s", (id,)).fetchone():
            raise tidak_ada("Pelanggan")
        return s.halaman(conn, p, CHAT, (id, id), "waktu DESC, arah DESC, nomor DESC")


@router.get("/notifikasi", tags=["Notifikasi dan log"], response_model=s.Halaman[s.Notifikasi])
def daftar_notifikasi(_: Admin, p: s.Paginasi, jenis: str | None = None, status_kirim: str | None = None,
                      belum_dibalas: bool = False):
    """`belum_dibalas=true`: hanya foto dan pertanyaan customer yang masih menunggu jawaban admin."""
    with transaksi() as conn:
        return s.halaman(conn, p, "SELECT * FROM notifications WHERE (jenis=%s OR (%s::text IS NULL AND jenis <> 'balasan_owner')) "
                         "AND (%s::text IS NULL OR status_kirim=%s) "
                         f"AND (NOT %s OR {notifikasi.BELUM_DIBALAS})",
                         (jenis, jenis, status_kirim, status_kirim, belum_dibalas))


@router.post("/notifikasi/{id}/balas", tags=["Notifikasi dan log"], response_model=s.Notifikasi)
def balas(id: s.Id, isi: s.Balasan, admin: Admin):
    """Jawaban admin untuk foto atau pertanyaan yang diteruskan agen. Dikirim ke customer lewat WhatsApp."""
    with transaksi() as conn:
        n = conn.execute("UPDATE notifications SET dibalas_pada=now() WHERE id=%s AND customer_id IS NOT NULL "
                         "AND jenis IN ('foto_customer','diteruskan') RETURNING *", (id,)).fetchone()
        if not n:
            raise Galat("tidak_bisa_dibalas", "Notifikasi ini bukan pertanyaan atau foto dari customer.")
        notifikasi.ke_customer(conn, n["customer_id"], "balasan_admin", f"Dari admin: {isi.pesan}", ("notifikasi", id))
        catat(conn, f"user:{admin['id']}", "balas_customer", "notifications", id, None, {"pesan": isi.pesan})
        return n


@router.get("/log-agen", tags=["Notifikasi dan log"], response_model=s.Halaman[s.LogAgen])
def log_agen(_: Admin, p: s.Paginasi, customer_id: int | None = None, tool: str | None = None):
    with transaksi() as conn:
        return s.halaman(conn, p, "SELECT * FROM agent_logs WHERE (%s::bigint IS NULL OR customer_id=%s) "
                         "AND (%s::text IS NULL OR tool=%s)", (customer_id, customer_id, tool, tool))
