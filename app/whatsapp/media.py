"""Mengunduh lampiran dari URL di webhook. URL-nya input luar, jadi dibatasi supaya server
tidak bisa disuruh membuka alamat internal (SSRF)."""
import ipaddress
import socket
from urllib.parse import urlsplit

import httpx

from app.berkas import MAKS_BYTE
from app.galat import Galat


def _wajib_publik(url: str) -> None:
    u = urlsplit(url)
    if u.scheme != "https" or not u.hostname:
        raise Galat("url_ditolak", "URL lampiran harus https.")
    for info in socket.getaddrinfo(u.hostname, u.port or 443, proto=socket.IPPROTO_TCP):
        if not ipaddress.ip_address(info[4][0].split("%")[0]).is_global:
            raise Galat("url_ditolak", "URL lampiran mengarah ke jaringan internal.")


def unduh(url: str) -> bytes:
    _wajib_publik(url)
    isi = b""
    with httpx.stream("GET", url, timeout=20, follow_redirects=False) as r:
        r.raise_for_status()
        if r.is_redirect:
            raise Galat("url_ditolak", "URL lampiran dialihkan.")
        for bagian in r.iter_bytes():
            isi += bagian
            if len(isi) > MAKS_BYTE:
                raise Galat("file_terlalu_besar", "Lampiran lebih dari 5 MB.")
    return isi
