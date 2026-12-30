"""Pemeriksaan oleh kode atas hal yang tidak boleh dipercayakan ke LLM."""
import json
import re
import unicodedata
from decimal import Decimal


def _rapat(kata: str) -> str:
    """Huruf berulang dirapatkan: "okeee" dan "siaap" sama dengan "oke" dan "siap"."""
    return re.sub(r"(.)\1+", r"\1", kata)


def _himpunan(teks: str) -> set[str]:
    return {_rapat(k) for k in teks.split()}


# Termasuk singkatan, bahasa Sunda, dan Jawa, karena begitu cara pelanggan menjawab. Kata yang bisa berarti lain ("btl":
# betul atau batal) sengaja tidak ada.
_INTI = _himpunan("ya iya iyah iye y yo yoi yup yap yes ok okeh oke okay okey oklah okelah setuju sip siap lanjut lanjutkan lanjutin deal "
                  "betul bener benar bnr cocok konfirmasi gas gaskeun acc "
                  "muhun mhn sumuhun enya heeh heueuh hooh leres mangga sok lanjutkeun teraskeun nggih njih inggih monggo")
_PELENGKAP = _himpunan(
    "terima terimakasih kasih makasih makasi mksh trims thanks thx tq nuhun nhn haturnuhun hatur htr suwun "
    "saya aku sudah udah sdh udh kak kakak pak bapak bu ibu bang abang mas mbak min admin order orderan pesanan ordernya pesanannya "
    "nomor nomer no ini itu dong aja saja deh lah banget tolong diproses proses jadi nih kok sama "
    "kang akang teh teteh aa neng mang abdi atuh mah nya wae we ieu eta tos pesenan pesananna orderna pisan")


def _mirip_setuju(kata: str) -> bool:
    """Salah ketik dari "setuju" atau "satuju": stuju, styju, setujuh, stju. "setau" (setahu) dan "tujuh" bukan."""
    if re.fullmatch(r"(?:s[aeiuy]*|e)t[aeiuy]*j[aeiuy]*h?", kata):
        return True
    a, b = kata, "setuju"
    while a and b and a[0] == b[0]:
        a, b = a[1:], b[1:]
    while a and b and a[-1] == b[-1]:
        a, b = a[:-1], b[:-1]
    return len(a) <= 1 and len(b) <= 1


def _pecah(pesan: str) -> tuple[set[str], set[str]]:
    """Kata (sudah dirapikan) dan angka di pesan."""
    polos = "".join(c for c in unicodedata.normalize("NFKD", pesan.lower()) if not unicodedata.combining(c))
    kata = re.findall(r"[a-z]+|\d+", polos)
    huruf = {_rapat(k) for k in kata if not k.isdigit()}
    return {"setuju" if _mirip_setuju(k) else k for k in huruf}, {k for k in kata if k.isdigit()}


def _seluruhnya(pesan: str, inti: set[str], tambahan: set[str], order_id: int | None, banyak: bool) -> bool:
    huruf, nomor = _pecah(pesan)
    if "?" in pesan or (order_id is not None and nomor - {str(order_id)}) or (banyak and not nomor):
        return False
    return bool(huruf & inti) and huruf <= inti | tambahan


def menyetujui(pesan: str, order_id: int, banyak_draf: bool, ditanya_jadi: bool = False) -> bool:
    """True hanya kalau SELURUH pesan berupa persetujuan. 'ya tapi ganti 5 sak' atau 'jangan' = False.
    ditanya_jadi: customer baru ditanya "masih mau dilanjut?", jadi jawaban "jadi kak" sudah cukup jelas."""
    return _seluruhnya(pesan, _INTI | ({"jadi", "jd", "janten"} if ditanya_jadi else set()), _PELENGKAP, order_id, banyak_draf)


_BATAL = _himpunan("batal batalkan batalin dibatalkan batalkn btalkan batl cancel batalkeun dibatalkeun")
_IYA = _INTI | {"yakin"}


