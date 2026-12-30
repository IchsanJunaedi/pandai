"""Chat dari nomor owner (ADMIN_WA). AI menuliskan stok masuk dan menjawab pertanyaan soal toko. Stok baru berubah setelah owner
membalas YA. Tidak ada tool untuk harga, pelunasan, pengembalian uang, atau persetujuan pesanan: semua itu tetap di dashboard."""
import json
import logging
import re
import threading
from dataclasses import dataclass, field
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Annotated

from pydantic import Field

from app.agent import loop, penjaga, prompt, rencana, tools
from app.config import ZONA, aturan_toko, pengaturan
from app.db import transaksi
from app.format import angka, rupiah
from app.galat import Galat
from app.inventory import service as gudang
from app.penyelamat import laporan as penyelamat
from app.reports import service as laporan
from app.whatsapp import notifikasi

log = logging.getLogger("pandai.owner")
MAKS_RIWAYAT = 10
MAKS_BON = 15
MAKS_HARI_LAPORAN = 92
MAAF = "Maaf, sedang ada gangguan jadi belum bisa dijawab. Coba kirim lagi sebentar lagi, atau buka dashboard."
AJAKAN = "Kalau betul, balas YA."
BUKAN_TEKS = {"foto": "Foto belum bisa saya baca. Tolong ketik barang dan jumlahnya, misalnya: semen garudaku masuk 100.",
              "suara": "Pesan suara belum bisa saya dengarkan. Tolong diketik saja ya.",
              "lain": "Kiriman itu belum bisa saya baca. Tolong diketik saja ya."}
_kunci = threading.Lock()  # satu nomor owner, jadi cukup satu antrean

SISTEM = """Kamu PANDAI, asisten WhatsApp {nama_toko}, toko material bangunan. Yang chat di sini pemilik toko, bukan pembeli.
Jawab dalam bahasa Indonesia sehari-hari seperti karyawan melapor ke pemilik: langsung ke isinya, 1 sampai 3 kalimat pendek. Jangan
memakai tabel, judul, atau tanda pisah panjang, jangan menyebut tool atau sistem, dan jangan menutup dengan tawaran bantuan.
Jangan memakai sapaan Pak, Bu, Kang, atau Teh, karena belum tentu benar.

Mencatat barang masuk:
- Cari barangnya dengan cari_barang, lalu panggil usulkan_stok_masuk. Rincian dan ajakan membalas YA ditempel otomatis di bawah
  balasanmu, jadi cukup tulis satu kalimat pendek, misalnya "Saya siapkan catatannya, tolong dicek dulu."
- Kalau yang cocok lebih dari satu merek atau ukuran dan pemilik tidak menyebut yang mana, sebutkan pilihannya dan tanyakan. Jangan
  menebak.
- Kalau jumlahnya belum disebut, atau satuannya berbeda dari satuan barang itu (pasir dicatat per m3 tetapi yang disebut "2 truk"),
  tanyakan jumlahnya dalam satuan barang itu. Jangan mengubah satuan sendiri.
- Kalau pemilik membetulkan atau menambah barang sebelum membalas YA, panggil usulkan_stok_masuk lagi dengan daftar LENGKAPNYA.
- Setelah pemilik membalas YA atau membatalkan, panggil putuskan_stok_masuk. Jangan bilang sudah dicatat kecuali hasil tool menyebut
  dicatat: true. Stok terbarunya ditempel otomatis, jadi balasanmu cukup "Sudah dicatat." tanpa menyebut barang atau angkanya lagi.
- Kalau yang sudah dicatat ternyata keliru, betulkan di dashboard: menu Stok, pilih Hitung ulang, lalu isi jumlah yang benar-benar ada
  di toko. Jangan menghitungkan angkanya.
- Barang yang tidak ada di daftar toko harus ditambah dulu di dashboard, menu Barang, karena perlu harga jual.

Menjawab pertanyaan:
- Penjualan, uang masuk, barang terlaris, barang yang dicari, atau kenapa pesanan tidak jadi: laporan_toko. Bon: daftar_bon. Sisa
  stok: cari_barang. Apa yang perlu dikerjakan: cek_tugas.
- Semua angka hanya dari hasil tool. Jangan menghitung uang sendiri. Kalau datanya tidak ada, katakan belum ada.

Yang harus lewat dashboard{alamat}, sebut nama menunya persis seperti ini: mengubah harga atau menambah barang (menu Barang),
mengurangi stok karena rusak atau hilang (menu Stok, Hitung ulang), menyetujui atau menolak pesanan (menu Persetujuan), membatalkan
pesanan atau mengembalikan uang (menu Transaksi), mencatat pelunasan bon (menu Bon & pengingat), dan membalas pembeli (menu Pelanggan &
chat). Katakan apa adanya; jangan berjanji mengerjakan atau meneruskannya.
Nomor ini juga menerima kabar toko, misalnya pesanan baru, bukti bayar, dan pertanyaan pembeli. Kalau pemilik membalas kabar itu di
sini ("setujui", "bilang aja besok"), beri tahu bahwa itu belum tersampaikan dan harus lewat dashboard."""


