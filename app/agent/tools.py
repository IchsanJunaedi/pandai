"""Daftar LENGKAP kemampuan agen. Tidak ada tool untuk menyetujui order, menandai lunas,
mengubah harga atau stok, maupun refund. customer_id selalu dari server lewat Konteks."""
import logging
import re
from dataclasses import dataclass, field
from datetime import datetime, timedelta
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.agent import kebutuhan, penjaga, prompt, rencana
from app.config import aturan_toko
from app.delivery import estimasi
from app.format import angka, bulat, rupiah
from app.galat import Galat
from app.inventory.service import SATUAN_BOLEH_PECAHAN
from app.orders import service as order
from app.orders.nota import daftar_item, teks_ongkir
from app.payments import link
from app.penyelamat import lepas, permintaan, sisa
from app.rag.cari import cari
from app.whatsapp import notifikasi

log = logging.getLogger("pandai.agen")
MAKS_DIBAHAS = 8


@dataclass
class Konteks:
    customer_id: int
    pesan: str                 # pesan customer yang sedang diproses, bisa gabungan beberapa pesan beruntun
    waktu_pesan: datetime
    digabung: list[int] = field(default_factory=list)  # id pesan sebelumnya yang sudah termasuk di dalam pesan
    draf_baru: int | None = None
    dikonfirmasi: int | None = None  # order yang disetujui customer di pesan ini
    dibatalkan: int | None = None    # order yang dibatalkan customer di pesan ini
    tanya_batal: int | None = None  # order yang perlu ditanyakan kepastian batalnya
    diteruskan: bool = field(default=False)
    rencana: bool = False            # sedang mengerjakan rencana, jadi jatah langkahnya lebih banyak
    langkah_id: list[int] = field(default_factory=list)  # langkah yang baru dijalankan, ditautkan ke agent_logs
    sudah_jalan: set[str] = field(default_factory=set)   # langkah versi ini yang sudah jalan di giliran ini
    tembok: bool = False             # percakapan menyangkut tembok, jadi tool rencana ikut dikirim
    dikenal: set[int] = field(default_factory=set)  # product_id yang datanya sudah dilihat LLM di giliran ini
    catatan_estimasi: str = ""       # ditempel kode di bawah balasan, bukan mengandalkan LLM


class Arg(BaseModel):
    model_config = ConfigDict(extra="forbid")


Id = Annotated[int, Field(ge=1, le=2**63 - 1)]
Jumlah = Annotated[float, Field(gt=0, le=10**7)]


class CariProduk(Arg):
    """Cari produk, spesifikasi, pengetahuan material (semen, pipa, besi, campuran cor), panduan pemakaian, masalah rumah
    (rembes, retak, bocor, mampet, keramik terangkat, jamur, rayap, karat, keran), daftar barang untuk membangun atau renovasi, atau kebijakan toko. Produknya sudah disertai harga dan stok terkini."""
    pertanyaan: Annotated[str, Field(min_length=2, max_length=300)]


class ItemCek(Arg):
    product_id: Id
    jumlah: Jumlah | None = Field(None, description="Isi kalau customer menyebut jumlah, supaya subtotal dihitung")


class CekStokHarga(Arg):
    """Hitung subtotal dan total belanja, cek apakah stoknya cukup, dan lihat penggantinya. Pakai product_id dari cari_produk
    atau daftar barang yang baru dibahas."""
    items: Annotated[list[ItemCek], Field(min_length=1, max_length=10)]
    uang_customer: Annotated[int, Field(gt=0, le=10**12)] | None = Field(
        None, description="Uang atau budget yang disebut customer, supaya jumlah yang terbeli dan sisanya dihitung")
    dibagi_orang: Annotated[int, Field(ge=2, le=100)] | None = Field(None, description="Kalau patungan: jumlah orangnya")


class BandingkanProduk(Arg):
    """Bandingkan 2 sampai 4 produk berdasarkan data toko."""
    product_ids: Annotated[list[Id], Field(min_length=2, max_length=4)]


class HitungKebutuhan(Arg):
    """Estimasi kebutuhan material. Semua jenis butuh luas_m2; cat_tembok juga jumlah_lapis; cor_beton juga tebal_cm
    (cor tiang: luas = penampang x jumlah tiang, tebal = tingginya)."""
    jenis: Literal["dinding_bata_merah", "dinding_bata_ringan", "dinding_batako", "plester", "cat_tembok", "keramik_lantai",
                   "keramik_dinding", "cor_beton", "paving"]
    luas_m2: Jumlah | None = None
    jumlah_lapis: Jumlah | None = None
    tebal_cm: Jumlah | None = None


class ItemOrder(Arg):
    product_id: Id
    jumlah: Jumlah


class PilihanBelanja(Arg):
    items: Annotated[list[ItemOrder], Field(min_length=1, max_length=10)]


class BandingkanBiaya(Arg):
    """Total 2 sampai 4 pilihan belanja dan SELISIHNYA: ganti merek, ganti bahan, "hemat berapa", "bedanya berapa".
    Isi jumlah yang ditanyakan customer; kalau tidak disebut, 1."""
    pilihan: Annotated[list[PilihanBelanja], Field(min_length=2, max_length=4)]


