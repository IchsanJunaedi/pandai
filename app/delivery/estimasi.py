"""Perkiraan jam tiba saat supir berangkat. Bukan pelacakan: dihitung sekali dari jarak toko ke desa atau kecamatan customer.

Nama tempat dicocokkan dengan wilayah.json di server ini. Yang dikirim ke layanan rute hanya titik toko dan titik desa atau
kecamatannya, tidak pernah alamat, nama, atau nomor customer. Lebih baik tanpa jam daripada jam yang salah, jadi alamat yang
tidak dikenal atau meragukan menghasilkan None."""
import difflib
import json
import logging
import math
import re
from datetime import datetime, timedelta
from functools import lru_cache
from pathlib import Path

import httpx

from app import info_toko
from app.config import ZONA, aturan_toko, pengaturan

log = logging.getLogger("pandai.estimasi")
Titik = tuple[float, float]  # lintang, bujur

BEDA_MAKS_KM = 5            # dua tempat bernama sama yang lebih jauh dari ini dianggap meragukan
RASIO_JALAN, KM_PER_JAM = 1.4, 55  # pengganti kalau layanan rute mati; dicocokkan dengan hasil rute, yaitu mobil tanpa macet
JAKARTA = {f"Jakarta {x}" for x in ("Selatan", "Timur", "Pusat", "Barat", "Utara")}
KOTA = {
    "bogor": {"Kabupaten Bogor", "Kota Bogor"}, "bekasi": {"Kabupaten Bekasi", "Kota Bekasi"}, "depok": {"Kota Depok"},
    "tangerang": {"Kabupaten Tangerang", "Kota Tangerang", "Tangerang Selatan"}, "tangsel": {"Tangerang Selatan"},
    "tangerangselatan": {"Tangerang Selatan"}, "jakarta": JAKARTA, "jaksel": {"Jakarta Selatan"}, "jaktim": {"Jakarta Timur"},
    "jakpus": {"Jakarta Pusat"}, "jakbar": {"Jakarta Barat"}, "jakut": {"Jakarta Utara"},
    **{x.lower().replace(" ", ""): {x} for x in JAKARTA},
}
# Nama jalan dan perumahan sering memakai nama tempat lain: "Jl. Raya Bogor" ada di Jakarta. Dibuang sampai nomornya,
# atau satu kata saja kalau tanpa nomor, supaya nama desa yang ditulis setelahnya tanpa koma tetap terbaca.
BUKAN_TEMPAT = re.compile(
    r"\b(?:jl|jln|jalan|gg|gang|perum|perumahan|komplek|kompleks|cluster|villa|ruko)\b\.?\s*(?:raya\s+)?"
    r"(?:(?:(?!\b(?:rt|rw|kp|kampung|ds|desa|kel|kelurahan|kec|kecamatan)\b)[^,\n\d])*(?<!\d)\d{1,4}(?!\d)\w*|\w+)", re.I)


def _rapat(teks: str) -> str:
    return re.sub(r"[^a-z0-9]", "", teks.lower())


@lru_cache
def _wilayah() -> tuple[list[dict], dict[str, set[int]], dict[str, set[int]]]:
    """Daftar kecamatan, lalu nama kecamatan dan nama desa ke nomor kecamatannya."""
    daftar = json.loads((Path(__file__).parent / "wilayah.json").read_text())["kecamatan"]
    kec, desa = {}, {}
    for i, k in enumerate(daftar):
        kec.setdefault(_rapat(k["kecamatan"]), set()).add(i)
        k["nama_desa"] = {_rapat(nama): nama for nama in k["desa"]}
        k["desa"] = {_rapat(nama): tuple(titik) for nama, titik in k["desa"].items()}
        for nama in k["desa"]:
            desa.setdefault(nama, set()).add(i)
    return daftar, kec, desa


