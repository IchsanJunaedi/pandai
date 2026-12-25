"""Satu jenis error untuk semua pelanggaran aturan bisnis. API mengubahnya jadi JSON seragam."""


class Galat(Exception):
    def __init__(self, kode: str, pesan: str, status: int = 409, detail=None):
        super().__init__(pesan)
        self.kode, self.pesan, self.status, self.detail = kode, pesan, status, detail


def tidak_ada(apa: str) -> Galat:
    return Galat("tidak_ditemukan", f"{apa} tidak ditemukan.", 404)
