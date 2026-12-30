"""Loop tool calling: LLM meminta tool, kode menjalankan dan mencatat, hasilnya dikembalikan, ulangi."""
import json
import logging
import re
import time
from datetime import datetime

from pydantic import ValidationError

from app import ai, info_toko
from app.agent import penjaga, prompt, rencana, tools
from app.config import ZONA
from app.db import transaksi
from app.format import rupiah
from app.galat import Galat
from app.orders import nota, service
from app.penyelamat import lepas, permintaan
from app.whatsapp import notifikasi

log = logging.getLogger("pandai.agen")
MAKS_LANGKAH = 6
MAKS_LANGKAH_RENCANA = 12
MAKS_DETIK = 90
MAKS_RIWAYAT = 12
MAKS_PESAN_TOKO = 6
MAAF = "Maaf Kak, sedang ada gangguan di sini. Pesannya sudah diteruskan ke admin."
BELUM_PASTI = "Maaf Kak, harganya belum bisa dipastikan. Pertanyaannya sudah diteruskan ke admin."
INFO_AI = ("Chat ini dibalas asisten AI toko, yang memakai layanan AI dari luar. Jangan kirim password, PIN, atau kode OTP "
           "di sini ya.")

# LLM suka memakai tanda pisah panjang, yang tidak pernah diketik orang di WhatsApp. Rentang angka "10 – 12" dibiarkan.
_STRIP = re.compile(r"(?<![\d\s])[ \t]*—[ \t]*|(?<![\d\s])[ \t]+–[ \t]+|[ \t]+[—–][ \t]+(?!\d)")


class AngkaTidakPasti(RuntimeError):
    """LLM dua kali menulis nominal yang tidak berasal dari sistem."""


def _pesan_toko(conn, k: tools.Konteks) -> list[str]:
    """Jawaban admin dan kabar sistem yang sudah dikirim ke customer. Keduanya tidak ada di chat_messages, jadi tanpa ini
    AI bisa membantah apa yang baru dijanjikan admin."""
    baris = conn.execute(
        "SELECT n.jenis, n.isi, n.created_at FROM notifications n JOIN customers c ON c.id=n.customer_id AND n.tujuan=c.nomor_wa "
        "WHERE n.customer_id=%s AND n.jenis <> 'balasan_ai' AND n.status_kirim <> 'gagal' "
        "AND n.created_at > %s - interval '3 days' ORDER BY n.id DESC LIMIT %s",
        (k.customer_id, k.waktu_pesan, MAKS_PESAN_TOKO)).fetchall()[::-1]
    hasil = []
    for b in baris:
        isi = re.sub(r"https?://\S+", "[link]", b["isi"].removesuffix(notifikasi.footer()))  # link bukti bayar itu rahasia
        dari = "admin" if b["jenis"] == "balasan_admin" else "sistem"
        hasil.append(f"- {b['created_at'].astimezone(ZONA):%d-%m %H.%M} dari {dari}: {penjaga.samarkan(isi)[:500]}")
    return hasil


def _product_id(x) -> set[int]:
    """Semua product_id di dalam hasil tool, sedalam apa pun."""
    if isinstance(x, dict):
        return set().union({x["product_id"]} if isinstance(x.get("product_id"), int) else set(), *map(_product_id, x.values()))
    return set().union(*map(_product_id, x)) if isinstance(x, list) else set()


