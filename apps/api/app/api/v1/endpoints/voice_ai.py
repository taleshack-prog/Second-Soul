"""A voz do gêmeo — clonar a voz do dono e falar com os descendentes nela.

  POST   /twin/voice/{job_id}/clone   -> cria a voz clonada (só o dono, plano ativo)
  GET    /twin/voice/{job_id}/status  -> a essência já tem voz própria?
  DELETE /twin/voice/{job_id}         -> remove a voz clonada
  POST   /twin/speak                  -> texto -> áudio na voz clonada (público por link)

O voice_id fica em voice.json, junto ao acervo. A leitura (falar) é pública por
link — são os descendentes ouvindo; a escrita (clonar/remover) exige o dono.
"""

from __future__ import annotations

import io
import json
import time

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.api.v1.endpoints.auth import archive_owner, current_account, is_admin
from app.core import sessions
from app.core import voice as voicesvc
from app.models.account import Account

router = APIRouter(prefix="/twin", tags=["Gêmeo Digital"])

_CLONE_MAX_MB = 25
_SPEAK_MAX_CHARS = 1500


def _voice_file(job_id: str):
    return sessions.session_dir(job_id) / "voice.json"


def _person_name(job_id: str) -> str:
    d = sessions.session_dir(job_id)
    for fname in ("pessoa.json", "perfil.json"):
        f = d / fname
        if f.exists():
            try:
                v = json.loads(f.read_text(encoding="utf-8")).get("name")
                if v:
                    return v
            except Exception:
                pass
    return "a pessoa"


@router.post("/voice/{job_id}/clone")
async def clone(
    job_id: str,
    consent: bool = Form(False),
    files: list[UploadFile] = File(...),
    acc: Account = Depends(current_account),
    _link=Depends(archive_owner),
):
    """O dono grava a própria voz; criamos a voz clonada no provedor."""
    if not is_admin(acc) and acc.plan_status != "active":
        raise HTTPException(402, "A voz do gêmeo faz parte dos planos pagos.")
    if not consent:
        raise HTTPException(422, "É preciso consentir com a clonagem da sua voz.")

    payload: list[tuple[str, bytes, str]] = []
    total = 0
    for f in files:
        data = await f.read(_CLONE_MAX_MB * 1024 * 1024 + 1)
        total += len(data)
        if total > _CLONE_MAX_MB * 1024 * 1024:
            raise HTTPException(413, f"Áudios acima de {_CLONE_MAX_MB} MB no total.")
        if data:
            payload.append((f.filename or "voz.webm", data, f.content_type or "audio/webm"))
    if not payload:
        raise HTTPException(422, "Nenhum áudio recebido.")

    # se já havia uma voz, remove a antiga antes de recriar (não acumula no provedor)
    vf = _voice_file(job_id)
    if vf.exists():
        try:
            old = json.loads(vf.read_text(encoding="utf-8")).get("voice_id")
            if old:
                await voicesvc.delete_voice(old)
        except Exception:
            pass

    try:
        voice_id = await voicesvc.clone_voice(_person_name(job_id), payload)
    except voicesvc.VoiceError as e:
        raise HTTPException(503, str(e))

    vf.write_text(
        json.dumps(
            {"voice_id": voice_id, "provider": "elevenlabs", "consent": True, "at": time.time()},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )
    return {"ready": True}


@router.get("/voice/{job_id}/status")
async def voice_status(job_id: str):
    """Público: a tela de conversa consulta se deve usar a voz clonada."""
    vf = _voice_file(job_id)
    if not vf.exists():
        return {"has_voice": False}
    try:
        blob = json.loads(vf.read_text(encoding="utf-8"))
        return {"has_voice": bool(blob.get("voice_id")), "provider": blob.get("provider")}
    except Exception:
        return {"has_voice": False}


@router.delete("/voice/{job_id}")
async def remove_voice(job_id: str, _link=Depends(archive_owner)):
    vf = _voice_file(job_id)
    if vf.exists():
        try:
            vid = json.loads(vf.read_text(encoding="utf-8")).get("voice_id")
            if vid:
                await voicesvc.delete_voice(vid)
        except Exception:
            pass
        vf.unlink(missing_ok=True)
    return {"removed": True}


class SpeakIn(BaseModel):
    job_id: str
    text: str = Field(min_length=1, max_length=_SPEAK_MAX_CHARS)


@router.post("/speak")
async def speak(body: SpeakIn):
    """Texto -> áudio na voz clonada do dono. Público por link (descendentes).

    Só funciona se a essência tiver uma voz criada por um dono com plano ativo,
    então o custo no provedor fica atrelado a quem pagou."""
    vf = _voice_file(body.job_id)
    voice_id = None
    if vf.exists():
        try:
            voice_id = json.loads(vf.read_text(encoding="utf-8")).get("voice_id")
        except Exception:
            voice_id = None
    if not voice_id:
        raise HTTPException(404, "Esta essência ainda não tem voz própria.")
    try:
        audio = await voicesvc.tts(voice_id, body.text)
    except voicesvc.VoiceError as e:
        raise HTTPException(503, str(e))
    return StreamingResponse(
        io.BytesIO(audio),
        media_type="audio/mpeg",
        headers={"Cache-Control": "no-store"},
    )