def _nama_tempat(alamat: str) -> tuple[set[str], set[str]]:
    """Nama tempat dan nama kota di alamat. Yang terpanjang dulu, jadi "Bogor Barat" tidak terbaca sebagai kota Bogor.
    Spasi diabaikan: "pondok gede" sama dengan "Pondokgede"."""
    _, kec, desa = _wilayah()
    kata = re.findall(r"[a-z0-9]+", BUKAN_TEMPAT.sub(" ", alamat).lower())
    tempat, kota, terpakai = set(), set(), set()
    for n in (4, 3, 2, 1):
        for i in range(len(kata) - n + 1):
            nama, posisi = "".join(kata[i:i + n]), set(range(i, i + n))
            if posisi & terpakai or not (nama in KOTA or nama in kec or nama in desa):
                continue
            (kota if nama in KOTA else tempat).add(nama)
            terpakai |= posisi
    return tempat, kota


def garis_lurus_km(a: Titik, b: Titik) -> float:
    la1, lo1, la2, lo2 = map(math.radians, (*a, *b))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(h))


def cari_tempat(alamat: str) -> tuple[Titik, str] | None:
    """Titik dan nama tempat yang terbaca. Desa yang disebut bersama kecamatannya paling dipercaya, lalu kecamatan saja, lalu desa saja."""
    daftar, kec, desa = _wilayah()
    tempat, kota = _nama_tempat(alamat)
    boleh = set().union(*(KOTA[k] for k in kota))
    tingkat = {1: set(), 2: set(), 3: set()}
    for nama in tempat:
        for i in kec.get(nama, ()):
            tingkat[2].add((i, "", tuple(daftar[i]["titik"])))
        for i in desa.get(nama, ()):
            lengkap = any(i in kec.get(lain, ()) for lain in tempat - {nama})
            tingkat[3 if lengkap else 1].add((i, nama, daftar[i]["desa"][nama]))
    for t in (3, 2, 1):
        cocok = sorted(x for x in tingkat[t] if not boleh or daftar[x[0]]["wilayah"] in boleh)
        if cocok:
            titik = [p for _, _, p in cocok]
            if any(garis_lurus_km(a, b) > BEDA_MAKS_KM for a in titik for b in titik):
                return None
            i, nama, _ = cocok[0]
            sebut = (f"Desa {daftar[i]['nama_desa'][nama]}, " if nama else "") + f"Kecamatan {daftar[i]['kecamatan']}"
            return (sum(p[0] for p in titik) / len(titik), sum(p[1] for p in titik) / len(titik)), sebut
    return None


def daftar_desa(wilayah_antar: str) -> str:
    """Nama desa di kecamatan yang disebut di isian wilayah pengantaran, untuk instruksi AI."""
    daftar, kec, _ = _wilayah()
    tempat, _ = _nama_tempat(wilayah_antar)
    pilih = sorted(i for nama in tempat if len(calon := kec.get(nama, ())) == 1 for i in calon)
    def desa(i):  # warga menyebut "Cibeber" saja untuk Cibeber I dan Cibeber II
        return ", ".join(dict.fromkeys(re.sub(r" [IV]+$", "", nama) for nama in daftar[i]["nama_desa"].values()))
    return "; ".join(f"Kecamatan {daftar[i]['kecamatan']}: {desa(i)}" for i in pilih)


def desa_meragukan(alamat: str) -> str | None:
    """Keterangan kalau "Desa X, Kecamatan Y" menyebut desa yang tidak ada di kecamatan itu, supaya bisa ditanyakan ke customer.
    None kalau cocok, atau kalau kecamatannya sendiri tidak dikenal."""
    daftar, kec, desa = _wilayah()
    sebut = re.search(r"\b(?:ds|desa|kel|kelurahan)\b\.?\s+([a-z' ]+?)\s*(?=,|\.|\d|$|\b(?:kec|kecamatan|kab|kabupaten|rt|rw)\b)", alamat, re.I)
    di = re.search(r"\b(?:kec|kecamatan)\b\.?\s+([a-z' ]+?)\s*(?=,|\.|\d|$|\b(?:kab|kabupaten|kota|desa|ds|kel|kelurahan|rt|rw)\b)", alamat, re.I)
    if not (sebut and di and len(calon := kec.get(_rapat(di[1]), ())) == 1):
        return None
    k, nama = daftar[next(iter(calon))], _rapat(sebut[1])
    if any(re.fullmatch(rf"{nama}[iv]*", d) for d in k["desa"]):  # "Cibeber" cukup untuk Cibeber I dan Cibeber II
        return None
    if lain := [daftar[i]["kecamatan"] for i in desa.get(nama, ()) if daftar[i]["wilayah"] == k["wilayah"]]:
        return f"Desa {sebut[1]} tidak ada di Kecamatan {k['kecamatan']}, adanya di Kecamatan {', '.join(lain)}."
    mirip = [k["nama_desa"][d] for d in difflib.get_close_matches(nama, k["desa"], 3, 0.7)]
    return (f"Desa {sebut[1]} tidak ada di daftar desa Kecamatan {k['kecamatan']}."
            + (f" Yang mirip: {', '.join(mirip)}." if mirip else ""))