def _jalankan(k, nama: str, argumen: str, daftar: dict) -> dict:
    mulai = time.monotonic()
    args = {"mentah": argumen[:2000]}
    k.langkah_id = []
    try:
        if nama not in daftar:
            raise Galat("tool_tidak_ada", f"Tool {nama} tidak tersedia.")
        fungsi, skema = daftar[nama]
        a = skema.model_validate_json(argumen or "{}")
        args = a.model_dump(mode="json")
        with transaksi() as conn:
            hasil = fungsi(conn, k, a)
    except ValidationError as e:
        hasil = {"error": "argumen_salah", "pesan": [f"{x['loc']}: {x['msg']}" for x in e.errors()][:5]}
    except Galat as e:
        hasil = {"error": e.kode, "pesan": e.pesan}
        k.langkah_id = []  # transaksinya batal
    except Exception:
        log.exception("Tool %s gagal", nama)
        hasil = {"error": "kesalahan_internal", "pesan": "Tool gagal. Teruskan ke admin."}
        k.langkah_id = []
    hasil = json.loads(json.dumps(hasil, default=str))
    with transaksi() as conn:  # transaksi sendiri, supaya kegagalan pun tetap tercatat
        catatan = conn.execute(
            "INSERT INTO agent_logs (customer_id, tool, argumen, hasil, durasi) VALUES (%s,%s,%s,%s,%s) RETURNING id",
            (k.customer_id, nama[:100], json.dumps(args), json.dumps(hasil), int((time.monotonic() - mulai) * 1000))).fetchone()
        if k.langkah_id:
            conn.execute("UPDATE rencana_langkah SET agent_log_id=%s WHERE id = ANY(%s)", (catatan["id"], k.langkah_id))
    return hasil


def _siapkan_pesan(k: tools.Konteks, chat_id: int) -> tuple[list[dict], list, list[str]]:
    """Pesan untuk LLM, sumber angka yang boleh disebut, dan tulisan customer."""
    with transaksi() as conn:
        riwayat = conn.execute(
            # Balasan untuk pesan sebelumnya bisa bernomor lebih besar kalau dua pesan datang berdekatan.
            "SELECT id, arah, isi FROM chat_messages WHERE customer_id=%s AND (id <= %s OR arah='keluar') AND jenis='teks' "
            "AND id <> ALL(%s::bigint[]) "  # pesan beruntun sudah termasuk di dalam k.pesan
            "AND created_at > %s - interval '24 hours' "  # 24 jam dari waktu pesannya, bukan sekarang
            "ORDER BY id = %s DESC, id DESC LIMIT %s",
            (k.customer_id, chat_id, k.digabung, k.waktu_pesan, chat_id, MAKS_RIWAYAT)).fetchall()[::-1]
        for r in riwayat:
            if r["id"] == chat_id:
                r["isi"] = k.pesan
        draf = tools.isi_draf(conn, tools.draf_menunggu(conn, k.customer_id, k.waktu_pesan))
        pesan_toko = _pesan_toko(conn, k)
        batal = tools.batal_menunggu(conn, k.customer_id, k.waktu_pesan)
        r = rencana.aktif(conn, k.customer_id)
        keadaan = rencana.ringkas(conn, r) if r else None
        dibahas = tools.baru_dibahas(conn, k.customer_id, k.waktu_pesan)
        ditunggu = permintaan.ditunggu(conn, k.customer_id)
        ditanya = lepas.ditanyakan(conn, k.customer_id, k.waktu_pesan)
        tanpa_alasan = lepas.tanpa_alasan(conn, k.customer_id)
        info = info_toko.untuk_ai(conn)
    k.rencana = bool(keadaan)
    k.tembok = k.rencana or tools.soal_tembok([r["isi"] for r in riwayat if r["arah"] == "masuk"])
    pesan = [{"role": "system", "content": prompt.sistem(k.tembok, info)}]
    pesan += [{"role": "user" if r["arah"] == "masuk" else "assistant", "content": penjaga.samarkan(r["isi"])[:2000]}
              for r in riwayat]
    k.dikenal |= _product_id(draf) | _product_id(dibahas) | _product_id(ditunggu)
    pesan.insert(max(len(pesan) - 1, 1), {"role": "system", "content": prompt.keadaan(
        datetime.now(ZONA), draf, batal, keadaan, pesan_toko, dibahas, k.pesan, ditunggu, ditanya, tanpa_alasan)})
    # Info toko ikut jadi sumber angka, karena admin bisa menulis nominal di sana (misalnya syarat gratis ongkir).
    sumber = [info, *pesan_toko, *draf, *dibahas] + [r["isi"] for r in riwayat if r["arah"] == "keluar"] + ([keadaan] if keadaan else [])
    return pesan, sumber, [r["isi"] for r in riwayat if r["arah"] == "masuk"]