class BuatDrafOrder(Arg):
    """Buat draf order. Harga dan total dihitung sistem; ongkir diisi admin. Stok baru ditahan setelah
    customer mengonfirmasi lewat konfirmasi_order, bukan menunggu admin."""
    items: Annotated[list[ItemOrder], Field(min_length=1, max_length=30)]
    metode_bayar: Literal["transfer", "bon", "toko"]
    pengambilan: Literal["antar", "ambil"]
    alamat: Annotated[str, Field(max_length=500)] | None = Field(None, description="Wajib kalau antar, persis dari customer")


class KonfirmasiOrder(Arg):
    """Teruskan order ke admin setelah customer membalas setuju atas ringkasan."""
    order_id: Id


class BatalkanOrder(Arg):
    """Batalkan order atas permintaan customer. Panggilan pertama membuat sistem menanyakan kepastian; panggil lagi
    setelah customer membalas BATAL. Order yang tidak bisa dibatalkan langsung diteruskan ke admin oleh tool ini. Dipakai juga
    untuk mencatat alasan customer tidak jadi atau menunda, termasuk alasan untuk pesanan yang tadi sudah batal."""
    order_id: Id
    alasan: Literal["ongkir", "harga", "beli_lain", "belum_butuh", "terlalu_lama", "salah_pesan", "lain"] | None = Field(
        None, description="Hanya kalau customer menyebut alasannya sendiri. belum_butuh = nanti dulu, menunda, uangnya belum ada")


class CekStatusOrder(Arg):
    """Status order milik customer ini. Kosongkan order_id untuk 5 order terakhir."""
    order_id: Id | None = None


class TeruskanKeAdmin(Arg):
    """Minta bantuan admin untuk hal yang tidak bisa kamu putuskan atau tidak kamu ketahui."""
    alasan: Annotated[str, Field(min_length=3, max_length=500)]


class CatatPermintaan(Arg):
    """Catat barang yang tidak dijual toko atau stoknya kurang, supaya customer dikabari begitu ada. Panggil hanya setelah
    customer menyebut jumlahnya dan bilang mau dikabari."""
    barang: Annotated[str, Field(min_length=2, max_length=100)] = Field(description="Nama umum barangnya, ejaan baku, tanpa jumlah")
    product_id: Id | None = Field(None, description="Isi kalau barangnya dijual tetapi stoknya kurang")
    jumlah: Jumlah
    satuan: Annotated[str, Field(min_length=1, max_length=20)]
    batal: bool = Field(False, description="true kalau customer tidak mau menunggu barang itu lagi")


class DataRencana(Arg):
    """Hanya isi yang ditulis customer. Angka diperiksa terhadap chat customer."""
    luas_m2: Jumlah | None = Field(None, description="Atau isi panjang_m dan tinggi_m; luasnya dihitung sistem")
    panjang_m: Jumlah | None = None
    tinggi_m: Jumlah | None = None
    jenis_bata: Literal["bata_merah", "bata_ringan"] | None = None
    budget: Annotated[int, Field(gt=0, le=10**12)] | None = Field(None, description="Rupiah, sudah termasuk ongkir")
    abaikan_budget: bool = Field(False, description="true hanya kalau customer setuju budgetnya lewat")
    merek_semen: Annotated[str, Field(max_length=100)] | None = None
    metode_bayar: Literal["transfer", "bon", "toko"] | None = None
    pengambilan: Literal["antar", "ambil"] | None = None
    alamat: Annotated[str, Field(max_length=500)] | None = None


JenisLangkah = Literal["lengkapi_data", "hitung_bahan", "cek_stok", "cari_pengganti", "sesuaikan_budget", "buat_draf"]


class LangkahRencana(Arg):
    langkah: JenisLangkah
    alasan: Annotated[str, Field(min_length=3, max_length=200, description="Kenapa langkah ini perlu untuk customer ini")]


Langkah = Annotated[list[LangkahRencana], Field(min_length=1, max_length=6)]


class BuatRencana(Arg):
    """Susun rencana kerja kalau customer minta disiapkan semua bahan untuk membangun TEMBOK BATA. Urutan: lengkapi_data,
    hitung_bahan, cek_stok, sesuaikan_budget (hanya kalau ada budget), buat_draf."""
    tujuan: Annotated[str, Field(min_length=3, max_length=300)]
    data: DataRencana
    langkah: Langkah


class JalankanLangkah(Arg):
    """Jalankan langkah rencana berikutnya. Sistem otomatis meneruskan ke langkah-langkah setelahnya sampai draf jadi, ada
    yang gagal, atau butuh jawaban customer, jadi cukup dipanggil sekali. Status ditentukan sistem. data hanya untuk lengkapi_data
    (jawaban customer) dan buat_draf (cara bayar, antar atau ambil, alamat)."""
    langkah: JenisLangkah
    data: DataRencana | None = None


class UbahRencana(Arg):
    """Susun ulang sisa rencana setelah ada langkah gagal atau customer mengubah keinginannya. Tulis hanya langkah yang
    masih harus dikerjakan. Kalau luas atau jenis bata berubah, mulai lagi dari hitung_bahan. Ganti jenis bata atau melewati budget hanya setelah customer memilihnya."""
    alasan: Annotated[str, Field(min_length=3, max_length=300)]
    data: DataRencana | None = None
    langkah: Langkah


# --- Isi tool ---

KOLOM = "p.id AS product_id, p.nama, p.merek, p.kategori, p.satuan, p.spesifikasi, p.kegunaan"
JUDUL = "p.nama || ' (' || p.merek || ')'"


