"""Halaman upload bukti bayar untuk customer, tanpa login. Hanya menampilkan nomor order dan nominalnya."""
from html import escape

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import HTMLResponse, RedirectResponse
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from app.berkas import MAKS_UNGGAH
from app.config import aturan_toko
from app.db import transaksi
from app.format import rupiah
from app.galat import Galat
from app.payments import link

router = APIRouter(include_in_schema=False)
MAKS_BODY = MAKS_UNGGAH + 64 * 1024   # ditambah pembungkus multipart
MAKS_BUANG = 4 * MAKS_UNGGAH          # sisanya dibaca tanpa disimpan, supaya HP sempat menerima pesan galatnya
HEADER = {
    "Cache-Control": "no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, nofollow", "X-Frame-Options": "DENY",
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; "
                               "frame-ancestors 'none'",
}
GAYA = ("body{font:17px/1.5 system-ui,sans-serif;margin:0;background:#f4f4f1;color:#1c1c1a}"
        "main{max-width:26rem;margin:0 auto;padding:1.5rem 1.25rem}h1{font-size:1.2rem}"
        ".n{font-size:1.9rem;font-weight:700;margin:.1rem 0 1rem}"
        ".g{background:#fde8e6;color:#8a1c12;padding:.8rem 1rem;border-radius:.5rem}"
        "label{display:block;font-weight:600;margin-bottom:.4rem}"
        "input{width:100%;box-sizing:border-box;padding:.8rem;background:#fff;border:1px solid #8b8b85;border-radius:.5rem;font-size:1rem}"
        "button{width:100%;margin-top:1rem;padding:.9rem;border:0;border-radius:.5rem;background:#14532d;color:#fff;"
        "font-size:1.05rem;font-weight:600}small{display:block;margin-top:1rem;color:#55554f}")


def _halaman(isi: str, kode: int = 200) -> HTMLResponse:
    toko = escape(aturan_toko()["nama_toko"])
    return HTMLResponse(
        f'<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Bukti bayar - {toko}</title>'
        f'<meta name="viewport" content="width=device-width,initial-scale=1"><style>{GAYA}</style></head>'
        f"<body><main><h1>{toko}</h1>{isi}</main></body></html>", kode, HEADER)


def _galat(e: Galat) -> HTMLResponse:
    return _halaman(f'<p class="g" role="alert">{escape(e.pesan)}</p>', e.status)


def _formulir(r: dict, e: Galat | None = None) -> HTMLResponse:
    kepala = f'<p>Order #{r["order_id"]}<br>Nominal yang harus ditransfer:</p><p class="n">{rupiah(r["nominal"])}</p>'
    if r["status"] == "cek_bayar":
        return _halaman(kepala + "<p>Bukti sudah kami terima dan sedang dicek admin. Hasilnya kami kabari lewat WhatsApp.</p>")
    pesan = f'<p class="g" role="alert">{escape(e.pesan)}</p>' if e else ""
    return _halaman(
        f'{kepala}{pesan}<form method="post" enctype="multipart/form-data"><label for="foto">Foto bukti transfer</label>'
        '<input id="foto" type="file" name="foto" accept="image/jpeg,image/png" required>'
        '<button>Kirim bukti</button></form>'
        f"<small>Foto JPG atau PNG, maksimal {MAKS_UNGGAH // 1024 ** 2} MB. Pesanan diproses setelah admin mencocokkan "
        "pembayaran di rekening.</small>", e.status if e else 200)


def _cari(token: str) -> dict:
    with transaksi() as conn:
        return link.cari(conn, token)


async def _baca_foto(req: Request) -> bytes:
    """Body dibatasi sambil dibaca, jadi tetap aman walau Content-Length tidak ada atau berbohong."""
    isi, total = bytearray(), 0
    async for bagian in req.stream():
        total += len(bagian)
        if total > MAKS_BUANG:
            break
        if total <= MAKS_BODY:
            isi += bagian
    if total > MAKS_BODY:
        raise Galat("file_terlalu_besar", f"Ukuran foto maksimal {MAKS_UNGGAH // 1024 ** 2} MB. "
                                          "Coba kirim screenshot dari foto itu.", 413)

    async def potongan():
        yield bytes(isi)
        yield b""
    kosong = Galat("foto_kosong", "Pilih foto bukti transfer dulu.", 422)
    if not req.headers.get("content-type", "").lower().startswith("multipart/form-data"):
        raise kosong
    try:
        form = await MultiPartParser(req.headers, potongan(), max_files=1, max_fields=2).parse()
    except (MultiPartException, KeyError, ValueError):
        raise kosong from None
    try:
        foto = form.get("foto")
        data = await foto.read() if isinstance(foto, UploadFile) else b""
    finally:
        await form.close()
    if not data:
        raise kosong
    return data


@router.get("/bayar/{token}")
def buka(token: str):
    """Hanya membaca, karena WhatsApp ikut membuka link untuk membuat pratinjau."""
    try:
        return _formulir(_cari(token))
    except Galat as e:
        return _galat(e)


@router.post("/bayar/{token}")
async def kirim(token: str, req: Request):
    try:
        r = await run_in_threadpool(_cari, token)
    except Galat as e:
        return _galat(e)
    try:
        await run_in_threadpool(link.hitung_percobaan, token)
        await run_in_threadpool(link.unggah, token, await _baca_foto(req))
    except Galat as e:
        if e.kode in ("link_tidak_berlaku", "terlalu_banyak_percobaan"):
            return _galat(e)
        if e.kode != "sedang_dicek":
            return _formulir(r, e)
    return RedirectResponse(req.url.path, 303, HEADER)  # memuat ulang halaman tidak mengirim foto dua kali
