"""Pemeriksaan oleh kode atas hal yang tidak boleh dipercayakan ke LLM."""
import json
import re
from decimal import Decimal

_INTI = {"ya", "iya", "yes", "ok", "oke", "okay", "okey", "setuju", "sip", "siap", "lanjut", "lanjutkan", "deal",
         "betul", "benar", "konfirmasi", "gas", "acc"}
_PELENGKAP = {"saya", "aku", "sudah", "udah", "kak", "pak", "bu", "bang", "mas", "mbak", "min", "admin", "order",
              "pesanan", "ordernya", "pesanannya", "nomor", "no", "ini", "itu", "dong", "aja", "saja", "deh", "banget",
              "terima", "kasih", "makasih", "tolong", "diproses", "proses"}


def menyetujui(pesan: str, order_id: int, banyak_draf: bool) -> bool:
    """True hanya kalau SELURUH pesan berupa persetujuan. 'ya tapi ganti 5 sak' atau 'jangan' = False."""
    if "?" in pesan:
        return False
    kata = re.findall(r"[a-z]+|\d+", pesan.lower())
    angka = {k for k in kata if k.isdigit()}
    if angka - {str(order_id)} or (banyak_draf and not angka):
        return False
    huruf = {k for k in kata if not k.isdigit()}
    return bool(huruf & _INTI) and huruf <= _INTI | _PELENGKAP


_BATAL = {"batal", "batalkan", "batalin", "dibatalkan", "cancel"}
_IYA = {"ya", "iya", "yes", "ok", "oke", "okay", "okey", "setuju", "betul", "benar", "yakin"}


def membatalkan(pesan: str, order_id: int, banyak: bool) -> bool:
    """True hanya kalau SELURUH pesan berupa pembatalan dan kata batalnya ditulis. 'ya' saja tidak cukup,
    karena bisa berarti menyetujui order."""
    if "?" in pesan:
        return False
    kata = re.findall(r"[a-z]+|\d+", pesan.lower())
    angka = {k for k in kata if k.isdigit()}
    if angka - {str(order_id)} or (banyak and not angka):
        return False
    huruf = {k for k in kata if not k.isdigit()}
    return bool(huruf & _BATAL) and huruf <= _BATAL | _IYA | _PELENGKAP


_UANG = re.compile(r"(rp\.?\s*)?(\d+(?:[.,]\d+)*)(?:\s*(ribu|rb|(?<=\d)k|juta|jt|rupiah)\b)?", re.I)
_SKALA = {"ribu": 1000, "rb": 1000, "k": 1000, "juta": 1_000_000, "jt": 1_000_000}


def _nominal(teks: str) -> set[int]:
    """Angka yang terbaca sebagai uang: berawalan Rp, berakhiran ribu/k/juta/rupiah, atau berpola 68.000."""
    hasil = set()
    for rp, a, skala in _UANG.findall(teks):
        ribuan = re.fullmatch(r"\d{1,3}(?:[.,]\d{3})+", a) is not None
        if not (rp or skala or ribuan):
            continue
        kali = _SKALA.get(skala.lower(), 1)
        # "68.000" berarti ribuan, tetapi "1.250 juta" memakai pecahan.
        a = re.sub(r"[.,]", "", a) if ribuan and kali == 1 else re.sub(r"[.,](?=.*[.,])", "", a).replace(",", ".")
        hasil.add(round(Decimal(a) * kali))
    return hasil


def harga_karangan(balasan: str, sumber: list) -> set[int]:
    """Nominal di balasan yang tidak ada di hasil tool atau pesan toko sebelumnya."""
    teks = json.dumps(sumber, ensure_ascii=False, default=str)
    dikenal = _nominal(teks) | {int(x) for x in re.findall(r"\d+", teks)}
    return _nominal(balasan) - dikenal


# Kalimat yang wajar mengutip angka dari customer: menolak atau meneruskan tawarannya, atau membicarakan uangnya.
_KUTIPAN = re.compile(r"\b(?:(?:belum|tidak|tdk|nggak|ngga|gak|ga) (?:bisa|dapat|boleh)|(?:di)?teruskan|meneruskan|"
                      r"tawaran|menawar|nawar|budget\w*|anggaran\w*|uang\w*|dana\w*)\b", re.I)


def angka_customer(balasan: str, karangan: set[int], dari_customer: list[str]) -> set[int]:
    """Bagian dari karangan yang ternyata angka tulisan customer sendiri dan hanya dikutip. "Belum bisa Rp60.000" boleh,
    "harganya jadi Rp60.000" tetap tidak, supaya customer tidak bisa mendikte harga."""
    calon = karangan & set().union(*(_nominal(t) for t in dari_customer))
    for kalimat in re.split(r"\n+|[.!?](?=\s|$)", balasan):
        if not _KUTIPAN.search(kalimat):
            calon -= _nominal(kalimat)
    return calon


def samarkan(teks: str) -> str:
    """Nomor panjang (rekening, HP, KTP) tidak perlu sampai ke LLM. Tanggal seperti 26-12-2026 14:00 dibiarkan."""
    tanggal = r"\d{1,2}-\d{1,2}-\d{4}\b|\d{4}-\d{2}-\d{2}\b"
    return re.sub(rf"(?<!\d)(?!{tanggal})\+?\d(?:[ -]?\d){{8,}}", "[nomor disamarkan]", teks)
