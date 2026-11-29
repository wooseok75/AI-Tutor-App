import os

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from .tutor import router
from .speech import router as speech_router
from .notebook import router as notebook_router
from .practice import router as practice_router

from . import web_access

app = FastAPI(title="AI 튜터 API")
if web_access.enabled:
    web_access.validate_settings()
    app.add_middleware(web_access.DemoGate)
    app.include_router(web_access.router)

origins = [value.strip() for value in os.getenv("WEB_ALLOWED_ORIGINS", "").split(",") if value.strip()]
if origins:
    if "*" in origins:
        raise RuntimeError("Set exact browser origins.")
    app.add_middleware(CORSMiddleware, allow_origins=origins, allow_methods=["GET", "POST"],
        allow_headers=["authorization", "content-type", "x-demo-request", "x-tutor-approved",
                       "x-coach-policy", "x-recording-id", "x-stt-approved", "x-stt-mock",
                       "x-mock-failure", "x-practice-request"])
app.include_router(router)
app.include_router(speech_router)
app.include_router(notebook_router)
app.include_router(practice_router)


@app.get("/health")
def health() -> dict[str, str]:
    """외부 API 호출 없이 서버의 실행 상태를 확인한다."""
    return {"status": "ok"}