@dataclass
class Konteks:
    pesan: str
    waktu_pesan: datetime
    customer_id: None = None  # agent_logs tanpa customer berarti chat owner
    rencana: bool = False
    langkah_id: list[int] = field(default_factory=list)
    dikenal: set[int] = field(default_factory=set)
    usulan: int | None = None
    tempel: dict[str, str] = field(default_factory=dict)  # ditulis kode di bawah balasan, supaya angkanya pasti benar


class CariBarang(tools.Arg):
    """Cari barang di toko beserta stoknya. Satu panggilan untuk satu jenis barang."""
    pertanyaan: Annotated[str, Field(min_length=2, max_length=300)]


class ItemMasuk(tools.Arg):
    product_id: tools.Id
    jumlah: tools.Jumlah = Field(description="Dalam satuan barang itu, persis seperti yang disebut pemilik")


class UsulkanStokMasuk(tools.Arg):
    """Siapkan catatan barang masuk. Stok BELUM berubah sampai pemilik membalas YA. Menggantikan catatan sebelumnya yang belum dijawab."""
    items: Annotated[list[ItemMasuk], Field(min_length=1, max_length=20)]


class PutuskanStokMasuk(tools.Arg):
    """Catat (simpan=true) atau batalkan (simpan=false) catatan barang masuk yang sedang menunggu jawaban pemilik."""
    simpan: bool


class LaporanToko(tools.Arg):
    """Penjualan, uang masuk, barang terlaris, barang yang dicari pembeli, dan alasan pesanan tidak jadi. Untuk satu hari, isi tanggal
    yang sama."""
    dari: date
    sampai: date


class DaftarBon(tools.Arg):
    """Siapa yang belum melunasi bon. Daftarnya ditempel otomatis di bawah balasanmu."""
    nama: Annotated[str, Field(max_length=100)] | None = Field(None, description="Hanya kalau pemilik menyebut nama orangnya")


class CekTugas(tools.Arg):
    """Jumlah hal yang menunggu dikerjakan di dashboard: pesanan, bukti bayar, pertanyaan pembeli, dan lainnya."""


# --- Barang masuk ---

BARANG = ("SELECT p.id AS product_id, p.nama, p.merek, p.satuan, p.harga, s.jumlah_fisik, s.jumlah_ditahan, "
          "(SELECT coalesce(sum(m.jumlah),0) FROM stock_movements m WHERE m.product_id=p.id AND m.jenis='masuk' AND m.user_id IS NOT NULL "
          " AND m.created_at >= current_date) AS masuk_hari_ini, "
          "(SELECT count(*) FROM permintaan t WHERE t.product_id=p.id AND t.status='menunggu') AS menunggu "
          "FROM products p JOIN stocks s ON s.product_id=p.id WHERE p.id = ANY(%s) AND p.aktif ORDER BY p.id")
