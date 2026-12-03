"""Integração com o ElevenLabs — a voz do gêmeo.

Duas operações: CLONAR a voz do dono (Instant Voice Cloning) e SINTETIZAR
texto nessa voz (TTS), para o gêmeo falar com os descendentes na voz da pessoa.

A chave vive em ELEVENLABS_API_KEY (ambiente da Railway). Sem chave, as funções
levantam VoiceError e o endpoint responde 503 — o site continua funcionando,
só sem a voz clonada.
"""

from __future__ import annotations

import re

import httpx

from app.core.config import settings

# Pedaços curtos por requisição: em texto longo numa tacada só, o sotaque da
# voz clonada desliza no meio da fala. Quebrando em frases curtas (com contexto
# anterior/seguinte), o sotaque se mantém do início ao fim.
_MAX_CHUNK = 240


def _chunks(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?…;:])\s+", text.strip())
    out: list[str] = []
    cur = ""
    for p in parts:
        p = p.strip()
        if not p:
            continue
        if not cur:
            cur = p
        elif len(cur) + 1 + len(p) <= _MAX_CHUNK:
            cur = f"{cur} {p}"
        else:
            out.append(cur)
            cur = p
    if cur:
        out.append(cur)
    return out or [text.strip()]

_TIMEOUT = httpx.Timeout(60.0, connect=10.0)


class VoiceError(RuntimeError):
    """Falha ao falar com o ElevenLabs (sem chave, recusa, instabilidade)."""


def _headers(extra: dict | None = None) -> dict:
    if not settings.ELEVENLABS_API_KEY:
        raise VoiceError("Voz indisponível: ELEVENLABS_API_KEY não configurada.")
    h = {"xi-api-key": settings.ELEVENLABS_API_KEY}
    if extra:
        h.update(extra)
    return h


async def clone_voice(name: str, files: list[tuple[str, bytes, str]]) -> str:
    """Cria uma voz clonada a partir de amostras de áudio do dono.

    files: lista de (filename, bytes, content_type). Retorna o voice_id.
    """
    data = {"name": name, "description": f"Second Soul — voz de {name}"}
    multipart = [("files", (fn, buf, ct)) for (fn, buf, ct) in files]
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        r = await client.post(
            f"{settings.ELEVENLABS_BASE_URL}/v1/voices/add",
            headers=_headers(),
            data=data,
            files=multipart,
        )
    if r.status_code >= 400:
        raise VoiceError(f"ElevenLabs recusou a clonagem ({r.status_code}): {r.text[:300]}")
    vid = r.json().get("voice_id")
    if not vid:
        raise VoiceError("ElevenLabs não retornou um voice_id.")
    return vid


async def tts(voice_id: str, text: str) -> bytes:
    """Sintetiza `text` na voz `voice_id`. Devolve os bytes do MP3.

    Quebra o texto em pedaços curtos e sintetiza cada um com o contexto
    anterior/seguinte (previous_text/next_text), emendando os áudios. Assim o
    sotaque e o jeito se mantêm do começo ao fim, sem deslizar no meio."""
    chunks = _chunks(text)
    url = f"{settings.ELEVENLABS_BASE_URL}/v1/text-to-speech/{voice_id}"
    headers = _headers({"accept": "audio/mpeg", "content-type": "application/json"})
    vs = {
        "stability": settings.ELEVENLABS_STABILITY,
        "similarity_boost": settings.ELEVENLABS_SIMILARITY,
        "style": settings.ELEVENLABS_STYLE,
        "use_speaker_boost": True,
    }
    out = bytearray()
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        for i, ch in enumerate(chunks):
            payload = {"text": ch, "model_id": settings.ELEVENLABS_MODEL, "voice_settings": vs}
            prev = " ".join(chunks[:i])[-500:]
            nxt = " ".join(chunks[i + 1:])[:500]
            if prev:
                payload["previous_text"] = prev
            if nxt:
                payload["next_text"] = nxt
            r = await client.post(url, headers=headers, json=payload)
            if r.status_code >= 400:
                raise VoiceError(f"ElevenLabs não conseguiu falar ({r.status_code}): {r.text[:200]}")
            out += r.content
    return bytes(out)


async def delete_voice(voice_id: str) -> None:
    """Remove a voz no provedor. Best-effort: nunca bloqueia a exclusão da
    essência (LGPD — não deixar dado biométrico órfão, mas também não travar
    o direito ao esquecimento por uma falha de rede)."""
    try:
        async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
            await client.delete(
                f"{settings.ELEVENLABS_BASE_URL}/v1/voices/{voice_id}",
                headers=_headers(),
            )
    except Exception:
        pass