def rapikan(teks: str) -> str:
    return _STRIP.sub(", ", teks)


def putar(k, pesan: list[dict], sumber_angka: list, dari_customer: list[str], daftar: dict, definisi: list[dict]) -> str:
    """Tanya LLM dan jalankan tool yang dimintanya sampai ada balasan. Dipakai chat customer dan chat owner."""
    batas, sudah_ditegur, putaran = time.monotonic() + MAKS_DETIK, False, 0
    while putaran < (MAKS_LANGKAH_RENCANA if k.rencana else MAKS_LANGKAH):
        putaran += 1
        if time.monotonic() > batas:
            raise TimeoutError("Agen terlalu lama")
        r = ai.chat(pesan, definisi)
        if r["tool_calls"]:
            # Tulisan di samping pemanggilan tool tidak pernah sampai ke customer. Kalau disimpan, LLM mengira sudah
            # menyampaikannya lalu balasan akhirnya kehilangan isi, misalnya harga tokonya.
            pesan.append({"role": "assistant", "content": None, "tool_calls": [
                {"id": t["id"], "type": "function", "function": {"name": t["nama"], "arguments": t["argumen"]}}
                for t in r["tool_calls"]]})
            dilihat = set()
            for t in r["tool_calls"]:
                hasil = _jalankan(k, t["nama"], t["argumen"], daftar)
                dilihat |= _product_id(hasil)
                sumber_angka.append(hasil)
                pesan.append({"role": "tool", "tool_call_id": t["id"], "content": json.dumps(hasil, ensure_ascii=False)})
            k.dikenal |= dilihat  # baru berlaku di putaran berikutnya, setelah LLM benar-benar membaca hasilnya
            continue
        if not r["isi"].strip():
            raise RuntimeError("LLM memberi balasan kosong")
        karangan = penjaga.harga_karangan(r["isi"], sumber_angka)
        karangan -= penjaga.angka_customer(r["isi"], karangan, dari_customer)
        kosong = penjaga.harga_kosong(r["isi"])
        if not karangan and not (kosong and not sudah_ditegur):
            return r["isi"].strip()
        if sudah_ditegur:
            raise AngkaTidakPasti(f"LLM tetap menulis nominal tanpa sumber: {karangan}")
        sudah_ditegur = True
        salah = (f"memuat nominal yang bukan dari sistem: {', '.join(map(rupiah, sorted(karangan)))}" if karangan
                 else 'menulis "Rp" tanpa angka')
        # Sebagai pesan user, bukan system: sebagian penyedia memindahkan pesan system ke awal, sehingga LLM melihat
        # percakapan yang berakhir di balasannya sendiri dan menjawab "pesannya kosong".
        pesan += [{"role": "assistant", "content": r["isi"]}, {"role": "user", "content":
                  f"[Pemeriksaan otomatis dari sistem toko, bukan tulisan customer] Balasan di atas BELUM dikirim karena {salah}. "
                  "Kalau angkanya memang perlu, hitung dengan tool (bandingkan_biaya untuk selisih). Kalau tidak bisa, hapus "
                  "angka itu saja dan pertahankan isi lainnya. Tulis ulang balasan lengkapnya langsung untuk customer, tanpa "
                  f"membahas pemeriksaan ini. Pesan customer yang dijawab: {penjaga.samarkan(k.pesan)[:1000]}"}]
    raise RuntimeError("Batas langkah tool tercapai")


