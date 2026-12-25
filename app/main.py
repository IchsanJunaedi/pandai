"""Titik masuk aplikasi: uvicorn app.main:app (cukup satu worker, lihat README)."""
import logging
from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException

from app.api import akun, bayar, laporan, orders, penggantian, rencana, simulasi, supir, toko
from app.api.skema import Error
from app.config import pengaturan
from app.galat import Galat
from app.jobs import penjadwal
from app.whatsapp import antrean, masuk, webhook

log = logging.getLogger("pandai")
MAKS_REQUEST = 6 * 1024 * 1024


def _error(status: int, kode: str, pesan: str, detail=None) -> JSONResponse:
    return JSONResponse({"error": {"kode": kode, "pesan": pesan, "detail": detail}}, status)


def _periksa_pengaturan() -> None:
    p = pengaturan()
    if p.wa_mode == "fonnte" and not (p.fonnte_token and p.webhook_secret and p.admin_wa):
        raise RuntimeError("WA_MODE=fonnte butuh FONNTE_TOKEN, WEBHOOK_SECRET, dan ADMIN_WA di .env")


@asynccontextmanager
async def siklus(app: FastAPI):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("uvicorn.access").addFilter(webhook.SamarkanSecret())
    _periksa_pengaturan()
    for customer_id in masuk.pulihkan():
        antrean.antrekan(customer_id)
    jadwal = penjadwal.buat()
    jadwal.start()
    yield
    jadwal.shutdown(wait=False)


def buat_app() -> FastAPI:
    app = FastAPI(lifespan=siklus, title="PANDAI API", version="1.0", description="Backend toko material. Uang dalam rupiah bulat, "
                  "waktu ISO 8601. Semua error berbentuk `{error: {kode, pesan, detail}}`.",
                  responses={k: {"model": Error} for k in (401, 403, 404, 409, 422)})
    app.add_middleware(CORSMiddleware, allow_methods=["*"], allow_headers=["*"],
                       allow_origins=[o.strip() for o in pengaturan().frontend_origin.split(",") if o.strip()])

    @app.middleware("http")
    async def batasi_ukuran(req: Request, lanjut):
        panjang = req.headers.get("content-length", "")
        # Halaman upload membatasi ukurannya sendiri, supaya customer mendapat halaman HTML dan bukan JSON.
        if panjang.isdigit() and int(panjang) > MAKS_REQUEST and not req.url.path.startswith("/bayar/"):
            return _error(413, "file_terlalu_besar", "Permintaan terlalu besar.")
        return await lanjut(req)

    @app.exception_handler(Galat)
    async def _(req, e: Galat):
        return _error(e.status, e.kode, e.pesan, e.detail)

    @app.exception_handler(RequestValidationError)
    async def _(req, e: RequestValidationError):
        detail = [{"field": ".".join(map(str, x["loc"])), "pesan": x["msg"]} for x in e.errors()]
        return _error(422, "input_tidak_valid", "Ada input yang tidak sesuai.", detail)

    @app.exception_handler(HTTPException)
    async def _(req, e: HTTPException):
        return _error(e.status_code, "http_error", str(e.detail))

    @app.exception_handler(Exception)
    async def _(req, e: Exception):
        log.exception("Kesalahan tak terduga di %s", webhook.samarkan_jalur(req.url.path))
        return _error(500, "kesalahan_server", "Terjadi kesalahan di server.")

    api = APIRouter(prefix="/api")
    for r in (akun, orders, penggantian, rencana, supir, toko, laporan, simulasi):
        api.include_router(r.router)
    app.include_router(api)
    app.include_router(webhook.router)
    app.include_router(bayar.router)

    @app.get("/sehat", tags=["Sistem"])
    def sehat():
        return {"ok": True, "wa_mode": pengaturan().wa_mode}

    return app


app = buat_app()
