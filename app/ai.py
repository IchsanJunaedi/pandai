"""Satu-satunya tempat yang memanggil model AI. Tes mengganti fungsi-fungsi di sini dengan tiruan.

Chat lewat API yang kompatibel dengan OpenAI. Embedding dihitung di komputer ini, tanpa API.
"""
import logging
import threading
from functools import lru_cache
from pathlib import Path
from typing import Literal

from openai import OpenAI

from app.config import pengaturan

log = logging.getLogger("pandai.token")
DIMENSI = 384  # harus sama dengan kolom documents.embedding
DIMENSI_MODEL = {"intfloat/multilingual-e5-small": 384, "intfloat/multilingual-e5-base": 768}
FOLDER_MODEL = Path.home() / ".cache" / "fastembed"


@lru_cache
def _klien() -> OpenAI:
    p = pengaturan()
    if not (p.chat_api_key and p.chat_base_url and p.chat_model):
        raise RuntimeError("Isi CHAT_API_KEY, CHAT_BASE_URL, dan CHAT_MODEL di .env")
    return OpenAI(api_key=p.chat_api_key, base_url=p.chat_base_url, timeout=30, max_retries=1)


_kunci_model = threading.Lock()  # dua pesan pertama yang serempak tidak boleh memuat model dua kali


@lru_cache
def _muat_model(nama: str):
    from fastembed import TextEmbedding
    from fastembed.common.model_description import ModelSource, PoolingType
    if nama not in DIMENSI_MODEL:
        raise RuntimeError(f"EMBED_MODEL harus salah satu dari: {', '.join(DIMENSI_MODEL)}")
    # Kalau unduhannya pernah gagal, modelnya sudah terdaftar; mendaftar lagi akan error sampai server restart.
    if nama not in {m["model"] for m in TextEmbedding.list_supported_models()}:
        TextEmbedding.add_custom_model(model=nama, pooling=PoolingType.MEAN, normalization=True,
                                       sources=ModelSource(hf=nama), dim=DIMENSI_MODEL[nama])
    return TextEmbedding(nama, cache_dir=str(FOLDER_MODEL))


def _model_embed(nama: str):
    with _kunci_model:
        return _muat_model(nama)


def embed(teks: list[str], awalan: Literal["passage", "query"], model: str | None = None) -> list[list[float]]:
    """E5 dilatih dengan awalan: 'passage' untuk dokumen, 'query' untuk pertanyaan. Tanpa itu mutunya turun."""
    m = _model_embed(model or pengaturan().embed_model)
    return [v.tolist() for v in m.embed([f"{awalan}: {t}" for t in teks])]


def token_cache(pakai) -> int | None:
    """Token masuk yang diambil dari cache penyedia. None kalau penyedia tidak melaporkannya."""
    rinci = getattr(pakai, "prompt_tokens_details", None)
    for n in (getattr(pakai, "prompt_cache_hit_tokens", None), getattr(rinci, "cached_tokens", None)):
        if n is not None:
            return n
    return None


def chat(pesan: list[dict], tools: list[dict]) -> dict:
    """Mengembalikan {'isi': str, 'tool_calls': [{'id','nama','argumen'}]}."""
    r = _klien().chat.completions.create(model=pengaturan().chat_model, messages=pesan, tools=tools)
    if r.usage:  # hanya angka, tanpa isi chat
        cache = token_cache(r.usage)
        log.info("masuk=%s cache=%s keluar=%s", r.usage.prompt_tokens, "tidak dilaporkan" if cache is None else cache,
                 r.usage.completion_tokens)
    m = r.choices[0].message
    return {"isi": m.content or "", "tool_calls": [
        {"id": t.id, "nama": t.function.name, "argumen": t.function.arguments}
        for t in (m.tool_calls or []) if t.type == "function"]}