# Bilangan yang ditulis dengan huruf tidak dibaca ulang oleh kode; angkanya tetap dilihat pemilik sebelum membalas YA.
_BILANGAN = re.compile(r"\b(?:se|sa)(?:puluh|belas|ratus|ribu|rebu)|\b(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan|setengah|"
                       r"satengah|hiji|tilu|opat|genep|dalapan|salapan)\b", re.I)


def cari_barang(conn, k: Konteks, a: CariBarang) -> dict:
    ids = [p["product_id"] for p in tools.cari_produk(conn, k, tools.CariProduk(pertanyaan=a.pertanyaan)).get("produk", [])]
    barang = {b["product_id"]: b for b in conn.execute(BARANG, (ids,))}
    if not barang:
        return {"ditemukan": False, "pesan": "Tidak ada di daftar barang toko."}
    return {"ditemukan": True, "barang": [
        {"product_id": i, "nama": b["nama"], "merek": b["merek"], "satuan": b["satuan"], "harga_jual": rupiah(b["harga"]),
         "stok": angka(b["jumlah_fisik"])} | ({"sudah_dipesan_pembeli": angka(b["jumlah_ditahan"])} if b["jumlah_ditahan"] else {})
        for i in ids if (b := barang.get(i))]}


def _nama(b: dict) -> str:
    return f"{b['nama']} ({b['merek']})"


def _menunggu(conn) -> dict | None:
    return conn.execute("SELECT * FROM usulan_stok WHERE status='menunggu' AND created_at > now() - %s FOR UPDATE",
                        (timedelta(hours=aturan_toko()["owner"]["usulan_jam"]),)).fetchone()


def _isi_usulan(conn, u: dict | None) -> list[dict]:
    if not u:
        return []
    barang = {b["product_id"]: b for b in conn.execute(BARANG, ([i["product_id"] for i in u["items"]],))}
    return [{"product_id": i["product_id"], "barang": _nama(b), "jumlah": f"{angka(Decimal(i['jumlah']))} {b['satuan']}"}
            for i in u["items"] if (b := barang.get(i["product_id"]))]


def usulkan_stok_masuk(conn, k: Konteks, a: UsulkanStokMasuk) -> dict:
    jumlah = {i.product_id: Decimal(str(i.jumlah)) for i in a.items}
    if len(jumlah) < len(a.items):
        raise Galat("barang_dobel", "Barang yang sama cukup ditulis satu kali.")
    if asing := sorted(set(jumlah) - k.dikenal):
        raise Galat("barang_belum_dicek", f"product_id {asing} belum dilihat di giliran ini. Cari dulu dengan cari_barang.")
    barang = conn.execute(BARANG, (list(jumlah),)).fetchall()
    if len(barang) < len(jumlah):
        raise Galat("tidak_ditemukan", "Ada barang yang sudah tidak dijual. Cari lagi dengan cari_barang.")
    chat = "\n".join(r["isi"] for r in conn.execute(
        "SELECT isi FROM chat_owner WHERE arah='masuk' AND created_at BETWEEN %s - interval '24 hours' AND %s", (k.waktu_pesan, k.waktu_pesan)))
    tertulis = rencana.baca_angka(f"{chat} {prompt.arti_angka(chat)}")
    baris = []
    for b in barang:
        n = jumlah[b["product_id"]]
        if n not in tertulis and not _BILANGAN.search(chat):
            raise Galat("jumlah_belum_disebut", f"Jumlah {angka(n)} untuk {_nama(b)} tidak ada di chat pemilik. Tanyakan jumlahnya.")
        if n != n.to_integral_value() and b["satuan"] not in gudang.SATUAN_BOLEH_PECAHAN:
            raise Galat("jumlah_harus_bulat", f"{_nama(b)} dihitung per {b['satuan']}, jadi jumlahnya harus bulat.")
        baris.append(f"- {_nama(b)}: tambah {angka(n)} {b['satuan']}, dari {angka(b['jumlah_fisik'])} jadi {angka(b['jumlah_fisik'] + n)}")
        if b["masuk_hari_ini"]:
            baris.append(f"  Hari ini sudah tercatat masuk {angka(b['masuk_hari_ini'])} {b['satuan']}. Pastikan bukan kiriman yang sama.")
    if orang := sum(b["menunggu"] for b in barang):
        baris.append(f"\nAda {orang} pembeli yang menunggu barang ini. Yang jumlahnya cukup langsung dikabari.")
    conn.execute("UPDATE usulan_stok SET status='diganti', diputuskan_pada=now() WHERE status='menunggu'")
    k.usulan = conn.execute("INSERT INTO usulan_stok (items) VALUES (%s) RETURNING id", (json.dumps(
        [{"product_id": i, "jumlah": str(n)} for i, n in sorted(jumlah.items())]),)).fetchone()["id"]
    k.tempel["usulan"] = "Barang masuk:\n" + "\n".join(baris) + f"\n\n{AJAKAN}"
    return {"disiapkan": True, "pesan": "Rincian dan ajakan membalas YA ditempel otomatis, jadi jangan diulang. Stok belum berubah."}


