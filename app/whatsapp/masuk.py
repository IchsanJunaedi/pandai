"""Pesan masuk dari customer: simpan (sekali saja), lalu proses berurutan per nomor."""
import logging
import re
import threading
import time
from collections import defaultdict
from dataclasses import dataclass

import httpx

from app.agent import loop, penjaga
from app.berkas import simpan_foto
from app.config import ZONA, aturan_toko
from app.db import transaksi
from app.galat import Galat
from app.orders import nota
from app.payments import link
from app.payments import service as bayar
from app.whatsapp import notifikasi
from app.whatsapp.media import unduh

log = logging.getLogger("pandai.wa")
MAKS_PER_MENIT = 10
MAKS_KARAKTER = 2000
# Orang sering mengirim satu maksud dalam beberapa pesan pendek. AI menunggu sebentar lalu menjawab semuanya sekaligus:
# jawabannya lebih nyambung dan tokennya lebih hemat. 0 = tiap pesan dijawab sendiri.
JEDA_GABUNG_DETIK = 3
MAKS_TUNGGU_DETIK = 10
POLA_NOTA = re.compile(r"\s*nota(?:\s*#?\s*(\d{1,15}))?\s*", re.I)
PENUH = "Chat hari ini sudah banyak sekali, jadi berikutnya dibalas langsung oleh admin ya, Kak. Ditunggu sebentar."
_kunci: dict[int, threading.Lock] = defaultdict(threading.Lock)  # per customer, berlaku dalam satu proses


@dataclass
class PesanMasuk:
    nomor: str
    isi: str
    jenis: str = "teks"            # teks | foto | suara | lain
    lampiran: str | None = None    # URL penyedia, atau path di uploads/ untuk simulasi
    inboxid: str | None = None
    nama: str | None = None        # nama di WhatsApp; dipakai sampai admin menulis namanya sendiri
    dari_owner: bool = False       # dari ADMIN_WA; dijawab app/agent/owner.py, bukan sebagai customer


def simpan(p: PesanMasuk) -> tuple[int, bool]:
    """Mengembalikan (customer_id, baru). baru=False berarti webhook kiriman ulang."""
    with transaksi() as conn:
        conn.execute("INSERT INTO customers (nomor_wa) VALUES (%s) ON CONFLICT DO NOTHING", (p.nomor,))
        if nama := " ".join((p.nama or "").replace("\0", "").split())[:100]:
            conn.execute("UPDATE customers SET nama=%s WHERE nomor_wa=%s AND nama IS NULL", (nama, p.nomor))
        cid = conn.execute("SELECT id FROM customers WHERE nomor_wa=%s", (p.nomor,)).fetchone()["id"]
        r = conn.execute("INSERT INTO chat_messages (customer_id, inboxid, arah, isi, jenis, lampiran, status_proses) "
                         "VALUES (%s,%s,'masuk',%s,%s,%s,'menunggu') ON CONFLICT (inboxid) DO NOTHING RETURNING id",
                         (cid, p.inboxid, p.isi.replace("\0", "")[:MAKS_KARAKTER], p.jenis, p.lampiran)).fetchone()
        return cid, r is not None


def _bisa_digabung(m: dict) -> bool:
    """Setuju dan batal selalu berdiri sendiri, supaya persetujuan tidak pernah terbaca dari gabungan beberapa pesan."""
    return m["jenis"] == "teks" and bool(m["isi"].strip()) and not POLA_NOTA.fullmatch(m["isi"]) and not penjaga.keputusan(m["isi"])


def _antrean(conn, customer_id: int) -> list[dict]:
    """Pesan berikutnya beserta pesan beruntun yang bisa dijawab sekaligus."""
    semua = conn.execute("SELECT *, extract(epoch FROM now() - created_at)::float AS umur FROM chat_messages "
                         "WHERE customer_id=%s AND status_proses='menunggu' ORDER BY id LIMIT 20", (customer_id,)).fetchall()
    n = 1
    if JEDA_GABUNG_DETIK and semua and _bisa_digabung(semua[0]):
        while n < len(semua) and _bisa_digabung(semua[n]):
            n += 1
    return semua[:n]


