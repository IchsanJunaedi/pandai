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
GAYA = (
    "*{box-sizing:border-box}"
    "body{font:15px/1.55 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;min-height:100dvh;"
    "background:radial-gradient(circle at 80% 0%,rgba(124,140,255,.16),transparent 42%),"
    "radial-gradient(circle at 10% 100%,rgba(79,209,161,.1),transparent 40%),rgb(11,13,18);color:rgb(238,241,246);"
    "display:flex;align-items:center;justify-content:center;padding:1.25rem}"
    "main{width:100%;max-width:27rem}"
    ".card{background:rgb(19,23,34);border:1px solid rgb(37,43,59);border-radius:1.25rem;padding:1.5rem;"
    "box-shadow:0 24px 60px -30px rgba(0,0,0,.85)}"
    ".brand{display:flex;align-items:center;gap:.75rem;margin-bottom:1.25rem}"
    ".logo{width:2.5rem;height:2.5rem;border-radius:.75rem;background:rgb(124,140,255);color:rgb(9,10,12);"
    "display:grid;place-items:center;flex-shrink:0}"
    ".brand-meta{min-width:0}"
    "h1{font-size:1.05rem;font-weight:700;margin:0;letter-spacing:-.02em;color:rgb(247,248,251)}"
    ".sub{font-size:.78rem;color:rgb(148,160,184);margin-top:.1rem}"
    ".amt-box{background:rgb(25,31,46);border:1px solid rgb(42,50,70);border-radius:1rem;padding:1.1rem 1.15rem;margin-bottom:1.25rem}"
    ".row{display:flex;align-items:center;justify-content:space-between;gap:.5rem}"
    ".tag{display:inline-flex;align-items:center;gap:.35rem;font-size:.75rem;font-weight:600;"
    "padding:.25rem .65rem;border-radius:999px;background:rgba(124,140,255,.15);color:rgb(183,193,255);"
    "border:1px solid rgba(124,140,255,.28)}"
    ".lbl{font-size:.78rem;color:rgb(148,160,184);margin:.65rem 0 .2rem}"
    ".n{font-size:2rem;font-weight:800;letter-spacing:-.03em;margin:0;color:rgb(255,255,255);font-variant-numeric:tabular-nums}"
    ".hint-amt{font-size:.76rem;color:rgb(148,160,184);margin:.45rem 0 0}"
    ".g{background:rgba(255,123,123,.12);border:1px solid rgba(255,123,123,.32);color:rgb(255,180,180);"
    "padding:.8rem .95rem;border-radius:.85rem;font-size:.88rem;margin:0 0 1rem}"
    ".ok{background:rgba(79,209,161,.1);border:1px solid rgba(79,209,161,.28);border-radius:1rem;"
    "padding:1.1rem;display:flex;gap:.8rem;align-items:flex-start}"
    ".ok-ico{width:2.1rem;height:2.1rem;border-radius:999px;background:rgba(79,209,161,.18);color:rgb(79,209,161);"
    "display:grid;place-items:center;flex-shrink:0}"
    ".ok h2{font-size:.98rem;margin:0 0 .25rem;color:rgb(238,251,245)}"
    ".ok p{font-size:.85rem;margin:0;color:rgb(184,215,202)}"
    "label.fl{display:block;font-size:.82rem;font-weight:600;color:rgb(214,220,232);margin-bottom:.5rem}"
    ".drop{background:rgb(15,19,29);border:1.5px dashed rgb(52,61,84);border-radius:.95rem;padding:1rem;transition:border-color .15s}"
    ".drop:focus-within{border-color:rgb(124,140,255)}"
    "input[type=file]{width:100%;color:rgb(203,213,225);font-size:.88rem;cursor:pointer}"
    "input[type=file]::file-selector-button{background:rgb(35,43,62);color:rgb(238,241,246);border:1px solid rgb(57,68,94);"
    "border-radius:.6rem;padding:.55rem .9rem;margin-right:.75rem;font-weight:600;font-size:.84rem;cursor:pointer}"
    "input[type=file]::file-selector-button:hover{background:rgb(45,55,80)}"
    "button{width:100%;margin-top:1rem;padding:.9rem 1rem;border:0;border-radius:.85rem;"
    "background:rgb(124,140,255);color:rgb(9,10,12);font-size:.96rem;font-weight:700;cursor:pointer;"
    "box-shadow:0 12px 28px -14px rgba(124,140,255,.85)}"
    "button:hover{background:rgb(143,157,255)}"
    "button:active{transform:translateY(1px)}"
    ".meta{display:block;margin-top:1rem;font-size:.78rem;line-height:1.5;color:rgb(137,148,171);text-align:center}"
    ".foot{margin-top:1rem;text-align:center;font-size:.74rem;color:rgb(100,112,138)}"
)

_IKON_TOKO = (
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    'stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9v1a3 3 0 0 0 6 0 3 3 0 0 0 6 0 3 3 0 0 0 6 0V9"/>'
    '<path d="M5 13v7h14v-7"/></svg>'
)
_IKON_CEK = (
    '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
    'stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
    '<path d="M20 6 9 17l-5-5"/></svg>'
)


def _halaman(isi: str, kode: int = 200) -> HTMLResponse:
    toko = escape(aturan_toko()["nama_toko"])
    return HTMLResponse(
        f'<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Bukti bayar - {toko}</title>'
        f'<meta name="viewport" content="width=device-width,initial-scale=1"><style>{GAYA}</style></head>'
        f'<body><main><div class="card"><div class="brand"><div class="logo">{_IKON_TOKO}</div>'
        f'<div class="brand-meta"><h1>{toko}</h1><div class="sub">Unggah bukti pembayaran</div></div></div>'
        f'{isi}</div><div class="foot">Tautan khusus pembayaran · PANDAI</div></main></body></html>',
        kode, HEADER,
    )


def _galat(e: Galat) -> HTMLResponse:
    return _halaman(f'<p class="g" role="alert">{escape(e.pesan)}</p>', e.status)


def _formulir(r: dict, e: Galat | None = None) -> HTMLResponse:
    kepala = (
        '<div class="amt-box">'
        f'<div class="row"><span class="tag">Order #{r["order_id"]}</span></div>'
        '<div class="lbl">Nominal yang harus ditransfer</div>'
        f'<p class="n">{rupiah(r["nominal"])}</p>'
        '<p class="hint-amt">Transfer sesuai nominal tepat hingga 3 digit terakhir agar mudah diverifikasi.</p>'
        '</div>'
    )
    if r["status"] == "cek_bayar":
        return _halaman(
            kepala
            + f'<div class="ok"><div class="ok-ico">{_IKON_CEK}</div><div>'
            '<h2>Bukti pembayaran diterima</h2>'
            '<p>Bukti sudah kami terima dan sedang dicek admin. Hasilnya kami kabari lewat WhatsApp.</p>'
            '</div></div>'
        )
    pesan = f'<p class="g" role="alert">{escape(e.pesan)}</p>' if e else ""
    return _halaman(
        f'{kepala}{pesan}'
        '<form method="post" enctype="multipart/form-data">'
        '<label class="fl" for="foto">Foto bukti transfer</label>'
        '<div class="drop">'
        '<input id="foto" type="file" name="foto" accept="image/jpeg,image/png" required>'
        '</div>'
        '<button type="submit">Kirim bukti pembayaran</button>'
        '</form>'
        f'<small class="meta">Format JPG atau PNG, maksimal {MAKS_UNGGAH // 1024 ** 2} MB.<br>'
        'Pesanan diproses setelah admin mencocokkan pembayaran di rekening.</small>',
        e.status if e else 200,
    )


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
