"""학생의 녹음을 메모리에서 검증하고 한국어 초안만 반환한다."""
import asyncio
from collections import deque
from fractions import Fraction
from io import BytesIO
import logging
import os
from time import monotonic
from uuid import UUID
import wave

import av
import openai
from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse

from .tutor import read_body, setting

router = APIRouter(prefix="/speech")
MAX_BYTES = 2 * 1024 * 1024
LIMIT = setting("STT_REQUESTS_PER_MINUTE", 6, 60)
recent: deque[float] = deque()
seen: deque[UUID] = deque(maxlen=1024)
TERMS = ["이차방정식", "인수분해", "미분과 적분", "연쇄법칙", "삼각함수", "조건부확률", "로그함수",
         "등차수열과 등비수열", "엑스 제곱", "삼분의 일", "엑스가 영으로 갈 때의 극한"]


def normalize(raw: bytes, content_type="audio/mp4"):
    """컨테이너 길이 대신 디코딩한 샘플 수로 검사하고 메타데이터 없는 WAV를 만든다."""
    webm = content_type == "audio/webm"
    if (webm and not raw.startswith(bytes.fromhex("1a45dfa3"))) or (not webm and raw[4:8] != b"ftyp"):
        raise HTTPException(422, "AAC 형식의 M4A 녹음이 필요해요.")
    seconds = Fraction(0)
    output = BytesIO()
    try:
        with av.open(BytesIO(raw), format="webm" if webm else "mov", options={"enable_drefs": "0", "use_absolute_path": "0"}) as source:
            if len(source.streams) != 1 or source.streams[0].type != "audio" or source.streams[0].codec_context.name != ("opus" if webm else "aac"):
                raise ValueError()
            convert = av.AudioResampler(format="s16", layout="mono", rate=16000)
            with wave.open(output, "wb") as wav:
                wav.setparams((1, 2, 16000, 0, "NONE", ""))
                for frame in source.decode(audio=0):
                    seconds += Fraction(frame.samples, frame.sample_rate)
                    # AAC 마지막 프레임의 패딩은 정상적인 30초 녹음에도 포함된다.
                    if seconds > 30 + Fraction(1024, frame.sample_rate):
                        raise HTTPException(422, "30초 이내로 다시 녹음해 주세요.")
                    for pcm in convert.resample(frame):
                        samples = min(pcm.samples, 480000 - wav.getnframes())
                        wav.writeframesraw(bytes(pcm.planes[0])[:samples * 2])
                for pcm in convert.resample(None):
                    samples = min(pcm.samples, 480000 - wav.getnframes())
                    wav.writeframesraw(bytes(pcm.planes[0])[:samples * 2])
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(422, "음성을 읽을 수 없어요. 다시 녹음해 주세요.") from None
    if seconds <= 0:
        raise HTTPException(422, "빈 녹음이에요.")
    return output.getvalue(), min(30.0, float(seconds))


@router.get("/config")
def config():
    provider = os.getenv("STT_PROVIDER", "mock")
    if os.getenv("TUTOR_PROVIDER", "mock") == "mock":
        provider = "mock"
    if provider not in ("mock", "openai"):
        raise HTTPException(503, "음성인식 서버 설정을 확인해 주세요.")
    return {"provider": provider}


@router.post("/transcriptions")
async def transcribe(request: Request):
    provider = "mock" if request.headers.get("x-stt-mock") == "yes" else config()["provider"]
    if provider == "openai" and request.headers.get("x-stt-approved") != "yes":
        raise HTTPException(428, "유료 음성 전송 동의가 필요해요.")
    if provider == "openai" and not os.getenv("OPENAI_API_KEY"):
        raise HTTPException(503, "음성인식 서버 설정을 확인해 주세요.")
    content_type = request.headers.get("content-type")
    if content_type not in ("audio/mp4", "audio/webm"):
        raise HTTPException(415, "M4A 녹음을 선택해 주세요.")
    try:
        key = UUID(request.headers.get("x-recording-id", ""))
    except ValueError:
        raise HTTPException(422, "녹음 식별자가 필요해요.") from None
    now = monotonic()
    while recent and recent[0] <= now - 60:
        recent.popleft()
    if key in seen:
        raise HTTPException(409, "이미 요청한 녹음이에요.")
    if len(recent) >= LIMIT:
        raise HTTPException(429, "전사 요청이 많아요. 잠시 후 다시 녹음해 주세요.")
    recent.append(now)
    seen.append(key)
    model = os.getenv("OPENAI_STT_MODEL") or "gpt-transcribe"
    duration, status = 0.0, "error"
    try:
        audio, duration = await asyncio.to_thread(normalize, await read_body(request, MAX_BYTES), content_type)
        if provider == "mock":
            if request.headers.get("x-mock-failure") == "yes":
                raise HTTPException(503, "모의 전사 오류예요. 다시 녹음해 주세요.")
            text = "엑스가 영으로 갈 때의 극한을 어떻게 구하나요?"
        else:
            async with asyncio.timeout(25), openai.AsyncOpenAI(timeout=20, max_retries=0) as client:
                hints = {"keywords": TERMS, "languages": ["ko"]} if model == "gpt-transcribe" else {"language": "ko"}
                result = await client.audio.transcriptions.create(file=("question.wav", audio, "audio/wav"),
                                                                  model=model, **hints)
            text = result.text
        if not text or not text.strip():
            raise HTTPException(422, "말소리를 확인하지 못했어요. 다시 녹음해 주세요.")
        status = "completed"
        return JSONResponse({"text": text, "provider": provider}, headers={"Cache-Control": "no-store"})
    except (TimeoutError, openai.APITimeoutError):
        raise HTTPException(504, "음성인식 시간이 초과됐어요.") from None
    except openai.RateLimitError:
        raise HTTPException(429, "음성인식 사용 한도에 도달했어요.") from None
    except openai.APIError:
        raise HTTPException(502, "음성인식 서비스에 연결하지 못했어요.") from None
    finally:
        logging.getLogger("uvicorn.error").info("stt request=%s provider=%s model=%s seconds=%.3f status=%s",
                                                key, provider, model if provider == "openai" else "mock", duration, status)