def _baru_ditanyakan(conn, k: Konteks, usulan_id: int) -> bool:
    """YA hanya berlaku kalau rinciannya memang pesan terakhir yang diterima owner. Nomor ini juga menerima kabar pesanan, jadi "ya"
    setelah kabar lain bisa bermaksud apa saja."""
    r = conn.execute("SELECT ref_type, ref_id FROM notifications WHERE tujuan=%s AND created_at < %s ORDER BY id DESC LIMIT 1",
                     (pengaturan().admin_wa, k.waktu_pesan)).fetchone()
    return bool(r) and (r["ref_type"], r["ref_id"]) == ("usulan_stok", usulan_id)


def putuskan_stok_masuk(conn, k: Konteks, a: PutuskanStokMasuk) -> dict:
    u = _menunggu(conn)
    if not u:
        raise Galat("tidak_ada_catatan", "Tidak ada barang masuk yang menunggu jawaban. Kalau pemilik menyebut barang baru, pakai "
                                         "usulkan_stok_masuk.")
    if a.simpan and not penjaga.menyetujui(k.pesan, 0, False):
        raise Galat("belum_ya", "Pesan ini bukan persetujuan yang jelas. Kalau ada yang diubah, panggil usulkan_stok_masuk lagi; kalau "
                                "tidak, minta pemilik membalas YA.")
    if a.simpan and not _baru_ditanyakan(conn, k, u["id"]):
        raise Galat("tanya_ulang", "Setelah rincian itu ada pesan lain yang masuk ke pemilik, jadi belum tentu YA ini untuk barang masuk. "
                                   "Panggil usulkan_stok_masuk lagi dengan isi yang sama supaya rinciannya dikirim ulang.")
    conn.execute("UPDATE usulan_stok SET status=%s, diputuskan_pada=now() WHERE id=%s", ("dicatat" if a.simpan else "batal", u["id"]))
    k.tempel.pop("usulan", None)
    if not a.simpan:
        return {"dicatat": False, "dibatalkan": True}
    barang = {b["product_id"]: b for b in conn.execute(BARANG, ([i["product_id"] for i in u["items"]],))}
    baris, dikabari = [], 0
    for i in u["items"]:  # sudah urut product_id, supaya dua transaksi tidak saling mengunci
        if not (b := barang.get(i["product_id"])):
            raise Galat("tidak_ditemukan", "Ada barang yang sudah tidak dijual, jadi belum ada yang dicatat. Siapkan ulang catatannya.")
        baru = gudang.catat_masuk(conn, _user_id(conn), i["product_id"], Decimal(i["jumlah"]), catatan="Lewat WhatsApp")
        dikabari += baru["pelanggan_dikabari"]
        baris.append(f"- {_nama(b)}: {angka(baru['jumlah_fisik'])} {b['satuan']}")
    k.tempel["tercatat"] = "Stok sekarang:\n" + "\n".join(baris) + (
        f"\n\n{dikabari} pembeli yang menunggu sudah dikabari." if dikabari else "")
    return {"dicatat": True, "pesan": "Stok terbaru ditempel otomatis. Cukup balas: Sudah dicatat."}


