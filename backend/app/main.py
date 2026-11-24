from fastapi import FastAPI

app = FastAPI(title="AI 튜터 API")


@app.get("/health")
def health() -> dict[str, str]:
    """외부 API 호출 없이 서버의 실행 상태를 확인한다."""
    return {"status": "ok"}