def _dijual_toko(conn, teks: str) -> list[str]:
    """Produk toko yang jenisnya disebut di dokumen, dicocokkan dari dua kata pertama namanya ('Pasir Cor', 'Besi Beton')."""
    def jenis(nama):
        return " ".join(w for w in nama.lower().split()[:2] if w.isalpha())
    nama = [r["nama"] for r in conn.execute("SELECT nama, min(id) FROM products WHERE aktif GROUP BY nama ORDER BY min(id)")]
    return [n for n in nama if re.search(rf"\b{re.escape(jenis(n))}\b", teks.lower())]


def cari_produk(conn, k: Konteks, a: CariProduk) -> dict:
    try:
        dokumen = cari(conn, a.pertanyaan)
    except Exception:  # embedding bermasalah: pencarian kata di bawah masih bisa jalan
        log.exception("Pencarian RAG gagal")
        dokumen = []
    kata = [x for x in re.findall(r"[a-z0-9/]+", a.pertanyaan.lower()) if len(x) >= 3]
    produk = conn.execute(
        f"SELECT * FROM (SELECT {KOLOM}, p.harga, s.jumlah_fisik - s.jumlah_ditahan AS tersedia, ({JUDUL}) = ANY(%s) AS dari_dokumen, "
        "(SELECT count(*) FROM unnest(%s::text[]) w WHERE position(w IN lower(p.nama || ' ' || p.merek || ' ' || p.kategori)) > 0) AS cocok "
        "FROM products p JOIN stocks s ON s.product_id=p.id WHERE p.aktif) q WHERE dari_dokumen OR cocok > 0 "
        "ORDER BY cocok DESC, dari_dokumen DESC, product_id LIMIT 8",
        ([d["judul"] for d in dokumen], kata)).fetchall()
    if not produk and not dokumen:
        return {"ditemukan": False, "pesan": "Tidak ada di data toko. Kalau customer mencari barang bangunan, katakan belum ada di "
                "toko, lalu tanyakan butuh berapa dan apakah mau dikabari kalau sudah ada. Selain itu, katakan belum tahu."}
    for p in produk:
        del p["dari_dokumen"], p["cocok"]
        p |= {"harga": rupiah(p["harga"]), "tersedia": angka(p["tersedia"])}
    return {"ditemukan": True, "produk": produk, "dokumen": [
        {"judul": d["judul"], "isi": d["isi"]} | ({"status": d["status"]} if d["status"] else {}) |
        ({"dijual_toko": _dijual_toko(conn, d["isi"])} if d["kategori"] in ("kebutuhan_bangun", "masalah_rumah") else {})
        for d in dokumen]}


def _data_harga(conn, product_ids: list[int]) -> list[dict]:
    baris = conn.execute(
        f"SELECT {KOLOM}, p.harga, p.berat_kg, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p "
        "JOIN stocks s ON s.product_id=p.id WHERE p.id = ANY(%s) AND p.aktif ORDER BY p.id", (product_ids,)).fetchall()
    if kurang := set(product_ids) - {b["product_id"] for b in baris}:
        raise Galat("tidak_ditemukan", f"product_id {sorted(kurang)} tidak ada. Pakai cari_produk dulu.")
    return baris


def _tampil(p: dict) -> dict:
    return {"product_id": p["product_id"], "nama": p["nama"], "merek": p["merek"], "satuan": p["satuan"],
            "harga_per_satuan": rupiah(p["harga"]), "tersedia": angka(p["tersedia"]),
            "harga_per_kg": rupiah(bulat(p["harga"] / p["berat_kg"])) if p["berat_kg"] else None}


MENAWARKAN = ("Jumlahnya pas dengan kebutuhan customer. Tawarkan sekali saja sebagai pilihan, sebut merek dan motifnya, dan katakan apa "
              "adanya bahwa ini stok terakhir. Jangan mendesak, dan jangan ditawarkan lagi kalau sudah ditolak.")


def _terbeli(p: dict, uang: int) -> dict:
    """Paling banyak yang bisa dibeli dengan uang itu, tanpa melebihi stok."""
    satu = Decimal("0.1") if p["satuan"] in SATUAN_BOLEH_PECAHAN else Decimal(1)
    jumlah = max(min(Decimal(uang) / p["harga"], p["tersedia"]), Decimal(0)) // satu * satu
    total = bulat(jumlah * p["harga"])
    return {"jumlah": angka(jumlah), "total": rupiah(total), "sisa_uang": rupiah(uang - total)}


def _berlaku(conn, data: dict[int, dict], items: list) -> list[dict]:
    """Data produk dengan harga yang berlaku untuk jumlah itu, sama dengan yang nanti dipasang di draf."""
    return sisa.pasang(conn, [{**data[i.product_id], "id": i.product_id, "jumlah": Decimal(str(i.jumlah or 0))} for i in items])


STOK_TERAKHIR = "Ini stok terakhir, jadi harganya khusus untuk jumlah segitu."