def _user_id(conn) -> int:
    """Akun yang tertulis di riwayat stok: admin dengan nomor yang sama, atau admin pertama."""
    r = conn.execute("SELECT id FROM users WHERE role='admin' AND aktif ORDER BY (nomor_wa=%s) DESC NULLS LAST, id LIMIT 1",
                     (pengaturan().admin_wa,)).fetchone()
    if not r:
        raise Galat("tidak_ada_admin", "Belum ada akun admin yang aktif.")
    return r["id"]


# --- Pertanyaan ---

TERLARIS = """
SELECT p.nama || ' (' || p.merek || ')' AS barang, sum(i.jumlah) AS jumlah, p.satuan, sum(round(i.jumlah * i.harga_satuan))::bigint AS nilai
FROM orders o JOIN order_items i ON i.order_id=o.id JOIN products p ON p.id=i.product_id
WHERE o.status='selesai' AND o.selesai_pada >= %s::date AND o.selesai_pada < %s::date + 1 GROUP BY p.id ORDER BY nilai DESC, p.id LIMIT 5"""


def laporan_toko(conn, k: Konteks, a: LaporanToko) -> dict:
    if not timedelta(0) <= a.sampai - a.dari < timedelta(days=MAKS_HARI_LAPORAN):
        raise Galat("rentang_salah", f"Tanggal awal harus sebelum tanggal akhir, paling lama {MAKS_HARI_LAPORAN} hari.")
    r = laporan.rekap(conn, a.dari, a.sampai)
    p, m = r["penjualan"], r["uang_masuk"]
    lepas = penyelamat.teks(penyelamat.hitung(conn, a.dari, a.sampai))
    return {
        "dari": f"{a.dari:%d-%m-%Y}", "sampai": f"{a.sampai:%d-%m-%Y}",
        "penjualan_selesai": {"pesanan": p["jumlah_order"], "total": rupiah(p["total"]), "dari_kasir": rupiah(p["kasir"]),
                              "dari_whatsapp": rupiah(p["whatsapp"])},
        "uang_masuk": {"total": rupiah(m["total"]), "transfer": rupiah(m["transfer"]), "di_toko": rupiah(m["toko"]),
                       "pelunasan_bon": rupiah(m["pelunasan_bon"])},
        "uang_dikembalikan": rupiah(r["refund"]), "bon_baru": rupiah(r["bon"]["baru"]),
        "terlaris": [f"{x['barang']}: {angka(x['jumlah'])} {x['satuan']}, {rupiah(x['nilai'])}"
                     for x in conn.execute(TERLARIS, (a.dari, a.sampai))],
        "jualan_yang_lepas": lepas.split("\n", 1)[1] if lepas else "tidak ada",
        "catatan": "Yang dihitung hanya pesanan yang sudah selesai. Untung tidak bisa dihitung karena harga beli tidak dicatat."}


def daftar_bon(conn, k: Konteks, a: DaftarBon) -> dict:
    """Nama dan nomor orangnya ditempel kode, jadi tidak dikirim ke layanan AI."""
    baris = conn.execute(
        "SELECT c.nama, c.nomor_wa, sum(d.sisa)::bigint AS sisa, min(d.jatuh_tempo) AS tempo, min(d.jatuh_tempo) - current_date AS hari "
        "FROM debts d JOIN orders o ON o.id=d.order_id JOIN customers c ON c.id=d.customer_id WHERE d.sisa > 0 AND o.status <> 'batal' "
        "AND position(lower(%s) IN lower(coalesce(c.nama,''))) > 0 GROUP BY c.id ORDER BY tempo, c.id", (a.nama or "",)).fetchall()
    if not baris:
        return {"orang": 0, "pesan": "Tidak ada bon yang belum lunas" + (" atas nama itu." if a.nama else ".")}

    def tempo(b):
        return f"lewat {-b['hari']} hari" if b["hari"] < 0 else "jatuh tempo hari ini" if b["hari"] == 0 else f"jatuh tempo {b['tempo']:%d-%m-%Y}"
    lebih = f"\nDan {len(baris) - MAKS_BON} orang lagi, lihat di dashboard." if len(baris) > MAKS_BON else ""
    k.tempel["bon"] = "\n".join(f"- {b['nama'] or '+' + b['nomor_wa']}: {rupiah(b['sisa'])}, {tempo(b)}" for b in baris[:MAKS_BON]) + lebih
    return {"orang": len(baris), "total": rupiah(sum(b["sisa"] for b in baris)),
            "sudah_lewat_jatuh_tempo": sum(b["hari"] < 0 for b in baris),
            "pesan": "Daftar orangnya ditempel otomatis, jadi cukup sebutkan jumlah orang dan totalnya."}


