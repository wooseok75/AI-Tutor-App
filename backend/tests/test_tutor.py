import json
import unittest
from unittest.mock import patch

import httpx2
import openai

from app import tutor
from app.main import app


class TutorTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.client = httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)
        self.enterContext(patch.dict("os.environ", {"TUTOR_PROVIDER": "mock"}))
        tutor.recent.clear()
        self.addCleanup(tutor.recent.clear)
        self.body = {"question": "왜 그런가요?", "mode": "힌트",
                     "history": [{"role": "user", "content": "2x + 3 = 11"}]}

    async def test_context_modes_limit_validation(self):
        with patch.object(tutor, "limit", 2):
            response = await self.client.post("/chat", json=self.body)
            events = [json.loads(line) for line in response.text.splitlines()]
            answer = "".join(e.get("text", "") for e in events)
            self.assertIn("3을 빼", answer)
            self.assertNotIn("x = 4", answer)
            self.assertEqual(events[-1]["type"], "done")
            self.body["mode"] = "풀이"
            response = await self.client.post("/chat", json=self.body)
            self.assertIn("x = 4", "".join(json.loads(s).get("text", "") for s in response.text.splitlines()))
            self.assertEqual((await self.client.post("/chat", json=self.body)).status_code, 429)
        self.body["history"][0]["role"] = "system"
        self.assertEqual((await self.client.post("/chat", json=self.body)).status_code, 422)

    async def test_disconnect(self):
        stream = tutor.generate(tutor.Question(**self.body), "mock")
        await anext(stream)
        with self.assertLogs("uvicorn.error", level="INFO") as logs:
            await stream.aclose()
        self.assertIn("status=cancelled", logs.output[0])

    async def sdk_response(self, handler):
        # 실제 SDK가 직렬화와 SSE 파싱을 수행하되 네트워크는 메모리 전송기로 대체한다.
        sdk = openai.AsyncOpenAI(api_key="test-only", base_url="http://test.invalid/v1", max_retries=0,
                                 http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
        with (
            patch.dict("os.environ", {"TUTOR_PROVIDER": "openai", "OPENAI_MODEL": "test", "OPENAI_API_KEY": "test-only"}),
            patch.object(openai, "AsyncOpenAI", return_value=sdk),
        ):
            response = await self.client.post("/chat", json=self.body)
        return [json.loads(line) for line in response.text.splitlines()]

    async def test_sdk_stream_usage(self):
        def handler(req):
            body = json.loads(req.content)
            self.assertEqual(req.url.path, "/v1/responses")
            self.assertEqual(body["input"][0], self.body["history"][0])
            self.assertIn("힌트 모드", body["instructions"])
            self.assertFalse(body["store"])
            self.assertEqual(body["max_output_tokens"], tutor.max_output)
            events = [{"type": "response.output_text.delta", "delta": "힌트"},
                      {"type": "response.completed", "response": {"usage": {"input_tokens": 10, "output_tokens": 2}}}]
            sse = "".join("data: " + json.dumps(event) + "\n\n" for event in events)
            return httpx2.Response(200, headers={"Content-Type": "text/event-stream"}, text=sse)
        with self.assertLogs("uvicorn.error", level="INFO") as logs:
            events = await self.sdk_response(handler)
        self.assertEqual(events, [{"type": "delta", "text": "힌트"}, {"type": "done"}])
        self.assertIn("input_tokens=10 output_tokens=2", logs.output[-1])

    async def test_sdk_failures(self):
        def timeout(req):
            raise httpx2.ReadTimeout("private detail", request=req)

        def disconnected(req):
            raise httpx2.ConnectError("private detail", request=req)

        for handler, expected in [(timeout, "시간"), (disconnected, "연결"),
                                  (lambda req: httpx2.Response(429, text="private detail"), "한도"),
                                  (lambda req: httpx2.Response(500, text="private detail"), "완료")]:
            events = await self.sdk_response(handler)
            self.assertEqual(events[0]["type"], "error")
            self.assertIn(expected, events[0]["message"])
            self.assertNotIn("private detail", str(events))
