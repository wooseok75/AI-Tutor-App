import io
import json
import base64
import os
import unittest
from uuid import uuid4
from unittest.mock import patch
import wave

import av
import httpx2
import openai
from PIL import Image

from app import speech, tutor
from app.main import app


def fixture(frames=8):
    """사람의 목소리 없이 합성한 AAC 파일을 메모리에서만 사용한다."""
    output = io.BytesIO()
    with av.open(output, "w", format="mp4") as container:
        stream = container.add_stream("aac", rate=16000)
        stream.layout = "mono"
        for i in range(frames):
            f = av.AudioFrame("fltp", layout="mono", samples=1024)
            f.sample_rate = 16000
            f.pts = i * 1024
            f.planes[0].update(bytes(f.planes[0].buffer_size))
            for packet in stream.encode(f):
                container.mux(packet)
        for packet in stream.encode(None):
            container.mux(packet)
    return output.getvalue()


class SpeechTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.http = httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.http.aclose)
        self.enterContext(patch.dict(os.environ, TUTOR_PROVIDER="mock", STT_PROVIDER="mock"))
        speech.recent.clear()
        speech.seen.clear()

    async def post(self, data, **headers):
        return await self.http.post("/speech/transcriptions", content=data, headers={
            "content-type": "audio/mp4", "x-recording-id": str(uuid4()), **headers})

    async def test_audio_limits(self):
        for data, code in [(b"", 422), (b"bad", 422), (b"1234ftypinvalid", 422),
                           (bytes(speech.MAX_BYTES + 1), 413), (fixture(490), 422)]:
            self.assertEqual((await self.post(data)).status_code, code)
        wav, seconds = speech.normalize(fixture())
        with wave.open(io.BytesIO(wav)) as reader:
            self.assertEqual(reader.getframerate(), 16000)
            self.assertGreater(seconds, 0)
        self.assertEqual((await self.post(b"", **{"content-type": "text/plain"})).status_code, 415)

    async def test_mock_study_to_review(self):
        tutor.recent.clear()
        self.addCleanup(tutor.recent.clear)
        with patch.object(openai, "AsyncOpenAI") as sdk:
            transcript = (await self.post(fixture())).json()["text"]
            image = io.BytesIO()
            Image.new("RGB", (10, 10)).save(image, format="JPEG")
            edited = transcript + " 분수 1/2+1/3을 풀고 싶어요."
            response = await self.http.post("/chat", json={"question": edited, "mode":"힌트",
                "image":base64.b64encode(image.getvalue()).decode()})
            events = [json.loads(line) for line in response.text.splitlines()]
            self.assertEqual(events[-1]["type"], "done")
            answer = "".join(e["text"] for e in events if e["type"] == "delta")
            self.assertTrue(answer)
            turns = [dict(id=1,role="user",content=edited),dict(id=2,role="assistant",content=answer)]
            wrong = "1/2+1/3=2/5"
            follow = await self.http.post("/chat",json=dict(question=wrong,mode="힌트",history=turns))
            reply = "".join(e["text"] for e in map(json.loads,follow.text.splitlines()) if e["type"]=="delta")
            turns.extend([dict(id=3,role="user",content=wrong),dict(id=4,role="assistant",content=reply)])
            analysis = (await self.http.post("/analysis",json=dict(session_id=str(uuid4()),turns=turns))).json()
            self.assertEqual(analysis["evidence"][0]["message_id"],3)
            packet=dict(sources=[dict(id=3,role="user",text=wrong)],concepts=analysis["core"],evidence=[3])
            self.assertTrue((await self.http.post("/notebook/detail",json=packet)).json()["picks"])
            source=dict(question=edited,concepts=analysis["core"],weaknesses=[{"name":"통분"}],previous=[])
            pair=(await self.http.post("/practice/generate",json=source)).json()["problems"]
            source["previous"]=[p["body"] for p in pair]
            essay=(await self.http.post("/practice/generate",json=source)).json()["problems"][1]
            graded=await self.http.post("/practice/grade",json=dict(problem=essay,response=essay["answer"]))
            self.assertEqual(graded.json()["status"],"부분 정답")
            source["previous"]=["가"*48000]
            self.assertEqual((await self.http.post("/practice/generate",json=source)).status_code,413)
            sdk.assert_not_called()

    async def test_mock_deduplication_rate_and_failure(self):
        key = str(uuid4())
        data = fixture()
        with patch.dict(os.environ, STT_PROVIDER="openai"), patch.object(openai, "AsyncOpenAI") as sdk:
            self.assertEqual((await self.http.get("/speech/config")).json()["provider"], "mock")
            with patch.object(speech, "LIMIT", 2):
                response = await self.post(data, **{"x-recording-id": key})
                self.assertEqual(response.json()["provider"], "mock")
                self.assertEqual((await self.post(data, **{"x-recording-id": key})).status_code, 409)
                self.assertEqual((await self.post(data, **{"x-mock-failure": "yes"})).status_code, 503)
                self.assertEqual((await self.post(data)).status_code, 429)
            sdk.assert_not_called()

    async def test_mock_recording_on_openai_server(self):
        with patch.dict(os.environ, TUTOR_PROVIDER="openai", STT_PROVIDER="openai"), patch.object(openai, "AsyncOpenAI") as sdk:
            self.assertEqual((await self.http.get("/speech/config")).json()["provider"], "openai")
            result = await self.post(fixture(), **{"x-stt-mock": "yes", "x-stt-approved": "no"})
            self.assertEqual(result.status_code, 200)
            self.assertEqual(result.json()["provider"], "mock")
            sdk.assert_not_called()

    async def test_sdk_transport_only(self):
        data = fixture()
        terms = " · ".join(speech.TERMS)
        self.enterContext(patch.dict(os.environ, TUTOR_PROVIDER="openai", STT_PROVIDER="openai",
                                    OPENAI_API_KEY="test-only", OPENAI_STT_MODEL="gpt-transcribe"))
        self.assertEqual((await self.post(data)).status_code, 428)
        for case, code in [("success", 200), ("timeout", 504), ("offline", 502), ("empty", 422), ("quota", 429)]:
            def handler(request):
                self.assertEqual(request.url.path, "/v1/audio/transcriptions")
                for term in speech.TERMS:
                    self.assertIn(term.encode(), request.content)
                self.assertIn(b"question.wav", request.content)
                if case == "timeout":
                    raise httpx2.ReadTimeout("mock", request=request)
                if case == "offline":
                    raise httpx2.ConnectError("mock", request=request)
                return httpx2.Response(429 if case == "quota" else 200, json={"text": "" if case == "empty" else terms})
            sdk = openai.AsyncOpenAI(api_key="test-only", base_url="http://test.invalid/v1", max_retries=0,
                                     http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
            with patch.object(openai, "AsyncOpenAI", return_value=sdk):
                response = await self.post(data, **{"x-stt-approved": "yes"})
            self.assertEqual(response.status_code, code, case)
            if case == "success":
                self.assertEqual(response.json()["text"], terms)