def cek_tugas(conn, k: Konteks, a: CekTugas) -> dict:
    return {n: v for n, v in laporan.ringkasan(conn).items() if v} or {"pesan": "Tidak ada yang menunggu dikerjakan."}


TOOLS = {"cari_barang": (cari_barang, CariBarang), "usulkan_stok_masuk": (usulkan_stok_masuk, UsulkanStokMasuk),
         "putuskan_stok_masuk": (putuskan_stok_masuk, PutuskanStokMasuk), "laporan_toko": (laporan_toko, LaporanToko),
         "daftar_bon": (daftar_bon, DaftarBon), "cek_tugas": (cek_tugas, CekTugas)}


# --- Percakapan ---

def _siapkan(k: Konteks, chat_id: int) -> tuple[list[dict], list, list[str]]:
    with transaksi() as conn:
        riwayat = conn.execute(
            "SELECT arah, isi FROM chat_owner WHERE (id <= %s OR arah='keluar') AND jenis='teks' AND created_at > %s - interval '24 hours' "
            "ORDER BY id = %s DESC, id DESC LIMIT %s", (chat_id, k.waktu_pesan, chat_id, MAKS_RIWAYAT)).fetchall()[::-1]
        usulan = _isi_usulan(conn, _menunggu(conn))
        terakhir = conn.execute("SELECT * FROM usulan_stok WHERE status='dicatat' AND diputuskan_pada > now() - interval '24 hours' "
                                "ORDER BY id DESC LIMIT 1").fetchone()
        tercatat = _isi_usulan(conn, terakhir)
    k.dikenal |= {x["product_id"] for x in usulan}
    kini = datetime.now(ZONA)
    keadaan = [f"Sekarang hari {prompt.HARI[kini.weekday()]}, {kini:%d-%m-%Y} pukul {kini:%H.%M} WIB. Pesan pemilik ada tepat setelah ini."]
    if arti := prompt.arti_angka(k.pesan):
        keadaan.append(f"Arti bilangan di pesan itu: {arti}.")
    if usulan:
        keadaan.append("Barang masuk yang menunggu jawaban pemilik: " + json.dumps(usulan, ensure_ascii=False))
    if tercatat:
        keadaan.append(f"Barang masuk terakhir yang SUDAH dicatat, pukul {terakhir['diputuskan_pada'].astimezone(ZONA):%H.%M}: " +
                       json.dumps(tercatat, ensure_ascii=False))
    alamat = notifikasi.alamat_dashboard()
    pesan = [{"role": "system", "content": SISTEM.format(nama_toko=aturan_toko()["nama_toko"], alamat=f" ({alamat}/admin)" if alamat else "")}]
    pesan += [{"role": "user" if r["arah"] == "masuk" else "assistant", "content": penjaga.samarkan(r["isi"])[:2000]} for r in riwayat]
    pesan.insert(len(pesan) - 1, {"role": "system", "content": "\n\n".join(keadaan)})
    return pesan, [r["isi"] for r in riwayat], []  # angka tulisan pemilik sendiri boleh dikutip


