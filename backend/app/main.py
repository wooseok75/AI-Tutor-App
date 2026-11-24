from fastapi import FastAPI
from .tutor import router

app = FastAPI(title="AI 튜터 API")
app.include_router(router)


@app.get("/health")
def health() -> dict[str, str]:
    """외부 API 호출 없이 서버의 실행 상태를 확인한다."""
    return {"status": "ok"}