def cek_stok_harga(conn, k: Konteks, a: CekStokHarga) -> dict:
    data = {p["product_id"]: p for p in _data_harga(conn, [i.product_id for i in a.items])}
    hasil, total, terakhir = [], 0, []
    for i, p in zip(a.items, _berlaku(conn, data, a.items)):
        r = _tampil(p)
        if "sisa_id" in p:
            r |= {"harga_biasa": rupiah(p["harga_biasa"]), "catatan": STOK_TERAKHIR}
        elif i.jumlah:
            terakhir += sisa.tawaran(conn, p["nama"], i.jumlah, p["product_id"], p["harga"] if i.jumlah <= p["tersedia"] else None)
        if a.uang_customer:
            r["paling_banyak_terbeli"] = _terbeli(p, a.uang_customer)
        if i.jumlah:
            jumlah = Decimal(str(i.jumlah))
            total += bulat(jumlah * p["harga"])
            r |= {"jumlah": angka(jumlah), "subtotal": rupiah(bulat(jumlah * p["harga"])), "cukup": jumlah <= p["tersedia"]}
            if not r["cukup"]:
                r["pengganti"] = [_tampil(x) for x in conn.execute(
                    f"SELECT {KOLOM}, p.harga, p.berat_kg, s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p "
                    "JOIN stocks s ON s.product_id=p.id WHERE p.aktif AND p.id <> %s AND p.kategori=%s AND p.satuan=%s "
                    "AND s.jumlah_fisik - s.jumlah_ditahan >= %s ORDER BY (p.nama=%s) DESC, p.harga LIMIT 3",
                    (p["product_id"], p["kategori"], p["satuan"], jumlah, p["nama"])).fetchall()]
        hasil.append(r)
    sudah = {t["product_id"] for t in terakhir}  # jangan muncul dua kali dengan dua harga
    for r in hasil:
        if "pengganti" in r:
            r["pengganti"] = [x for x in r["pengganti"] if x["product_id"] not in sudah]
    akhir = {"produk": hasil} | ({"stok_terakhir": terakhir, "cara_menawarkan": MENAWARKAN} if terakhir else {})
    if total and all(i.jumlah for i in a.items):
        akhir["total_semua"] = rupiah(total)
        if a.dibagi_orang:
            akhir["per_orang"] = f"{rupiah(-(-total // a.dibagi_orang))} untuk {a.dibagi_orang} orang"
        if a.uang_customer:
            beda = a.uang_customer - total
            akhir |= {"uang_customer": rupiah(a.uang_customer), "sisa_uang" if beda >= 0 else "kurang_uang": rupiah(abs(beda))}
    return akhir | ({"catatan": "Belum termasuk ongkir, yang dihitung admin sesuai jarak."} if "total_semua" in akhir or a.uang_customer else {})


def bandingkan_biaya(conn, k: Konteks, a: BandingkanBiaya) -> dict:
    data = {p["product_id"]: p for p in _data_harga(conn, sorted({i.product_id for x in a.pilihan for i in x.items}))}
    hasil, total = [], []
    for x in a.pilihan:
        barang, berlaku = [], _berlaku(conn, data, x.items)
        for p in berlaku:
            jumlah = p["jumlah"]
            barang.append({"product_id": p["product_id"], "nama": f"{p['nama']} ({p['merek']})", "jumlah": f"{angka(jumlah)} {p['satuan']}",
                           "harga_per_satuan": rupiah(p["harga"]), "subtotal": rupiah(bulat(jumlah * p["harga"])),
                           "stok_cukup": jumlah <= p["tersedia"]})
        total.append(sum(bulat(p["jumlah"] * p["harga"]) for p in berlaku))
        hasil.append({"barang": barang, "total": rupiah(total[-1])})
    for r, t in zip(hasil, total):
        r["lebih_mahal_dari_yang_termurah"] = rupiah(t - min(total))
    return {"pilihan": hasil, "catatan": "Belum termasuk ongkir. Bandingkan juga kegunaannya kalau datanya ada."}


def bandingkan_produk(conn, k: Konteks, a: BandingkanProduk) -> dict:
    data = _data_harga(conn, a.product_ids)
    dokumen = {}
    for d in conn.execute("SELECT judul, isi FROM documents WHERE judul = ANY(%s) ORDER BY id",
                          ([f"{p['nama']} ({p['merek']})" for p in data],)):
        dokumen[d["judul"]] = f"{dokumen.get(d['judul'], '')}\n{d['isi']}".strip()
    hasil = [{**_tampil(p), "spesifikasi": p["spesifikasi"], "kegunaan": p["kegunaan"],
              "dokumen": dokumen.get(f"{p['nama']} ({p['merek']})")} for p in data]
    per_kg = [p for p in data if p["berat_kg"]]
    termurah = min(per_kg, key=lambda p: p["harga"] / p["berat_kg"]) if len(per_kg) == len(data) else None
    return {"produk": hasil, "termurah_per_kg": termurah and termurah["merek"],
            "catatan": "Jangan menambah klaim kualitas yang tidak ada di data ini."}


def hitung_kebutuhan(conn, k: Konteks, a: HitungKebutuhan) -> dict:
    hasil = kebutuhan.hitung(a.jenis, a.model_dump(exclude={"jenis"}))
    k.catatan_estimasi = rencana.catatan(dinding=a.jenis.startswith("dinding"))
    terakhir = [t for rumus, b in zip(aturan_toko()["kebutuhan"][a.jenis]["bahan"], hasil["bahan"]) if "produk" in rumus
                for t in sisa.tawaran(conn, rumus["produk"], b["jumlah"])]
    return hasil | {"catatan": rencana.CATATAN_OTOMATIS} | (
        {"stok_terakhir": terakhir, "cara_menawarkan": MENAWARKAN} if terakhir else {})


