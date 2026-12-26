"""Loop tool calling: LLM meminta tool, kode menjalankan dan mencatat, hasilnya dikembalikan, ulangi."""
import json
import logging
import time

from pydantic import ValidationError

from app import ai, info_toko
from app.agent import penjaga, prompt, rencana, tools
from app.db import transaksi
from app.format import rupiah
from app.galat import Galat
from app.orders import nota, service
from app.whatsapp import notifikasi

log = logging.getLogger("pandai.agen")
MAKS_LANGKAH = 6
MAKS_LANGKAH_RENCANA = 12
MAKS_DETIK = 90
MAKS_RIWAYAT = 12
MAAF = "Maaf, sistem kami sedang ada kendala. Pesan Anda sudah diteruskan ke admin."
INFO_AI = ("Info: chat ini dijawab asisten AI dan diproses layanan AI pihak ketiga. Mohon jangan mengirim password, PIN, "
           "atau kode OTP.")


def _jalankan(k: tools.Konteks, nama: str, argumen: str) -> dict:
    mulai = time.monotonic()
    args = {"mentah": argumen[:2000]}
    k.langkah_id = []
    try:
        if nama not in tools.TOOLS:
            raise Galat("tool_tidak_ada", f"Tool {nama} tidak tersedia.")
        fungsi, skema = tools.TOOLS[nama]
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


def _siapkan_pesan(k: tools.Konteks, chat_id: int) -> tuple[list[dict], list]:
    with transaksi() as conn:
        riwayat = conn.execute(
            # Balasan untuk pesan sebelumnya bisa bernomor lebih besar kalau dua pesan datang berdekatan.
            "SELECT arah, isi FROM chat_messages WHERE customer_id=%s AND (id <= %s OR arah='keluar') AND jenis='teks' "
            "AND created_at > %s - interval '24 hours' "  # 24 jam dari waktu pesannya, bukan sekarang
            "ORDER BY id = %s DESC, id DESC LIMIT %s",
            (k.customer_id, chat_id, k.waktu_pesan, chat_id, MAKS_RIWAYAT)).fetchall()[::-1]
        draf = tools.draf_menunggu(conn, k.customer_id, k.waktu_pesan)
        batal = tools.batal_menunggu(conn, k.customer_id, k.waktu_pesan)
        r = rencana.aktif(conn, k.customer_id)
        keadaan = rencana.ringkas(conn, r) if r else None
        info = info_toko.untuk_ai(conn)
    k.rencana = bool(keadaan)
    k.tembok = k.rencana or tools.soal_tembok([r["isi"] for r in riwayat if r["arah"] == "masuk"])
    pesan = [{"role": "system", "content": prompt.sistem(k.tembok, info)}]
    pesan += [{"role": "user" if r["arah"] == "masuk" else "assistant", "content": penjaga.samarkan(r["isi"])[:2000]}
              for r in riwayat]
    if isi := prompt.keadaan(draf, batal, keadaan):
        pesan.insert(max(len(pesan) - 1, 1), {"role": "system", "content": isi})
    # Info toko ikut jadi sumber angka, karena admin bisa menulis nominal di sana (misalnya syarat gratis ongkir).
    return pesan, [info] + [r["isi"] for r in riwayat if r["arah"] == "keluar"] + ([keadaan] if keadaan else [])