def balas(customer_id: int, chat: dict) -> None:
    """Proses satu pesan teks, atau beberapa yang beruntun, sampai balasannya masuk antrean kirim."""
    k = tools.Konteks(customer_id, chat["isi"], chat["created_at"], chat.get("digabung") or [])
    try:
        teks = rapikan(putar(k, *_siapkan_pesan(k, chat["id"]), tools.TOOLS, tools.definisi(k.tembok)))
    except Exception as e:
        log.exception("Agen gagal untuk chat %s", chat["id"])
        teks = BELUM_PASTI if isinstance(e, AngkaTidakPasti) else MAAF
        if k.draf_baru:  # drafnya sudah jadi, jadi jangan bilang ada kendala lalu mengirim ringkasannya
            teks = "Pesanannya sudah siap, Kak. Tolong dicek dulu ya."
        if k.dikonfirmasi:  # AI gagal setelah ordernya masuk; customer harus tahu supaya tidak memesan dua kali
            teks += f" Pesanan #{k.dikonfirmasi} sudah masuk dan menunggu persetujuan admin, jadi tidak perlu pesan ulang."
        if k.dibatalkan:
            teks += f" Pesanan #{k.dibatalkan} sudah dibatalkan."
        with transaksi() as conn:
            tools.teruskan_ke_admin(conn, k, tools.TeruskanKeAdmin(alasan="Asisten AI sedang gagal menjawab."))
    _tepati_janji(k, teks)
    if k.catatan_estimasi and k.catatan_estimasi not in teks:
        teks += f"\n\n{k.catatan_estimasi}"
    with transaksi() as conn:
        if k.draf_baru:  # ringkasan ditulis kode, jadi angka yang disetujui customer pasti sama dengan database
            o = conn.execute("SELECT * FROM orders WHERE id=%s", (k.draf_baru,)).fetchone()
            teks += "\n\n" + nota.ringkasan(conn, o)
        if k.tanya_batal:  # pertanyaannya juga ditulis kode, supaya pasti terkirim dan nomornya benar
            teks += f"\n\nJadi pesanan #{k.tanya_batal} dibatalkan? Kalau iya, balas BATAL #{k.tanya_batal}."
        kirim_balasan(conn, customer_id, teks, ("order", k.draf_baru) if k.draf_baru else None)
        if k.draf_baru:
            service._tandai_ringkasan(conn, k.draf_baru)
        if k.tanya_batal:
            conn.execute("UPDATE orders SET tanya_batal_pada=now() WHERE id=%s", (k.tanya_batal,))


def _tepati_janji(k: tools.Konteks, teks: str) -> None:
    """Balasan yang menyatakan pertanyaannya diteruskan ke admin harus benar. Kalau LLM lupa memanggil tool-nya, sistem yang
    meneruskan, jadi customer tidak menunggu jawaban yang tidak pernah diminta."""
    if k.diteruskan or k.dikonfirmasi or not (janji := penjaga.mengaku_meneruskan(teks)):
        return
    kalimat, lampau = janji
    if not lampau and re.search(r"\b(?:SETUJU|BATAL)\b", teks):  # "Balas SETUJU, langsung saya teruskan ke admin"
        return
    with transaksi() as conn:
        if lampau and conn.execute("SELECT 1 FROM notifications WHERE customer_id=%s AND jenis IN ('diteruskan','order_baru') "
                                   "AND created_at > now() - interval '24 hours' LIMIT 1", (k.customer_id,)).fetchone():
            return  # yang dimaksud memang sudah diteruskan di pesan sebelumnya
        tools.teruskan_ke_admin(conn, k, tools.TeruskanKeAdmin(alasan=f"Asisten menjawab: {kalimat}"[:500]))


def kirim_balasan(conn, customer_id: int, teks: str, ref=None) -> None:
    # Sekali saja per customer. Dicek dari isinya, jadi customer lama yang belum pernah diberi tahu ikut mendapatkannya.
    if not conn.execute("SELECT 1 FROM chat_messages WHERE customer_id=%s AND arah='keluar' AND position(%s IN isi) > 0 LIMIT 1",
                        (customer_id, INFO_AI)).fetchone():
        teks += f"\n\n{INFO_AI}"
    conn.execute("INSERT INTO chat_messages (customer_id, arah, isi) VALUES (%s,'keluar',%s)", (customer_id, teks))
    notifikasi.ke_customer(conn, customer_id, "balasan_ai", teks, ref)