def _ambil(customer_id: int, tunggu_lanjutan: bool) -> list[dict]:
    while True:
        with transaksi() as conn:
            grup = _antrean(conn, customer_id)
            sisa = JEDA_GABUNG_DETIK - grup[-1]["umur"] if grup and tunggu_lanjutan and _bisa_digabung(grup[-1]) else 0
            if sisa <= 0 or grup[0]["umur"] > MAKS_TUNGGU_DETIK:
                if grup:
                    conn.execute("UPDATE chat_messages SET status_proses='diproses', percobaan=percobaan+1 WHERE id = ANY(%s)",
                                 ([m["id"] for m in grup],))
                return grup
        time.sleep(min(sisa, JEDA_GABUNG_DETIK))


def _ada_antrean(customer_id: int) -> bool:
    with transaksi() as conn:
        return conn.execute("SELECT 1 FROM chat_messages WHERE customer_id=%s AND status_proses='menunggu' LIMIT 1",
                            (customer_id,)).fetchone() is not None


def proses(customer_id: int, tunggu: bool = False) -> None:
    """Habiskan pesan customer ini berurutan. Kalau thread lain sedang mengerjakannya, biarkan dia
    yang meneruskan; pemeriksaan ulang setelah kunci dilepas mencegah ada pesan yang tertinggal."""
    kunci = _kunci[customer_id]
    while _ada_antrean(customer_id):
        if not kunci.acquire(blocking=tunggu):
            return
        try:
            while grup := _ambil(customer_id, tunggu_lanjutan=not tunggu):
                m = grup[-1] | {"isi": "\n".join(x["isi"] for x in grup)[:MAKS_KARAKTER], "digabung": [x["id"] for x in grup[:-1]]}
                status = "selesai"
                try:
                    _tangani(m)
                except Exception:
                    log.exception("Gagal memproses chat %s", m["id"])
                    status = "gagal"
                    with transaksi() as conn:
                        _minta_maaf(conn, m)
                with transaksi() as conn:
                    conn.execute("UPDATE chat_messages SET status_proses=%s WHERE id = ANY(%s)", (status, [x["id"] for x in grup]))
        finally:
            kunci.release()


def _minta_maaf(conn, m: dict) -> None:
    loop.kirim_balasan(conn, m["customer_id"], loop.MAAF)
    notifikasi.ke_admin(conn, "diteruskan", f"Pesan customer gagal diproses: {m['isi'][:500]}", m["customer_id"],
                        lampiran=m["lampiran"])


def pulihkan() -> list[int]:
    """Customer yang pesannya tertinggal karena server mati atau database sempat putus. Dipanggil saat server menyala
    dan tiap menit. Pesan yang terputus di tengah jalan diulang sekali; kalau gagal lagi, admin dikabari."""
    with transaksi() as conn:
        calon = [r["customer_id"] for r in conn.execute(
            "SELECT DISTINCT customer_id FROM chat_messages WHERE status_proses IN ('menunggu','diproses')")]
    hasil = []
    for cid in calon:
        kunci = _kunci[cid]
        if not kunci.acquire(blocking=False):  # sedang dikerjakan, bukan tertinggal
            continue
        try:
            with transaksi() as conn:
                for m in conn.execute("UPDATE chat_messages SET status_proses='gagal' WHERE customer_id=%s "
                                      "AND status_proses='diproses' AND percobaan >= 2 RETURNING *", (cid,)).fetchall():
                    _minta_maaf(conn, m)
                conn.execute("UPDATE chat_messages SET status_proses='menunggu' WHERE customer_id=%s "
                             "AND status_proses='diproses'", (cid,))
        finally:
            kunci.release()
        hasil.append(cid)
    return hasil


def _balas(customer_id: int, teks: str) -> None:
    with transaksi() as conn:
        loop.kirim_balasan(conn, customer_id, teks)