def _tanya_llm(k: tools.Konteks, chat_id: int) -> str:
    pesan, sumber_angka = _siapkan_pesan(k, chat_id)
    batas, sudah_ditegur, putaran = time.monotonic() + MAKS_DETIK, False, 0
    while putaran < (MAKS_LANGKAH_RENCANA if k.rencana else MAKS_LANGKAH):
        putaran += 1
        if time.monotonic() > batas:
            raise TimeoutError("Agen terlalu lama")
        r = ai.chat(pesan, tools.definisi(k.tembok))
        if r["tool_calls"]:
            pesan.append({"role": "assistant", "content": r["isi"] or None, "tool_calls": [
                {"id": t["id"], "type": "function", "function": {"name": t["nama"], "arguments": t["argumen"]}}
                for t in r["tool_calls"]]})
            for t in r["tool_calls"]:
                hasil = _jalankan(k, t["nama"], t["argumen"])
                sumber_angka.append(hasil)
                pesan.append({"role": "tool", "tool_call_id": t["id"], "content": json.dumps(hasil, ensure_ascii=False)})
            continue
        if not r["isi"].strip():
            raise RuntimeError("LLM memberi balasan kosong")
        karangan = penjaga.harga_karangan(r["isi"], sumber_angka)
        if not karangan:
            return r["isi"].strip()
        if sudah_ditegur:
            raise RuntimeError(f"LLM tetap menulis nominal tanpa sumber: {karangan}")
        sudah_ditegur = True
        pesan += [{"role": "assistant", "content": r["isi"]}, {"role": "system", "content":
                  f"Balasan itu BELUM dikirim karena memuat nominal yang tidak ada di hasil tool: "
                  f"{', '.join(map(rupiah, karangan))}. Tulis ulang; pakai hanya angka dari tool."}]
    raise RuntimeError("Batas langkah tool tercapai")


def balas(customer_id: int, chat: dict) -> None:
    """Proses satu pesan teks sampai balasannya masuk antrean kirim."""
    k = tools.Konteks(customer_id, chat["isi"], chat["created_at"])
    try:
        teks = _tanya_llm(k, chat["id"])
    except Exception:
        log.exception("Agen gagal untuk chat %s", chat["id"])
        teks = MAAF
        if k.dikonfirmasi:  # AI gagal setelah ordernya masuk; customer harus tahu supaya tidak memesan dua kali
            teks += f" Order #{k.dikonfirmasi} sudah masuk dan menunggu persetujuan admin, jadi tidak perlu dipesan ulang."
        with transaksi() as conn:
            tools.teruskan_ke_admin(conn, k, tools.TeruskanKeAdmin(alasan="Asisten AI sedang gagal menjawab."))
    if k.catatan_estimasi and k.catatan_estimasi not in teks:
        teks += f"\n\n{k.catatan_estimasi}"
    with transaksi() as conn:
        if k.draf_baru:  # ringkasan ditulis kode, jadi angka yang disetujui customer pasti sama dengan database
            o = conn.execute("SELECT * FROM orders WHERE id=%s", (k.draf_baru,)).fetchone()
            teks += "\n\n" + nota.ringkasan(conn, o)
        if k.tanya_batal:  # pertanyaannya juga ditulis kode, supaya pasti terkirim dan nomornya benar
            teks += f"\n\nYakin membatalkan order #{k.tanya_batal}? Balas BATAL #{k.tanya_batal} untuk membatalkan."
        kirim_balasan(conn, customer_id, teks, ("order", k.draf_baru) if k.draf_baru else None)
        if k.draf_baru:
            service._tandai_ringkasan(conn, k.draf_baru)
        if k.tanya_batal:
            conn.execute("UPDATE orders SET tanya_batal_pada=now() WHERE id=%s", (k.tanya_batal,))


def kirim_balasan(conn, customer_id: int, teks: str, ref=None) -> None:
    # Sekali saja per customer. Dicek dari isinya, jadi customer lama yang belum pernah diberi tahu ikut mendapatkannya.
    if not conn.execute("SELECT 1 FROM chat_messages WHERE customer_id=%s AND arah='keluar' AND position(%s IN isi) > 0 LIMIT 1",
                        (customer_id, INFO_AI)).fetchone():
        teks += f"\n\n{INFO_AI}"
    conn.execute("INSERT INTO chat_messages (customer_id, arah, isi) VALUES (%s,'keluar',%s)", (customer_id, teks))
    notifikasi.ke_customer(conn, customer_id, "balasan_ai", teks, ref)
