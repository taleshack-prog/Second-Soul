from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin, auth, billing, health, import_data, memories, profile, session, talk,
    twin, voice_ai, voices, waitlist,
)

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(admin.router)
api_router.include_router(waitlist.router)
api_router.include_router(billing.router)
api_router.include_router(twin.router)
api_router.include_router(import_data.router)
api_router.include_router(voices.router)
api_router.include_router(profile.router)
api_router.include_router(talk.router)
api_router.include_router(voice_ai.router)
api_router.include_router(session.router)
api_router.include_router(memories.router)