def _cek_dikenal(k: Konteks, items: list[ItemOrder]) -> None:
    """LLM tidak boleh memesan memakai product_id dari ingatan: nomor yang keliru berarti barang yang tertukar."""
    if asing := sorted({i.product_id for i in items} - k.dikenal):
        raise Galat("produk_belum_dicek", f"product_id {asing} belum dilihat di giliran ini. Cari dulu dengan cari_produk, "
                                          "cocokkan namanya dengan pesanan customer, lalu panggil lagi.")


def buat_draf_order(conn, k: Konteks, a: BuatDrafOrder) -> dict:
    _cek_dikenal(k, a.items)
    o = order.buat_draf(conn, k.customer_id, [i.model_dump() for i in a.items], a.metode_bayar, a.pengambilan, a.alamat)
    k.draf_baru = o["id"]
    ragu = a.pengambilan == "antar" and estimasi.desa_meragukan(a.alamat or "")
    return {"order_id": o["id"], "total": rupiah(o["total"]), "ongkir": teks_ongkir(o),
            "catatan": "Rincian pesanan dan ajakan membalas SETUJU ditempel otomatis di bawah balasanmu, jadi jangan diulang."
            } | ({"cek_alamat": f"{ragu} Tanyakan nama desa yang benar ke customer."} if ragu else {})


_KABAR = re.compile(r"kabar|\binfo|hubung|bilangin|(?:kasih|beri) ?tah?u|bejaan|wartos", re.I)
_TIDAK_MAU = re.compile(r"\b(?:ga|gak|ngga|nggak|engga|enggak|tidak|tdk|teu|ulah)\s*(?:usah|perlu|kudu|jadi|mau|minat)\b|\bga?usah\b", re.I)


def catat_permintaan(conn, k: Konteks, a: CatatPermintaan) -> dict:
    """LLM boleh meminta, kode yang memastikan jumlahnya sudah disebut di chat dan soal dikabarinya memang dibicarakan. Tanpa
    ini, orang yang cuma bertanya ikut dihitung sebagai calon pembeli dan menerima pesan yang tidak dimintanya."""
    if a.batal:
        m = permintaan.tidak_jadi(conn, k.customer_id, a.barang, a.product_id)
        return {"dicatat": False, "barang": m["barang"], "pesan": "Sudah dihapus dari daftar tunggu. Cukup jawab singkat."}
    if a.product_id:
        _cek_dikenal(k, [a])
    chat = "\n".join(r["isi"] for r in conn.execute(
        "SELECT isi FROM chat_messages WHERE customer_id=%s AND jenis='teks' AND created_at > %s - interval '24 hours'",
        (k.customer_id, k.waktu_pesan)))
    jumlah = Decimal(str(a.jumlah))
    if jumlah not in rencana.baca_angka(f"{chat} {prompt.arti_angka(chat)}"):
        raise Galat("jumlah_belum_disebut", f"Jumlah {angka(jumlah)} belum pernah disebut di chat. Tanyakan butuh berapa; jangan menebak.")
    if not _KABAR.search(chat) or _TIDAK_MAU.search(k.pesan):
        raise Galat("belum_mau_dikabari", "Customer belum bilang mau dikabari. Tanyakan dulu apakah mau dikabari kalau barangnya sudah ada.")
    m = permintaan.catat_baru(conn, k.customer_id, a.barang, a.product_id, jumlah, a.satuan)
    return {"dicatat": True, "barang": m["barang"], "jumlah": f"{angka(m['jumlah'])} {m['satuan']}",
            "pesan": "Cukup bilang akan dikabari di chat ini kalau barangnya sudah ada. Jangan menjanjikan kapan atau pasti ada."}


def baru_dibahas(conn, customer_id: int, sebelum: datetime) -> list[dict]:
    """Barang dari beberapa pencarian terakhir dengan harga dan stok SAAT INI, supaya LLM tidak perlu mencarinya lagi."""
    urut, ditawarkan = {}, {}
    for r in conn.execute(
            "SELECT hasil FROM agent_logs WHERE customer_id=%s AND tool IN ('cari_produk','cek_stok_harga','bandingkan_biaya','hitung_kebutuhan') "
            "AND created_at BETWEEN %s - interval '3 hours' AND now() ORDER BY id DESC LIMIT 4", (customer_id, sebelum)):
        terakhir = r["hasil"].get("stok_terakhir") or []
        ditawarkan = {t["product_id"]: t for t in terakhir} | ditawarkan
        baris = [*terakhir, *(r["hasil"].get("produk") or []), *(b for p in r["hasil"].get("pilihan") or [] for b in p["barang"])]
        urut |= {p["product_id"]: None for p in baris if p["product_id"] not in urut}
    data = {p["product_id"]: p for p in conn.execute(
        "SELECT p.id AS product_id, p.nama || ' (' || p.merek || ')' AS nama, p.satuan, p.harga, "
        "s.jumlah_fisik - s.jumlah_ditahan AS tersedia FROM products p JOIN stocks s ON s.product_id=p.id "
        "WHERE p.id = ANY(%s) AND p.aktif", (list(urut)[:MAKS_DIBAHAS],))}
    hasil = []
    for i in (i for i in urut if i in data):
        p = data[i] | {"harga": rupiah(data[i]["harga"]), "tersedia": angka(data[i]["tersedia"])}
        if t := ditawarkan.get(i):  # harga sisa yang tadi ditawarkan, dihitung ulang karena stoknya bisa sudah berubah
            jumlah = Decimal(t["jumlah"].replace(",", "."))
            x = sisa.pasang(conn, [data[i] | {"id": i, "jumlah": jumlah}])[0]
            if "sisa_id" in x:
                p["harga_stok_terakhir"] = f"{rupiah(x['harga'])} per {p['satuan']} kalau ambil {t['jumlah']} {p['satuan']}"
        hasil.append(p)
    return hasil