def _kena_batas(cid: int) -> bool:
    """Batas pesan yang dijawab AI per hari. Customer dan admin diberi tahu sekali saja, supaya orang iseng tidak ikut
    membanjiri WhatsApp admin."""
    b = aturan_toko()["batas_ai"]
    with transaksi() as conn:
        # Satu nomor paling banyak dihitung sebanyak jatahnya, jadi satu orang tidak bisa menghabiskan jatah seluruh toko.
        n = conn.execute(
            "SELECT coalesce(sum(n) FILTER (WHERE customer_id=%s), 0)::int AS sendiri, coalesce(sum(least(n, %s)), 0)::int AS toko "
            "FROM (SELECT customer_id, count(*) n FROM chat_messages WHERE arah='masuk' AND jenis='teks' "
            "AND created_at >= date_trunc('day', now() AT TIME ZONE %s) AT TIME ZONE %s GROUP BY customer_id) x",
            (cid, b["per_nomor_sehari"], ZONA.key, ZONA.key)).fetchone()
        if n["sendiri"] <= b["per_nomor_sehari"] and n["toko"] <= b["seluruh_toko_sehari"]:
            return False
        if not conn.execute("SELECT 1 FROM chat_messages WHERE customer_id=%s AND arah='keluar' AND position(%s IN isi) > 0 "
                            "AND created_at >= date_trunc('day', now() AT TIME ZONE %s) AT TIME ZONE %s LIMIT 1",
                            (cid, PENUH, ZONA.key, ZONA.key)).fetchone():
            notifikasi.ke_admin(conn, "diteruskan", "Chat pelanggan ini hari ini sudah melewati batas, jadi asisten berhenti "
                                "menjawabnya sampai besok. Kalau memang pelanggan, balas langsung dari WhatsApp toko.", cid)
            loop.kirim_balasan(conn, cid, PENUH)
        return True


def _tangani(m: dict) -> None:
    cid = m["customer_id"]
    with transaksi() as conn:
        n = conn.execute("SELECT count(*) n FROM chat_messages WHERE customer_id=%s AND arah='masuk' AND id <= %s "
                         "AND created_at > %s - interval '1 minute'", (cid, m["id"], m["created_at"])).fetchone()["n"]
    if n > MAKS_PER_MENIT:
        if n - len(m["digabung"]) <= MAKS_PER_MENIT + 1:  # cukup sekali, supaya tidak ikut membanjiri
            _balas(cid, "Pesannya masuk terlalu cepat, Kak. Tunggu sebentar, lalu kirim lagi ya.")
        return
    if m["jenis"] == "foto":
        return _foto(m)
    if m["jenis"] == "suara":
        return _balas(cid, "Maaf Kak, pesan suara belum bisa didengarkan di sini. Tolong diketik saja ya.")
    if m["jenis"] == "lain" and not m["lampiran"]:
        return _tanpa_file(cid)
    if m["jenis"] == "lain":
        with transaksi() as conn:
            notifikasi.ke_admin(conn, "diteruskan", f"Customer mengirim lampiran. Keterangan: {m['isi'] or '-'}", cid,
                                lampiran=m["lampiran"])
            return loop.kirim_balasan(conn, cid, "Filenya sudah diteruskan ke admin, Kak.")
    if not m["isi"].strip():
        return _balas(cid, "Maaf Kak, pesannya tidak terbaca. Tolong diketik ulang ya.")
    if minta := POLA_NOTA.fullmatch(m["isi"]):
        return _nota(cid, minta[1])
    if _kena_batas(cid):
        return
    loop.balas(cid, m)


