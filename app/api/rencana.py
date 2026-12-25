"""Rencana kerja agen untuk ditampilkan di dashboard. Hanya membaca; tidak ada endpoint yang mengubah rencana."""
from typing import Literal

from fastapi import APIRouter

from app.agent.rencana import catatan
from app.api import skema as s
from app.auth.akses import Admin
from app.db import transaksi
from app.galat import tidak_ada

router = APIRouter(prefix="/rencana", tags=["Rencana kerja AI"])
DAFTAR = ("SELECT r.*, c.nama AS nama_customer, c.nomor_wa AS nomor_customer, o.status AS status_order "
          "FROM rencana r JOIN customers c ON c.id=r.customer_id LEFT JOIN orders o ON o.id=r.order_id")


@router.get("", response_model=s.Halaman[s.Rencana])
def daftar(_: Admin, p: s.Paginasi, status: Literal["aktif", "selesai", "dihentikan"] | None = None,
           customer_id: int | None = None):
    with transaksi() as conn:
        return s.halaman(conn, p, DAFTAR + " WHERE (%s::text IS NULL OR r.status=%s) AND (%s::bigint IS NULL OR r.customer_id=%s)",
                         (status, status, customer_id, customer_id))


@router.get("/{id}", response_model=s.RencanaDetail)
def detail(id: s.Id, _: Admin):
    """Semua versi ikut dikirim, jadi perubahan rencana bisa ditampilkan berurutan."""
    with transaksi() as conn:
        r = conn.execute(DAFTAR + " WHERE r.id=%s", (id,)).fetchone()
        if not r:
            raise tidak_ada("Rencana")
        return {**r, "catatan": catatan(), "langkah": conn.execute(
            "SELECT * FROM rencana_langkah WHERE rencana_id=%s ORDER BY versi, urutan", (id,)).fetchall()}
