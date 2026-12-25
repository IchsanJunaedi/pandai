"""Satu-satunya tempat yang memanggil model AI. Tes mengganti fungsi-fungsi di sini dengan tiruan.

Chat lewat API yang kompatibel dengan OpenAI. Embedding dihitung di komputer ini, tanpa API.
"""
from functools import lru_cache
from pathlib import Path
from typing import Literal

from openai import OpenAI

from app.config import pengaturan

DIMENSI = 384  # harus sama dengan kolom documents.embedding
DIMENSI_MODEL = {"intfloat/multilingual-e5-small": 384, "intfloat/multilingual-e5-base": 768}
FOLDER_MODEL = Path.home() / ".cache" / "fastembed"


@lru_cache
def _klien() -> OpenAI:
    p = pengaturan()
    if not (p.chat_api_key and p.chat_base_url and p.chat_model):
        raise RuntimeError("Isi CHAT_API_KEY, CHAT_BASE_URL, dan CHAT_MODEL di .env")
    return OpenAI(api_key=p.chat_api_key, base_url=p.chat_base_url, timeout=30, max_retries=1)


@lru_cache
def _model_embed(nama: str):
    from fastembed import TextEmbedding
    from fastembed.common.model_description import ModelSource, PoolingType
    if nama not in DIMENSI_MODEL:
        raise RuntimeError(f"EMBED_MODEL harus salah satu dari: {', '.join(DIMENSI_MODEL)}")
    TextEmbedding.add_custom_model(model=nama, pooling=PoolingType.MEAN, normalization=True,
                                   sources=ModelSource(hf=nama), dim=DIMENSI_MODEL[nama])
    return TextEmbedding(nama, cache_dir=str(FOLDER_MODEL))


def embed(teks: list[str], awalan: Literal["passage", "query"], model: str | None = None) -> list[list[float]]:
    """E5 dilatih dengan awalan: 'passage' untuk dokumen, 'query' untuk pertanyaan. Tanpa itu mutunya turun."""
    m = _model_embed(model or pengaturan().embed_model)
    return [v.tolist() for v in m.embed([f"{awalan}: {t}" for t in teks])]


def chat(pesan: list[dict], tools: list[dict]) -> dict:
    """Mengembalikan {'isi': str, 'tool_calls': [{'id','nama','argumen'}]}."""
    r = _klien().chat.completions.create(model=pengaturan().chat_model, messages=pesan, tools=tools)
    m = r.choices[0].message
    return {"isi": m.content or "", "tool_calls": [
        {"id": t.id, "nama": t.function.name, "argumen": t.function.arguments}
        for t in (m.tool_calls or []) if t.type == "function"]}
