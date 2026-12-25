"""Pesan masuk dari customer: simpan (sekali saja), lalu proses berurutan per nomor."""
import logging
import re
import threading
from collections import defaultdict
from dataclasses import dataclass

import httpx

from app.agent import loop
from app.berkas import simpan_foto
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
_kunci: dict[int, threading.Lock] = defaultdict(threading.Lock)  # per customer, berlaku dalam satu proses


@dataclass
class PesanMasuk:
    nomor: str
    isi: str
    jenis: str = "teks"            # teks | foto | suara | lain
    lampiran: str | None = None    # URL penyedia, atau path di uploads/ untuk simulasi
    inboxid: str | None = None


def simpan(p: PesanMasuk) -> tuple[int, bool]:
    """Mengembalikan (customer_id, baru). baru=False berarti webhook kiriman ulang."""
    with transaksi() as conn:
        conn.execute("INSERT INTO customers (nomor_wa) VALUES (%s) ON CONFLICT DO NOTHING", (p.nomor,))
        cid = conn.execute("SELECT id FROM customers WHERE nomor_wa=%s", (p.nomor,)).fetchone()["id"]
        r = conn.execute("INSERT INTO chat_messages (customer_id, inboxid, arah, isi, jenis, lampiran, status_proses) "
                         "VALUES (%s,%s,'masuk',%s,%s,%s,'menunggu') ON CONFLICT (inboxid) DO NOTHING RETURNING id",
                         (cid, p.inboxid, p.isi.replace("\0", "")[:MAKS_KARAKTER], p.jenis, p.lampiran)).fetchone()
        return cid, r is not None


def _berikutnya(customer_id: int, klaim: bool) -> dict | None:
    with transaksi() as conn:
        m = conn.execute("SELECT * FROM chat_messages WHERE customer_id=%s AND status_proses='menunggu' "
                         "ORDER BY id LIMIT 1", (customer_id,)).fetchone()
        if m and klaim:
            conn.execute("UPDATE chat_messages SET status_proses='diproses', percobaan=percobaan+1 WHERE id=%s", (m["id"],))
        return m


def proses(customer_id: int, tunggu: bool = False) -> None:
    """Habiskan pesan customer ini satu per satu. Kalau thread lain sedang mengerjakannya, biarkan dia
    yang meneruskan; pemeriksaan ulang setelah kunci dilepas mencegah ada pesan yang tertinggal."""
    kunci = _kunci[customer_id]
    while _berikutnya(customer_id, klaim=False):
        if not kunci.acquire(blocking=tunggu):
            return
        try:
            while m := _berikutnya(customer_id, klaim=True):
                status = "selesai"
                try:
                    _tangani(m)
                except Exception:
                    log.exception("Gagal memproses chat %s", m["id"])
                    status = "gagal"
                    with transaksi() as conn:
                        _minta_maaf(conn, m)
                with transaksi() as conn:
                    conn.execute("UPDATE chat_messages SET status_proses=%s WHERE id=%s", (status, m["id"]))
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


def _tangani(m: dict) -> None:
    cid = m["customer_id"]
    with transaksi() as conn:
        n = conn.execute("SELECT count(*) n FROM chat_messages WHERE customer_id=%s AND arah='masuk' AND id <= %s "
                         "AND created_at > %s - interval '1 minute'", (cid, m["id"], m["created_at"])).fetchone()["n"]
    if n > MAKS_PER_MENIT:
        if n == MAKS_PER_MENIT + 1:  # cukup sekali, supaya tidak ikut membanjiri
            _balas(cid, "Pesannya terlalu cepat. Mohon tunggu sebentar lalu kirim lagi.")
        return
    if m["jenis"] == "foto":
        return _foto(m)
    if m["jenis"] == "suara":
        return _balas(cid, "Maaf, kami belum bisa memproses pesan suara. Mohon ketik pesannya ya.")
    if m["jenis"] == "lain" and not m["lampiran"]:
        return _tanpa_file(cid)
    if m["jenis"] == "lain":
        with transaksi() as conn:
            notifikasi.ke_admin(conn, "diteruskan", f"Customer mengirim lampiran. Keterangan: {m['isi'] or '-'}", cid,
                                lampiran=m["lampiran"])
            return loop.kirim_balasan(conn, cid, "Lampiran sudah kami teruskan ke admin.")
    if not m["isi"].strip():
        return _balas(cid, "Maaf, pesannya tidak terbaca. Mohon kirim dalam bentuk teks ya.")
    if minta := re.fullmatch(r"\s*nota(?:\s*#?\s*(\d{1,15}))?\s*", m["isi"], re.I):
        return _nota(cid, minta[1])
    loop.balas(cid, m)


def _tanpa_file(cid: int) -> None:
    """Penyedia tidak menyertakan filenya. Status order tidak diubah karena isinya belum tentu bukti bayar."""
    with transaksi() as conn:
        order = [f"#{r['id']}" for r in conn.execute(
            "SELECT id FROM orders WHERE customer_id=%s AND metode_bayar='transfer' "
            "AND status IN ('menunggu_bayar','cek_bayar') ORDER BY id", (cid,))]
        info = f" Order yang menunggu bayar: {', '.join(order)}." if order else ""
        nomor = conn.execute("SELECT nomor_wa FROM customers WHERE id=%s", (cid,)).fetchone()["nomor_wa"]
        notifikasi.ke_admin(conn, "foto_customer", f"Customer {nomor} mengirim foto atau lampiran yang tidak bisa dibuka "
                            f"sistem. Lihat langsung di WhatsApp.{info}", cid)
        saran = " Kalau itu bukti transfer, unggah lewat link di pesan tagihan supaya langsung tercatat." \
            if order and link.aktif() else ""
        loop.kirim_balasan(conn, cid, "Kiriman Anda sudah masuk ke WhatsApp toko dan admin sudah kami kabari untuk "
                                      f"mengeceknya.{saran}")


def _nota(cid: int, nomor: str | None) -> None:
    with transaksi() as conn:
        o = conn.execute(
            "SELECT o.* FROM orders o LEFT JOIN payments p ON p.order_id=o.id WHERE o.customer_id=%s "
            "AND (%s::bigint IS NULL OR o.id=%s) AND (o.status='selesai' OR p.status='lunas') ORDER BY o.id DESC LIMIT 1",
            (cid, nomor, nomor)).fetchone()
        loop.kirim_balasan(conn, cid, nota.nota(conn, o) if o else
                           "Nota tersedia setelah pesanan lunas atau selesai. Kami belum menemukan pesanan itu.")


def _foto_gagal(m: dict) -> None:
    with transaksi() as conn:
        notifikasi.ke_admin(conn, "foto_customer", "Customer mengirim foto tetapi gagal diunduh. "
                            f"Cek langsung di WhatsApp. Keterangan: {m['isi'] or '-'}", m["customer_id"])
        loop.kirim_balasan(conn, m["customer_id"], "Maaf, fotonya belum bisa kami buka. Mohon kirim ulang (JPG/PNG, "
                                                   "maksimal 5 MB). Admin juga sudah kami kabari.")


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
        loop.kirim_balasan(conn, cid, "Foto sudah kami terima dan sedang dicek admin. Hasilnya akan kami kabari di sini.")