def draf_menunggu(conn, customer_id: int, sebelum: datetime) -> list[int]:
    """Draf yang ringkasan terakhirnya sudah terkirim ke customer. Yang masih antre atau gagal belum boleh disetujui."""
    return [r["id"] for r in conn.execute(
        "SELECT id FROM orders o WHERE customer_id=%s AND status='draf' AND ringkasan_dikirim_pada < %s "
        "AND ringkasan_dikirim_pada > now() - %s AND coalesce(("
        "SELECT status_kirim FROM notifications n WHERE n.ref_type='order' AND n.ref_id=o.id "
        "AND n.jenis IN ('balasan_ai','order_diubah') ORDER BY n.id DESC LIMIT 1), 'terkirim') IN ('terkirim','simulasi') "
        "ORDER BY id",
        (customer_id, sebelum, timedelta(days=aturan_toko()["waktu"]["masa_draf_hari"])))]


def _barang(conn, order_id: int) -> list[dict]:
    return [{"product_id": i["product_id"], "nama": f"{i['nama']} ({i['merek']})", "jumlah": angka(i["jumlah"]),
             "satuan": i["satuan"], "harga_satuan": rupiah(i["harga_satuan"])} for i in daftar_item(conn, order_id)]


def isi_draf(conn, ids: list[int]) -> list[dict]:
    """Isi draf untuk LLM, supaya perubahan pesanan memakai barang yang sama dan bukan tebakan dari chat."""
    return [{"order": f"#{o['id']}", "barang": _barang(conn, o["id"]), "ongkir": teks_ongkir(o), "total": rupiah(o["total"]),
             "metode_bayar": o["metode_bayar"], "pengambilan": o["pengambilan"]}
            | ({"alamat": o["alamat"]} if o["alamat"] else {})
            | ({"disesuaikan_admin": True} if o["dikonfirmasi_pada"] else {})
            for o in conn.execute("SELECT * FROM orders WHERE id = ANY(%s) ORDER BY id", (ids,))]


def _langkah_berikutnya(o: dict) -> str:
    """Urutan sesudah konfirmasi, supaya LLM tidak mengarangnya."""
    if o["metode_bayar"] == "toko":
        return "Setelah admin menyetujui, barang disiapkan. Customer dikabari saat siap diambil, lalu membayar di toko."
    akhir = "diantar" if o["pengambilan"] == "antar" else "customer dikabari saat siap diambil"
    if o["metode_bayar"] == "transfer":
        bukti = "mengunggah foto buktinya lewat link di tagihan itu" if link.aktif() else "mengirim foto buktinya"
        return (f"Setelah admin menyetujui, tagihan dikirim lewat chat ini. Customer transfer dan {bukti}. "
                f"Setelah admin memastikan uangnya masuk, barang disiapkan, lalu {akhir}.")
    return f"Setelah admin menyetujui bonnya, barang disiapkan, lalu {akhir}."


def konfirmasi_order(conn, k: Konteks, a: KonfirmasiOrder) -> dict:
    # LLM boleh meminta, tetapi kode yang memastikan customer benar-benar setuju di pesan INI,
    # dan ringkasannya sudah terkirim sebelum pesan ini.
    draf = draf_menunggu(conn, k.customer_id, k.waktu_pesan)
    if a.order_id not in draf:
        raise Galat("belum_ada_ringkasan", "Tidak ada ringkasan order itu yang menunggu persetujuan customer.")
    if not penjaga.menyetujui(k.pesan, a.order_id, len(draf) > 1, a.order_id in lepas.ditanyakan(conn, k.customer_id, k.waktu_pesan)):
        raise Galat("belum_setuju", f"Customer belum jelas menyetujui. Minta balas: SETUJU #{a.order_id}")
    # Kalau yang terakhir ditanyakan adalah pembatalan, "ya" saja bermakna ganda.
    if a.order_id in batal_menunggu(conn, k.customer_id, k.waktu_pesan) and "setuju" not in k.pesan.lower():
        raise Galat("belum_setuju", f"Customer baru ditanya soal pembatalan. Minta balas: SETUJU #{a.order_id} "
                                    f"atau BATAL #{a.order_id}")
    try:
        with conn.transaction():
            o = order.konfirmasi(conn, k.customer_id, a.order_id)
    except Galat as e:
        if e.kode == "stok_kurang" and (r := rencana.buka_lagi(conn, k, a.order_id, e.pesan)):
            return {"error": e.kode, "pesan": e.pesan, "rencana": r}
        raise
    conn.execute("UPDATE rencana SET status='selesai' WHERE order_id=%s AND status='aktif'", (a.order_id,))
    k.dikonfirmasi = o["id"]
    return {"order_id": o["id"], "status": "menunggu persetujuan admin",
            "stok": "Sudah ditahan untuk customer ini sejak sekarang, selama order belum batal.",
            "langkah_berikutnya": _langkah_berikutnya(o)}