def membatalkan(pesan: str, order_id: int, banyak: bool) -> bool:
    """True hanya kalau SELURUH pesan berupa pembatalan dan kata batalnya ditulis. 'ya' saja tidak cukup,
    karena bisa berarti menyetujui order."""
    return _seluruhnya(pesan, _BATAL, _IYA | _PELENGKAP, order_id, banyak)


_TIDAK = r"(?:g|ga|gak|gk|ngga|nggak|ngak|engga|enggak|tidak|tdk|teu|henteu|moal|jangan|ulah)"
_TIDAK_JADI = re.compile(rf"\b(?:batal\w*|cancel)\b|\b{_TIDAK}\s*(?:jadi|jd|janten|dulu|dl|heula|lanjut\w*|dilanjut\w*)\b|^\W*{_TIDAK}\b|"
                         r"\b(?:udah|sudah|udh|sdh|tos)\s*(?:beli|dapat|dapet|dpt|meser|ada)\b", re.I)
_TIDAK_JADI_BATAL = re.compile(rf"\b{_TIDAK}\s*(?:jadi|jd|usah|mau)?\s*(?:di)?(?:batal|cancel)", re.I)


def tidak_jadi(pesan: str) -> bool:
    """Lebih longgar dari membatalkan(). Hanya untuk draf yang memang sedang ditanyakan jadi atau tidaknya: belum pernah disetujui
    dan belum menahan stok, jadi kalau keliru pun customer tinggal memesan lagi."""
    return _TIDAK_JADI.search(pesan) is not None and _TIDAK_JADI_BATAL.search(pesan) is None


def ada_alasan(pesan: str) -> bool:
    """Ada tulisan lain di luar "batal #12" atau "ga jadi kak", supaya LLM tidak mengisi alasan yang tidak pernah disebut."""
    huruf, _ = _pecah(re.sub(rf"\b{_TIDAK}\b", " ", pesan, flags=re.I))
    return any(len(k) > 2 for k in huruf - _INTI - _PELENGKAP - _BATAL - {"yakin", "jadi", "janten", "deh", "dulu", "heula", "wae", "weh"})


def keputusan(pesan: str) -> bool:
    """Persetujuan atau pembatalan, untuk order mana pun. Pesan seperti ini tidak digabung dengan pesan lain."""
    return _seluruhnya(pesan, _INTI | _BATAL, _PELENGKAP | {"yakin"}, None, False)


_MENERUSKAN = re.compile(r"\b(?:saya|kami|sudah|udah|telah|langsung)\b[^.!?\n]{0,40}\b(?:di)?(?:teruskan|tanyakan|sampaikan)\b", re.I)
_BERSYARAT = re.compile(r"\b(?:mau|kalau|kalo|jika|bila|bisa|boleh|setelah|sesudah|begitu|perlu|apakah|supaya|biar|sebelum)\b|\b(?:belum|tidak)\s+(?:saya\s+)?(?:di)?teruskan", re.I)


def mengaku_meneruskan(balasan: str) -> tuple[str, bool] | None:
    """Kalimat yang menyatakan pertanyaan customer diteruskan ke admin, dan apakah bentuknya lampau ("sudah saya teruskan").
    Tawaran dan kalimat bersyarat tidak dihitung."""
    for kalimat in re.split(r"\n+|(?<=[.!?])\s+", balasan):
        if "admin" in kalimat.lower() and "?" not in kalimat and not _BERSYARAT.search(kalimat) and _MENERUSKAN.search(kalimat):
            return kalimat.strip(" -"), re.search(r"\b(?:sudah|udah|telah)\b", kalimat, re.I) is not None
    return None


def harga_kosong(balasan: str) -> bool:
    """"Rp" tanpa angka, misalnya "Rp - cek dulu"."""
    return re.search(r"\bRp\b\.?(?!\s*\d)", balasan) is not None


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
