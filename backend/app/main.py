from fastapi import FastAPI
from .tutor import router
from .speech import router as speech_router
from .notebook import router as notebook_router
from .practice import router as practice_router

app = FastAPI(title="AI 튜터 API")
app.include_router(router)
app.include_router(speech_router)
app.include_router(notebook_router)
app.include_router(practice_router)


@app.get("/health")
def health() -> dict[str, str]:
    """외부 API 호출 없이 서버의 실행 상태를 확인한다."""
    return {"status": "ok"}
