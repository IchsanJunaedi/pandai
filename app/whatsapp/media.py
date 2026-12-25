"""Mengunduh lampiran dari URL di webhook. URL-nya input luar, jadi dibatasi supaya server
tidak bisa disuruh membuka alamat internal (SSRF)."""
import ipaddress
import socket

import httpx

from app.berkas import MAKS_BYTE
from app.galat import Galat


def _alamat_publik(u: httpx.URL) -> str:
    if u.scheme != "https" or not u.host:
        raise Galat("url_ditolak", "URL lampiran harus https.")
    alamat = [ipaddress.ip_address(x[4][0].split("%")[0])
              for x in socket.getaddrinfo(u.host, u.port or 443, proto=socket.IPPROTO_TCP)]
    if not all(a.is_global for a in alamat):
        raise Galat("url_ditolak", "URL lampiran mengarah ke jaringan internal.")
    return str(min(alamat, key=lambda a: a.version))  # IPv4 dulu, karena tidak semua server punya IPv6


def unduh(url: str) -> bytes:
    try:
        u = httpx.URL(url)
    except httpx.InvalidURL:
        raise Galat("url_ditolak", "URL lampiran tidak sah.") from None
    # Tersambung ke alamat yang barusan diperiksa. Kalau nama domainnya dicari ulang, jawabannya bisa sudah diganti ke
    # alamat internal. Sertifikat tetap diperiksa terhadap nama domain aslinya.
    langsung = u.copy_with(host=_alamat_publik(u))
    isi = b""
    with httpx.Client(timeout=20) as klien, klien.stream("GET", langsung, headers={"Host": u.netloc.decode()},
                                                         extensions={"sni_hostname": u.raw_host.decode()}) as r:
        r.raise_for_status()
        if r.is_redirect:
            raise Galat("url_ditolak", "URL lampiran dialihkan.")
        for bagian in r.iter_bytes():
            isi += bagian
            if len(isi) > MAKS_BYTE:
                raise Galat("file_terlalu_besar", "Lampiran lebih dari 5 MB.")
    return isi
