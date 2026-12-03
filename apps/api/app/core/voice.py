"""Integração com o ElevenLabs — a voz do gêmeo.

Duas operações: CLONAR a voz do dono (Instant Voice Cloning) e SINTETIZAR
texto nessa voz (TTS), para o gêmeo falar com os descendentes na voz da pessoa.

A chave vive em ELEVENLABS_API_KEY (ambiente da Railway). Sem chave, as funções
levantam VoiceError e o endpoint responde 503 — o site continua funcionando,
só sem a voz clonada.
"""

from __future__ import annotations

import httpx

from app.core.config import settings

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
    """Sintetiza `text` na voz `voice_id`. Devolve os bytes do MP3."""
    payload = {
        "text": text,
        "model_id": settings.ELEVENLABS_MODEL,
        "voice_settings": {
            "stability": settings.ELEVENLABS_STABILITY,
            "similarity_boost": settings.ELEVENLABS_SIMILARITY,
            "style": settings.ELEVENLABS_STYLE,
            "use_speaker_boost": True,
        },
    }
    async with httpx.AsyncClient(timeout=_TIMEOUT) as client:
        r = await client.post(
            f"{settings.ELEVENLABS_BASE_URL}/v1/text-to-speech/{voice_id}",
            headers=_headers({"accept": "audio/mpeg", "content-type": "application/json"}),
            json=payload,
        )
    if r.status_code >= 400:
        raise VoiceError(f"ElevenLabs não conseguiu falar ({r.status_code}): {r.text[:200]}")
    return r.content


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
