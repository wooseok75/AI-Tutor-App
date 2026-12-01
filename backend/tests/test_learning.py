import json
import os
import unittest
from uuid import uuid4
from unittest.mock import patch

import httpx2
import openai
from app import analysis, tutor
from app.main import app


class LearningTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.http = httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.http.aclose)
        self.enterContext(patch.dict(os.environ, TUTOR_PROVIDER="mock"))
        tutor.recent.clear()
        self.turns = [{"id": 1, "role": "user", "content": "1/2+1/3=2/5"},
                      {"id": 2, "role": "assistant", "content": "조각 크기를 먼저 맞춰 보세요."}]

    def payload(self):
        return {"session_id": str(uuid4()), "turns": self.turns}

    def test_coaching_scenarios(self):
        history = [tutor.Turn(role="user", content="2x + 3 = 11")]
        for text, expected in [("통분이 뭐야?", "분수의 크기"), ("2x=8", "단계가 맞아요"),
                               ("2x=14", "오른쪽에서도 빼야"), ("x=4", "양변을 2로"),
                               ("시험 중 정답만", "시험이 끝난 뒤"), ("전체 풀이를 예시로", "직접 시도")]:
            with self.subTest(text=text):
                answer = tutor.mock_answer(tutor.Question(question=text, mode="힌트", history=history))
                self.assertIn(expected, answer)
        self.assertIn("판독할 수 없어요", tutor.mock_answer(tutor.Question(image="fixture", mode="힌트")))
        wrong = self.turns[0]["content"]
        first = tutor.mock_answer(tutor.Question(question=wrong, mode="힌트"))
        again = tutor.mock_answer(tutor.Question(question=wrong, mode="힌트", history=[tutor.Turn(role="user", content=wrong)]))
        self.assertIn("통분", first)
        self.assertIn("여섯 칸", again)

    async def test_analysis_separate_from_stream_and_deduplicated(self):
        response = await self.http.post("/chat", json={"question": self.turns[0]["content"], "mode": "힌트"})
        events = [json.loads(line) for line in response.text.splitlines()]
        self.assertTrue(events[-1]["analysisSuggested"])
        self.assertNotIn("evidence", response.text)
        body = self.payload()
        result = (await self.http.post("/analysis", json=body)).json()
        self.assertEqual(result["confidence"], "잠정적 판단")
        self.assertEqual(result["evidence"][0]["message_id"], 1)
        self.assertEqual((await self.http.post("/analysis", json=body)).status_code, 409)
        self.turns.extend([{**self.turns[0], "id": 3}, {**self.turns[1], "id": 4}])
        result = (await self.http.post("/analysis", json=body)).json()
        self.assertEqual(result["confidence"], "충분한 근거")

    async def test_no_evidence_no_diagnosis(self):
        self.turns[0]["content"] = "통분이 뭐야?"
        with patch.dict(os.environ, TUTOR_PROVIDER="openai", OPENAI_MODEL="test", OPENAI_API_KEY="test-only"):
            self.assertEqual((await self.http.post("/analysis", json=self.payload())).status_code, 428)
            with patch.object(openai, "AsyncOpenAI") as sdk:
                response = await self.http.post("/analysis", json=self.payload(), headers={"x-tutor-approved": "yes"})
                sdk.assert_not_called()
        self.assertEqual(response.json(), analysis.unknown().model_dump())

    async def test_concept_only_and_verified_correct_work_have_no_false_weakness(self):
        self.turns[0]["content"] = "괄호 전개는 어떻게 시작해요?"
        response=await self.http.post("/analysis",json=self.payload()|{"concept_only":True})
        self.assertEqual(response.json()["core"],["분배법칙"])
        self.assertFalse(response.json()["suspected"])
        self.turns[0]["content"] = "A-2(B-A)=3A-2B야?"
        with patch.dict(os.environ, TUTOR_PROVIDER="openai"), patch.object(openai,"AsyncOpenAI") as sdk:
            response=await self.http.post("/analysis",json=self.payload(),headers={"x-tutor-approved":"yes"})
            sdk.assert_not_called()
        self.assertEqual(response.json()["understood"],["분배법칙"])
        self.assertFalse(response.json()["suspected"])

    def test_unlinked_evidence_keeps_general_concept_without_weakness(self):
        turns=analysis.AnalysisRequest(**self.payload()).turns
        result=analysis.mock_analysis(turns)
        result.evidence[0].quote="does not exist"
        result.concept_review="공배수로 분모를 맞춰요."
        safe=analysis.grounded(result,turns)
        self.assertEqual(safe.core,["통분"])
        self.assertEqual(safe.concept_review,"공배수로 분모를 맞춰요.")
        self.assertFalse(safe.suspected)

    async def test_notebook_mock_and_consent(self):
        packet = {"sources": [{"id": 1, "role": "user", "text": "통분이 뭐야?"}], "concepts": [], "evidence": []}
        with patch.object(openai, "AsyncOpenAI") as sdk:
            response = await self.http.post("/notebook/detail", json=packet)
            self.assertEqual(response.json()["picks"], [{"section": "문제의 핵심", "id": 1, "quote": "통분이 뭐야?"}])
            with patch.dict(os.environ, TUTOR_PROVIDER="openai"):
                self.assertEqual((await self.http.post("/notebook/detail", json=packet)).status_code, 428)
            sdk.assert_not_called()

    async def test_notebook_returns_only_existing_passages(self):
        packet = {"sources": [{"id": 1, "role": "user", "text": "식을 적었어요."}], "concepts": [], "evidence": []}
        for section, quote, expected in [("문제의 핵심", "식을 적었어요.", 200), ("첫 어려움", "식을 적었어요.", 502),
                                        ("풀이 과정", "전체 정답을 새로 생성", 502)]:
            def handler(req):
                data = json.loads(req.content)
                self.assertEqual(data["text"]["format"]["type"], "json_schema")
                self.assertFalse(data["store"])
                out = json.dumps({"picks": [{"section": section, "id": 1, "quote": quote}]})
                return httpx2.Response(200, json={"status": "completed", "output": [{"type": "message", "role": "assistant",
                    "content": [{"type": "output_text", "text": out, "annotations": []}]}]})
            sdk = openai.AsyncOpenAI(api_key="test-only", base_url="http://test.invalid",
                                     http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
            with patch.dict(os.environ, TUTOR_PROVIDER="openai", OPENAI_API_KEY="test-only", OPENAI_MODEL="test"), patch.object(openai, "AsyncOpenAI", return_value=sdk):
                response = await self.http.post("/notebook/detail", json=packet, headers={"x-tutor-approved": "yes"})
            self.assertEqual(response.status_code, expected)

    async def test_sdk_schema_evidence_validation_and_failure(self):
        for case in ("valid", "assistant", "fabricated", "malformed", "offline"):
            seen = []
            def handler(req):
                seen.append(json.loads(req.content))
                if case == "offline":
                    raise httpx2.ConnectError("mock", request=req)
                data = analysis.mock_analysis(analysis.AnalysisRequest(**self.payload()).turns).model_dump()
                if case == "assistant":
                    data["evidence"][0]["message_id"] = 2
                if case == "fabricated":
                    data["evidence"][0]["quote"] = "없는 발화"
                output = "{" if case == "malformed" else json.dumps(data)
                return httpx2.Response(200, json={"status": "completed", "output": [{"type": "message",
                    "role": "assistant", "content": [{"type": "output_text", "text": output, "annotations": []}]}],
                    "usage": {"input_tokens": 20, "output_tokens": 30}})
            sdk = openai.AsyncOpenAI(api_key="test-only", base_url="http://test.invalid", max_retries=0,
                                     http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
            with patch.dict(os.environ, TUTOR_PROVIDER="openai", OPENAI_MODEL="test", OPENAI_API_KEY="test-only"), patch.object(openai, "AsyncOpenAI", return_value=sdk):
                response = await self.http.post("/analysis", json=self.payload(), headers={"x-tutor-approved": "yes"})
            self.assertEqual(response.status_code, 200)
            self.assertEqual(seen[0]["text"]["format"]["type"], "json_schema")
            self.assertFalse(seen[0]["store"])
            self.assertEqual(response.json()["confidence"], "잠정적 판단" if case == "valid" else "근거 부족", case)
