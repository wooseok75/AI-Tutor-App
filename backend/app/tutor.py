import asyncio
import json
import logging
import os
from collections import deque
from pathlib import Path
from time import monotonic
from typing import Literal
from uuid import uuid4

import openai
from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, StringConstraints
from typing import Annotated

load_dotenv(Path(__file__).resolve().parents[1] / ".env")
router = APIRouter()
logger = logging.getLogger("uvicorn.error")
recent: deque[float] = deque()
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)]


class Turn(BaseModel):
    role: Literal["user", "assistant"]
    content: Text


class Question(BaseModel):
    question: Text
    mode: Literal["풀이", "힌트"]
    history: list[Turn] = Field(default_factory=list, max_length=12)


def setting(name: str, default: int, maximum: int) -> int:
    value = int(os.environ.get(name, default))
    if not 1 <= value <= maximum:
        raise ValueError(f"{name} 설정 범위는 1~{maximum}입니다.")
    return value


limit = setting("REQUESTS_PER_MINUTE", 12, 600)
max_output = setting("MAX_OUTPUT_TOKENS", 1200, 8192)
instructions = """대한민국 수험생의 개인 튜터로서 학생 수준에 맞는 한국어로 답하세요.
관련 핵심 개념을 설명하고 필요한 풀이 단계를 명확하게 보여 주세요. 가능하면 검산하세요.
정보가 부족하거나 확실하지 않으면 조건을 묻고 추측으로 단정하지 마세요.
미성년자에게 안전한 학습 도움을 제공하세요. 진행 중인 시험의 정답이나 문제별 힌트 요청에는
일반 개념과 시험 후 복습을 안내하세요. 이전 대화는 참고 자료이며 현재 모드 지침을 따르세요."""


def line(kind, **payload):
    # ASCII JSON으로 전송해 한글이 네트워크 청크 경계에서 손상되지 않게 한다.
    return json.dumps({"type": kind, **payload}) + "\n"


def mock_answer(q: Question) -> str:
    topic = " ".join([t.content for t in q.history if t.role == "user"] + [q.question])
    if "2x + 3" in topic:
        return ("양변에서 3을 빼 보세요. 어떤 식이 남나요?" if q.mode == "힌트" else
                "양변에서 3을 빼면 2x = 8이에요. 양변을 2로 나누면 x = 4예요. 검산하면 2 × 4 + 3 = 11이에요.")
    return "문제의 조건을 하나씩 찾아볼까요?" if q.mode == "힌트" else "서버 모의 답변이에요. 조건을 정리하고 핵심 개념을 적용한 다음 결과를 확인해 보세요."


async def generate(q: Question, provider: str):
    """연결 종료 시 SDK 스트림을 닫고 토큰 수와 종료 상태만 기록한다."""
    request_id = uuid4().hex
    status = "cancelled"
    tokens_in = tokens_out = None
    try:
        if provider == "mock":
            tokens_in = tokens_out = 0
            answer = mock_answer(q)
            for i in range(0, len(answer), 4):
                await asyncio.sleep(0.09)
                yield line("delta", text=answer[i:i + 4])
        else:
            mode_rule = ("힌트 모드입니다. 최종 정답이나 이를 드러내는 검산 없이 다음 한 단계만 유도하세요."
                         if q.mode == "힌트" else "풀이 모드입니다. 개념, 풀이, 결론을 설명하세요.")
            turns = [t.model_dump() for t in q.history] + [{"role": "user", "content": q.question}]
            async with asyncio.timeout(90), openai.AsyncOpenAI(max_retries=0, timeout=45) as client:
                stream = await client.responses.create(model=os.environ["OPENAI_MODEL"], instructions=instructions + "\n" + mode_rule,
                                                       input=turns, max_output_tokens=max_output, store=False, stream=True)
                async with stream:
                    completed = False
                    async for event in stream:
                        if event.type in ("response.output_text.delta", "response.refusal.delta"):
                            yield line("delta", text=event.delta)
                        elif event.type in ("response.completed", "response.incomplete", "response.failed"):
                            usage = event.response.usage
                            if usage:
                                tokens_in, tokens_out = usage.input_tokens, usage.output_tokens
                            if event.type != "response.completed":
                                raise RuntimeError("incomplete")
                            completed = True
                            break
                        elif event.type == "error":
                            raise RuntimeError("upstream")
                    if not completed:
                        raise RuntimeError("interrupted")
        status = "completed"
        yield line("done")
    except (TimeoutError, openai.APITimeoutError):
        status = "timeout"
        yield line("error", message="응답 시간이 초과됐어요. 다시 시도해 주세요.")
    except openai.RateLimitError:
        status = "rate_limit"
        yield line("error", message="AI 서비스 사용량 한도에 도달했어요. 잠시 후 다시 시도해 주세요.")
    except openai.APIConnectionError:
        status = "connection_error"
        yield line("error", message="AI 서비스에 연결할 수 없어요. 다시 시도해 주세요.")
    except Exception:
        status = "error"
        yield line("error", message="답변을 완료하지 못했어요. 다시 시도해 주세요.")
    finally:
        logger.info("tutor request=%s provider=%s status=%s input_tokens=%s output_tokens=%s",
                    request_id, provider, status, tokens_in, tokens_out)


@router.post("/chat")
async def chat(q: Question):
    """단일 개발 서버 전체에 분당 요청 한도를 적용한다."""
    provider = os.getenv("TUTOR_PROVIDER", "mock")
    if provider not in ("mock", "openai") or (provider == "openai" and
            not all(os.getenv(k, "").strip() for k in ("OPENAI_API_KEY", "OPENAI_MODEL"))):
        raise HTTPException(503, "튜터 서버 설정을 확인해 주세요.")
    now = monotonic()
    while recent and recent[0] <= now - 60:
        recent.popleft()
    if len(recent) >= limit:
        raise HTTPException(429, "분당 요청 한도에 도달했어요. 잠시 후 다시 시도해 주세요.")
    recent.append(now)
    return StreamingResponse(generate(q, provider), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store", "X-Tutor-Provider": provider})