def balas(m: dict) -> None:
    k = Konteks(m["isi"], m["created_at"])
    try:
        pesan, sumber, dari = _siapkan(k, m["id"])
        teks = loop.rapikan(loop.putar(k, pesan, sumber, dari, TOOLS, tools.definisi(daftar=TOOLS)))
    except Exception:
        log.exception("Agen gagal untuk chat owner %s", m["id"])
        teks = "" if k.tempel else MAAF  # yang sudah disiapkan atau dicatat tetap harus sampai ke owner
    with transaksi() as conn:
        kirim(conn, "\n\n".join(x for x in (teks, *k.tempel.values()) if x), ("usulan_stok", k.usulan) if "usulan" in k.tempel else None)


def kirim(conn, teks: str, ref=None) -> None:
    conn.execute("INSERT INTO chat_owner (arah, isi) VALUES ('keluar',%s)", (teks,))
    notifikasi.ke_admin(conn, "balasan_owner", notifikasi.format_wa(teks), ref=ref)


# --- Antrean ---

def simpan(isi: str, jenis: str = "teks", inboxid: str | None = None) -> bool:
    """False berarti webhook kiriman ulang."""
    with transaksi() as conn:
        return conn.execute("INSERT INTO chat_owner (inboxid, arah, isi, jenis, status_proses) VALUES (%s,'masuk',%s,%s,'menunggu') "
                            "ON CONFLICT (inboxid) DO NOTHING RETURNING id",
                            (inboxid, isi.replace("\0", "")[:2000], jenis)).fetchone() is not None


def _ada_antrean() -> bool:
    with transaksi() as conn:
        return conn.execute("SELECT 1 FROM chat_owner WHERE status_proses='menunggu' LIMIT 1").fetchone() is not None


def _tangani(m: dict) -> None:
    batas = aturan_toko()["owner"]["pesan_sehari"]
    with transaksi() as conn:
        if m["jenis"] != "teks" or not m["isi"].strip():
            return kirim(conn, BUKAN_TEKS.get(m["jenis"], BUKAN_TEKS["lain"]))
        n = conn.execute("SELECT count(*) n FROM chat_owner WHERE arah='masuk' AND created_at >= current_date AND id <= %s", (m["id"],)).fetchone()["n"]
        if n > batas:
            return kirim(conn, "Chat hari ini sudah banyak sekali. Lanjut lewat dashboard dulu ya, besok bisa di sini lagi.") if n == batas + 1 else None
    balas(m)


def proses(tunggu: bool = False) -> None:
    """Satu per satu dan berurutan, jadi YA selalu dibaca setelah rinciannya terkirim."""
    while _ada_antrean():
        if not _kunci.acquire(blocking=tunggu):
            return
        try:
            while True:
                with transaksi() as conn:
                    m = conn.execute("UPDATE chat_owner SET status_proses='diproses', percobaan=percobaan+1 WHERE id=(SELECT min(id) "
                                     "FROM chat_owner WHERE status_proses='menunggu') RETURNING *").fetchone()
                if not m:
                    break
                status = "selesai"
                try:
                    _tangani(m)
                except Exception:
                    log.exception("Gagal memproses chat owner %s", m["id"])
                    status = "gagal"
                    with transaksi() as conn:
                        kirim(conn, MAAF)
                with transaksi() as conn:
                    conn.execute("UPDATE chat_owner SET status_proses=%s WHERE id=%s", (status, m["id"]))
        finally:
            _kunci.release()


def pulihkan() -> bool:
    """Pesan yang tertinggal karena server mati diulang sekali. Mencatat stok dua kali tidak mungkin, karena usulannya sudah diputuskan."""
    if not _kunci.acquire(blocking=False):
        return False
    try:
        with transaksi() as conn:
            conn.execute("UPDATE chat_owner SET status_proses=CASE WHEN percobaan >= 2 THEN 'gagal' ELSE 'menunggu' END "
                         "WHERE status_proses='diproses'")
    finally:
        _kunci.release()
    return _ada_antrean()