def batal_menunggu(conn, customer_id: int, sebelum: datetime) -> list[int]:
    """Order yang pembatalannya sudah ditanyakan dalam 24 jam terakhir dan belum dijawab dengan ringkasan baru."""
    return [r["id"] for r in conn.execute(
        "SELECT id FROM orders WHERE customer_id=%s AND status NOT IN ('batal','selesai') AND tanya_batal_pada < %s "
        "AND tanya_batal_pada > %s - interval '24 hours' "
        "AND tanya_batal_pada > coalesce(ringkasan_dikirim_pada, '-infinity') ORDER BY id",
        (customer_id, sebelum, sebelum))]


STATUS_BAYAR = {"menunggu": "belum ada bukti transfer", "bukti_masuk": "bukti sudah masuk, sedang dicek admin",
                "ditolak": "bukti ditolak admin, perlu bukti baru", "lunas": "sudah lunas, bukti tidak perlu diminta lagi",
                "refund": "sudah direfund"}


def _status_bayar(conn, customer_id: int, order_id: int) -> str:
    """Hanya untuk order milik customer ini, supaya tidak membocorkan pembayaran orang lain."""
    p = conn.execute("SELECT p.status FROM payments p JOIN orders o ON o.id=p.order_id WHERE o.id=%s AND o.customer_id=%s",
                     (order_id, customer_id)).fetchone()
    return STATUS_BAYAR[p["status"]] if p else "belum ada pembayaran tercatat"


def batalkan_order(conn, k: Konteks, a: BatalkanOrder) -> dict:
    # Sama seperti konfirmasi: kode yang memastikan customer sudah ditanya dan menjawab batal di pesan INI.
    ditanya = batal_menunggu(conn, k.customer_id, k.waktu_pesan)
    yakin = a.order_id in ditanya and penjaga.membatalkan(k.pesan, a.order_id, len(ditanya) > 1)
    dicatat = bool(a.alasan) and penjaga.ada_alasan(k.pesan) and lepas.catat_alasan(
        conn, k.customer_id, a.order_id, a.alasan, penjaga.samarkan(k.pesan))
    if not yakin and a.order_id in lepas.ditanyakan(conn, k.customer_id, k.waktu_pesan):
        # Sistem sudah bertanya "masih mau dilanjut?", jadi jawabannya tidak perlu dipastikan sekali lagi.
        if penjaga.menyetujui(k.pesan, a.order_id, False, True):
            raise Galat("bukan_batal", "Customer menjawab JADI, bukan batal. Panggil konfirmasi_order.")
        yakin = penjaga.tidak_jadi(k.pesan)
    if not yakin and dicatat and not penjaga.tidak_jadi(k.pesan) and (sampai := lepas.disimpan_sampai(conn, a.order_id)):
        return {"order_id": a.order_id, "dibatalkan": False, "alasan_dicatat": True, "disimpan_sampai": sampai,
                "pesan": "Customer hanya menunda. Pesanannya TETAP ADA dan tidak ada pertanyaan batal yang dikirim, jadi jangan "
                         f"membahas pembatalan. Sampaikan singkat bahwa pesanannya disimpan sampai {sampai} dan bisa dilanjut "
                         f"dengan membalas SETUJU #{a.order_id}. Jangan membujuk."}
    try:
        order.batal_oleh_customer(conn, k.customer_id, a.order_id, terapkan=yakin)
    except Galat as e:
        if e.kode == "sudah_batal" and dicatat:
            return {"order_id": a.order_id, "dibatalkan": True, "alasan_dicatat": True, "pesan": "Cukup ucapkan terima kasih atas infonya."}
        if e.kode not in ("batal_perlu_admin", "tidak_ditemukan"):
            raise
        teruskan_ke_admin(conn, k, TeruskanKeAdmin(alasan=f"Minta membatalkan order #{a.order_id}. {e.pesan}"))
        return {"dibatalkan": False, "diteruskan": True, "pesan": f"{e.pesan} Sudah diteruskan ke admin.",
                "status_bayar": _status_bayar(conn, k.customer_id, a.order_id)}
    if yakin:
        k.dibatalkan = a.order_id
        lepas.catat(conn, a.order_id, "belum_disebut")  # alasan yang sudah disebut tidak tertimpa
        return {"order_id": a.order_id, "dibatalkan": True, "alasan_dicatat": dicatat}
    k.tanya_batal = a.order_id
    return {"order_id": a.order_id, "dibatalkan": False,
            "pesan": "BELUM dibatalkan. Pertanyaan kepastian dan cara membalasnya ditempel otomatis di bawah balasanmu, jadi "
                     "jangan diulang. Cukup tulis \"Baik, Kak.\" atau jawab hal lain yang ditanyakan."}


