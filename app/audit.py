import json


def catat(conn, aktor: str, aksi: str, entitas: str, entitas_id: int, sebelum=None, sesudah=None) -> None:
    def js(x):
        return None if x is None else json.dumps(x, default=str)
    conn.execute(
        "INSERT INTO audit_logs (aktor, aksi, entitas, entitas_id, sebelum, sesudah) VALUES (%s,%s,%s,%s,%s,%s)",
        (aktor, aksi, entitas, entitas_id, js(sebelum), js(sesudah)))