def _tanpa_file(cid: int) -> None:
    """Penyedia tidak menyertakan filenya. Status order tidak diubah karena isinya belum tentu bukti bayar."""
    with transaksi() as conn:
        order = [f"#{r['id']}" for r in conn.execute(
            "SELECT id FROM orders WHERE customer_id=%s AND metode_bayar='transfer' "
            "AND status IN ('menunggu_bayar','cek_bayar') ORDER BY id", (cid,))]
        info = f" Order yang menunggu bayar: {', '.join(order)}." if order else ""
        notifikasi.ke_admin(conn, "foto_customer", f"Customer mengirim foto atau lampiran yang tidak bisa dibuka "
                            f"sistem. Lihat langsung di WhatsApp.{info}", cid)
        saran = " Kalau itu bukti transfer, kirim lewat link di pesan tagihan ya, supaya langsung tercatat." \
            if order and link.aktif() else ""
        loop.kirim_balasan(conn, cid, "Kirimannya sudah masuk dan admin sudah dikabari untuk mengeceknya."
                                      f"{saran}")


def _nota(cid: int, nomor: str | None) -> None:
    with transaksi() as conn:
        o = conn.execute(
            "SELECT o.* FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.customer_id=%s "
            "AND (%s::bigint IS NULL OR o.id=%s) AND (o.status='selesai' OR p.status='lunas') ORDER BY o.id DESC LIMIT 1",
            (cid, nomor, nomor)).fetchone()
        loop.kirim_balasan(conn, cid, nota.nota(conn, o) if o else
                           "Notanya belum ada, Kak. Nota baru bisa dikirim setelah pesanannya lunas atau selesai.")


def _foto_gagal(m: dict) -> None:
    with transaksi() as conn:
        notifikasi.ke_admin(conn, "foto_customer", "Customer mengirim foto tetapi gagal diunduh. "
                            f"Cek langsung di WhatsApp. Keterangan: {m['isi'] or '-'}", m["customer_id"])
        loop.kirim_balasan(conn, m["customer_id"], "Maaf Kak, fotonya tidak bisa dibuka. Coba kirim ulang ya "
                                                   "(JPG atau PNG, paling besar 5 MB). Admin juga sudah dikabari.")


def _foto(m: dict) -> None:
    """Foto tidak pernah dinilai AI. Kalau jelas untuk satu order yang menunggu bayar, dilampirkan sebagai bukti;
    selain itu, termasuk kalau bukti order itu sedang dicek, diteruskan ke admin. Hasil keputusan admin dikirim ke customer oleh modul terkait."""
    cid, path = m["customer_id"], m["lampiran"]
    if path.lower().startswith("http"):  # dari penyedia: unduh dan periksa dulu; simulasi sudah berupa file lokal
        try:
            path = simpan_foto(unduh(path), "chat")
        except (Galat, httpx.HTTPError, OSError) as e:
            log.warning("Foto chat %s gagal diunduh: %s", m["id"], type(e).__name__)
            return _foto_gagal(m)
    with transaksi() as conn:
        # URL penyedia bisa kedaluwarsa; riwayat chat menunjuk ke file yang sudah disimpan.
        conn.execute("UPDATE chat_messages SET lampiran=%s WHERE id=%s", (path, m["id"]))
        calon = {r["id"]: r["status"] for r in conn.execute(
            "SELECT id, status FROM orders WHERE customer_id=%s AND metode_bayar='transfer' "
            "AND status IN ('menunggu_bayar','cek_bayar') ORDER BY id FOR UPDATE", (cid,))}
        disebut = [i for i in calon if str(i) in re.findall(r"\d+", m["isi"])]
        pilih = disebut if len(disebut) == 1 else list(calon)
        if len(pilih) == 1 and calon[pilih[0]] == "menunggu_bayar":
            bayar.terima_bukti(conn, pilih[0], path)
        else:
            if len(pilih) == 1:
                info = f" Bukti order #{pilih[0]} sedang dicek, jadi foto ini tidak menggantikannya."
            else:
                info = f" Order yang menunggu bayar: {', '.join(f'#{i}' for i in calon)}." if calon else ""
            notifikasi.ke_admin(conn, "foto_customer", f"Customer mengirim foto. Keterangan: {m['isi'] or '-'}.{info}",
                                cid, lampiran=path)
        loop.kirim_balasan(conn, cid, "Fotonya sudah masuk dan sedang dicek admin. Hasilnya nanti dikabari di sini.")