def cek_status_order(conn, k: Konteks, a: CekStatusOrder) -> dict:
    baris = conn.execute(
        "SELECT o.id AS order_id, o.status, o.total, o.ongkir, o.ongkir_diisi, o.metode_bayar, o.pengambilan, o.alamat, o.siap_pada IS NOT NULL AS siap, "
        "o.alasan_batal, (SELECT to_char(d.jadwal, 'DD-MM-YYYY HH24:MI') FROM deliveries d WHERE d.order_id=o.id "
        "AND d.status IN ('dijadwalkan','dikirim','bukti_masuk') ORDER BY d.id DESC LIMIT 1) AS jadwal_kirim, "
        "(SELECT to_char(d.tiba_dari, 'HH24.MI') || '-' || to_char(d.tiba_sampai, 'HH24.MI') || ' WIB, tergantung lalu lintas' "
        "FROM deliveries d WHERE d.order_id=o.id AND d.status='dikirim') AS perkiraan_tiba "
        "FROM orders o WHERE o.customer_id=%s "
        "AND (%s::bigint IS NULL OR o.id=%s) ORDER BY o.id DESC LIMIT 5",
        (k.customer_id, a.order_id, a.order_id)).fetchall()
    if not baris:
        return {"pesan": "Order tidak ditemukan."}
    for b in baris:  # setelah berangkat, jadwal lama bisa berbeda dari jam yang sudah dikabarkan ke customer
        b.pop("jadwal_kirim" if b["perkiraan_tiba"] else "perkiraan_tiba")
        b["ongkir"] = teks_ongkir(b)
        b.pop("ongkir_diisi")
    return {"orders": [{**b, "barang": _barang(conn, b["order_id"]), "total": rupiah(b["total"]), "status_bayar": _status_bayar(conn, k.customer_id, b["order_id"])}
                       for b in baris]}


def teruskan_ke_admin(conn, k: Konteks, a: TeruskanKeAdmin) -> dict:
    if not k.diteruskan:  # satu pesan customer cukup satu notifikasi
        notifikasi.ke_admin(conn, "diteruskan", f"Customer butuh bantuan: {a.alasan}\nPesan customer: {k.pesan[:500]}",
                            k.customer_id)
        k.diteruskan = True
    return {"diteruskan": True, "pesan": "Admin akan membalas lewat chat ini."}


def buat_rencana(conn, k: Konteks, a: BuatRencana) -> dict:
    return rencana.buat(conn, k, a.tujuan, a.data.model_dump(), [x.model_dump() for x in a.langkah])


def jalankan_langkah(conn, k: Konteks, a: JalankanLangkah) -> dict:
    return rencana.jalankan(conn, k, a.langkah, a.data.model_dump() if a.data else {})


def ubah_rencana(conn, k: Konteks, a: UbahRencana) -> dict:
    return rencana.ubah(conn, k, a.alasan, a.data.model_dump() if a.data else {}, [x.model_dump() for x in a.langkah])


TOOLS = {f.__name__: (f, skema) for f, skema in [
    (cari_produk, CariProduk), (cek_stok_harga, CekStokHarga), (bandingkan_produk, BandingkanProduk),
    (bandingkan_biaya, BandingkanBiaya),
    (hitung_kebutuhan, HitungKebutuhan), (buat_draf_order, BuatDrafOrder), (konfirmasi_order, KonfirmasiOrder),
    (batalkan_order, BatalkanOrder), (cek_status_order, CekStatusOrder), (teruskan_ke_admin, TeruskanKeAdmin),
    (catat_permintaan, CatatPermintaan), (buat_rencana, BuatRencana), (jalankan_langkah, JalankanLangkah), (ubah_rencana, UbahRencana)]}


TOOL_RENCANA = {"buat_rencana", "jalankan_langkah", "ubah_rencana"}
_SOAL_TEMBOK = re.compile(r"t[ea]?mbo?k|dinding|\bbata\b|hebel|pagar", re.I)


def soal_tembok(teks: list[str]) -> bool:
    """Tool rencana cukup besar, jadi hanya dikirim ke LLM kalau percakapannya menyangkut tembok."""
    return any(_SOAL_TEMBOK.search(t) for t in teks)


_TIDAK_PERLU = {"title", "additionalProperties", "maximum", "maxLength"}


def _ringkas(x):
    """Skema untuk LLM tanpa bagian yang hanya memakan token. Batasnya tetap diperiksa Pydantic saat tool dijalankan."""
    if isinstance(x, list):
        return [_ringkas(v) for v in x]
    if not isinstance(x, dict):
        return x
    if {"type": "null"} in x.get("anyOf", []):  # isian opsional: cukup tidak masuk daftar required
        isi = [v for v in x["anyOf"] if v != {"type": "null"}]
        x = {k: v for k, v in x.items() if k not in ("anyOf", "default")} | (isi[0] if len(isi) == 1 else {"anyOf": isi})
    return {k: ({n: _ringkas(v) for n, v in x[k].items()} if k in ("properties", "$defs") else _ringkas(v))
            for k, v in x.items() if k not in _TIDAK_PERLU}


def definisi(rencana: bool = True, daftar: dict | None = None) -> list[dict]:
    """Format tool untuk OpenAI, dibuat dari model Pydantic di atas."""
    hasil = []
    for nama, (_, skema) in (TOOLS if daftar is None else daftar).items():
        if nama in TOOL_RENCANA and not rencana:
            continue
        parameter = skema.model_json_schema()
        parameter = _ringkas(parameter)
        if nama in TOOL_RENCANA - {"buat_rencana"}:  # isian lengkapnya cukup ditulis sekali, di buat_rencana
            del parameter["$defs"]["DataRencana"]
            parameter["properties"]["data"] = {"type": "object", "description":
                                               "Isiannya sama dengan data di buat_rencana: " + ", ".join(DataRencana.model_fields)}
            if not parameter["$defs"]:
                del parameter["$defs"]
        hasil.append({"type": "function", "function": {
            "name": nama, "description": parameter.pop("description"), "parameters": parameter}})
    return hasil