def cari_titik(alamat: str) -> Titik | None:
    r = cari_tempat(alamat)
    return r and r[0]


def titik_toko(conn) -> Titik | None:
    """Dari alamat toko yang diisi admin, atau titik bawaan. None = perkiraan tiba dimatikan di config_toko.toml."""
    if not (a := aturan_toko().get("estimasi_tiba")):
        return None
    return cari_titik(info_toko.baca(conn)["alamat"] or "") or (a["toko_lintang"], a["toko_bujur"])


@lru_cache(maxsize=512)
def _tanya_rute(url: str, a: Titik, b: Titik) -> tuple[float, float]:
    """Kegagalan tidak ikut disimpan, jadi dicoba lagi di kiriman berikutnya."""
    r = httpx.get(f"{url}/route/v1/driving/{a[1]},{a[0]};{b[1]},{b[0]}", params={"overview": "false"}, timeout=3)
    r.raise_for_status()
    rute = r.json()["routes"][0]
    return rute["distance"] / 1000, rute["duration"] / 60


def _rute(a: Titik, b: Titik) -> tuple[float, float]:
    """Jarak jalan (km) dan waktu tempuh mobil tanpa macet (menit)."""
    if url := pengaturan().osrm_url:
        try:
            return _tanya_rute(url, a, b)
        except (httpx.HTTPError, ValueError, KeyError, IndexError, TypeError) as e:
            log.warning("Layanan rute gagal (%s), memakai garis lurus", type(e).__name__)
    km = garis_lurus_km(a, b) * RASIO_JALAN
    return km, km / KM_PER_JAM * 60


def _ke_lima_menit(t: datetime) -> datetime:
    return t + timedelta(minutes=-t.minute % 5, seconds=-t.second, microseconds=-t.microsecond)


def perjalanan(alamat: str | None, toko: Titik | None) -> dict | None:
    """Tempat yang terbaca, jarak, dan lama jalan, atau None. Memanggil layanan luar, jadi jangan dipanggil di dalam transaksi
    database."""
    if not alamat or not toko or not (tempat := cari_tempat(alamat)):
        return None
    a = aturan_toko()["estimasi_tiba"]
    km, menit = _rute(toko, tempat[0])
    cepat = max(menit * a["pengali_cepat"], a["minimal_menit"])
    return {"tujuan": tempat[1], "km": max(1, round(km)), "menit_dari": cepat,
            "menit_sampai": max(menit * a["pengali_lambat"], cepat + a["rentang_menit"])}


def hitung(alamat: str | None, toko: Titik | None, kini: datetime | None = None) -> tuple[datetime, datetime] | None:
    """Rentang jam tiba kalau berangkat sekarang, atau None."""
    if not (p := perjalanan(alamat, toko)):
        return None
    kini = kini or datetime.now(ZONA)
    return tuple(_ke_lima_menit(kini + timedelta(minutes=p[k])) for k in ("menit_dari", "menit_sampai"))


def kalimat(tiba: tuple[datetime, datetime] | None) -> str:
    if not tiba:
        return ""
    dari, sampai = (t.astimezone(ZONA).strftime("%H.%M") for t in tiba)
    return f" Kira-kira sampai pukul {dari}-{sampai} WIB, tergantung lalu lintas."
