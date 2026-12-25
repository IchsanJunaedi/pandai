"""Satu-satunya tempat yang memanggil OpenAI. Tes mengganti fungsi-fungsi di sini dengan tiruan."""
from functools import lru_cache

from openai import OpenAI

from app.config import pengaturan

DIMENSI = 1536  # harus sama dengan kolom documents.embedding


@lru_cache
def _klien() -> OpenAI:
    p = pengaturan()
    if not (p.openai_api_key and p.chat_model and p.embed_model):
        raise RuntimeError("Isi OPENAI_API_KEY, CHAT_MODEL, dan EMBED_MODEL di .env")
    return OpenAI(api_key=p.openai_api_key, timeout=30, max_retries=1)


def embed(teks: list[str]) -> list[list[float]]:
    hasil = []
    for i in range(0, len(teks), 100):
        r = _klien().embeddings.create(model=pengaturan().embed_model, input=teks[i:i + 100], dimensions=DIMENSI)
        hasil += [d.embedding for d in sorted(r.data, key=lambda d: d.index)]
    return hasil


def chat(pesan: list[dict], tools: list[dict]) -> dict:
    """Mengembalikan {'isi': str, 'tool_calls': [{'id','nama','argumen'}]}."""
    r = _klien().chat.completions.create(model=pengaturan().chat_model, messages=pesan, tools=tools)
    m = r.choices[0].message
    return {"isi": m.content or "", "tool_calls": [
        {"id": t.id, "nama": t.function.name, "argumen": t.function.arguments}
        for t in (m.tool_calls or []) if t.type == "function"]}
