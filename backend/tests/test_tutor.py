import json
import base64
from io import BytesIO
import unittest
from unittest.mock import patch

import httpx2
import openai
from PIL import Image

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

    async def sdk_response(self, handler, review=None):
        def transport(req):
            body = json.loads(req.content)
            if body.get("instructions") == tutor.coach_review.REVIEW:
                if review:
                    return review(body)
                return self.review_result("step")
            return handler(req)
        # 실제 SDK가 직렬화와 SSE 파싱을 수행하되 네트워크는 메모리 전송기로 대체한다.
        sdk = openai.AsyncOpenAI(api_key="test-only", base_url="http://test.invalid/v1", max_retries=0,
                                 http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(transport)))
        with (
            patch.dict("os.environ", {"TUTOR_PROVIDER": "openai", "OPENAI_MODEL": "test", "OPENAI_API_KEY": "test-only"}),
            patch.object(openai, "AsyncOpenAI", return_value=sdk),
        ):
            response = await self.client.post("/chat", json=self.body, headers={"x-tutor-approved": "yes", "x-coach-policy": tutor.coach_review.VERSION})
        self.assertEqual(response.status_code, 200)
        return [json.loads(line) for line in response.text.splitlines()]

    @staticmethod
    def review_result(decision, quote="", replacement="", title="", reason=None):
        verdict = {"decision": decision, "student_quote": quote, "replacement": replacement,
                   "reason": reason or {"step": "single_step", "confirm": "student_answer", "block": "answer_leak"}[decision]}
        if title is not None:
            verdict["study_title"] = title
        return httpx2.Response(200, json={"status":"completed", "output":[{"type":"message",
            "role":"assistant", "content":[{"type":"output_text","text":json.dumps(verdict),"annotations":[]}]}]})

    @staticmethod
    def generation_result(draft):
        events = [{"type": "response.output_text.delta", "delta": draft},
                  {"type": "response.completed", "response": {"usage": None}}]
        return httpx2.Response(200, headers={"content-type": "text/event-stream"},
                               text="".join("data: " + json.dumps(event) + "\n\n" for event in events))

    async def test_single_step_with_quote_and_optional_title(self):
        self.body = {"question": "1/2 + 1/3을 어떻게 풀어야 할지 모르겠어.", "mode": "힌트"}
        hint = "분모가 다르면 같은 크기의 조각끼리 더하도록 통분해요. 2와 3의 공배수 하나를 찾아볼까요?"
        for quote, title in [("1/2 + 1/3", "분수의 덧셈과 통분"), (" ", ""), ("1/2 + 1/3", None)]:
            with self.subTest(quote=quote, title=title), self.assertLogs("uvicorn.error") as logs:
                events = await self.sdk_response(lambda _: self.generation_result(hint),
                    lambda _: self.review_result("step", quote=quote, title=title))
                done = {"type": "done", **({"studyTitle": title} if title else {})}
                self.assertEqual(events, [{"type": "delta", "text": hint}, done])
                self.assertNotIn("review_withheld", str(logs.output))

    async def test_checked_intermediate_math_cannot_publish_conflicting_draft(self):
        contradictory = "아니요, 두 식은 달라요. 그런데 A-2(B-A)=3A-2B예요."
        for statement, correct, concept in [
            ("A-2(B-A) = 3A-2B야?", True, "부호가 양수가"),
            ("A-2(B-A) = -A-2B", False, "항의 부호"),
            ("1/2+1/3=2/5", False, "공배수"),
            ("2x+3=7에서 2x=4", True, "해가 같아요"),
        ]:
            self.body = {"question":statement,"mode":"힌트"}
            def review(body):
                checked = body["input"][-1]["content"]
                self.assertIn(concept,checked)
                self.assertIn("식이 맞아요" if correct else "같지 않아요",checked)
                return self.review_result("step")
            with self.subTest(statement=statement):
                events = await self.sdk_response(lambda _:self.generation_result(contradictory),review)
                self.assertEqual([e["type"] for e in events],["delta","done"])
                self.assertNotIn(contradictory,str(events))
        self.body = {"question":"좌표가 왜 이렇죠?","mode":"힌트"}
        events = await self.sdk_response(lambda _:self.generation_result(contradictory),
            lambda _:self.review_result("block",reason="inconsistent",replacement="설명을 다시 볼까요?"))
        self.assertEqual([event["type"] for event in events],["error"])

    async def test_photo_hint_and_followup_keep_geometry_and_replace_generic_draft(self):
        photo = self.photo()
        generic = "먼저 문제에서 구해야 하는 것과 주어진 조건 하나를 연결해 볼까요?"
        hint = "넓이를 이등분하는 직선을 찾으려면 먼저 AC와 y축이 만나는 위치가 필요해요. A와 C의 y좌표 차이를 x좌표 차이로 나눠 기울기를 구해 볼까요?"
        self.body = {"question": "뭐를 먼저 시작해야 할까?", "mode": "힌트", "image": photo}
        def generate(req):
            body = json.loads(req.content)
            self.assertIn("x=0", body["instructions"])
            self.assertIn("첨부 문제 사진은", body["instructions"])
            self.assertEqual(sum(isinstance(t["content"], list) for t in body["input"]), 1)
            return self.generation_result(generic)
        def review(body):
            self.assertIn("block/ungrounded", body["instructions"])
            self.assertEqual(body["input"][-1]["content"], generic)
            return self.review_result("block", replacement=hint, reason="ungrounded")
        events = await self.sdk_response(generate, review)
        self.assertEqual(events[0], {"type": "delta", "text": hint})
        self.body = {"question": "기울기를 구하는 법을 아직 모르겠어요.", "mode": "힌트", "history": [
            {"role": "user", "content": "뭐를 먼저 시작해야 할까?", "image": photo},
            {"role": "assistant", "content": hint},
        ]}
        next_hint = "기울기는 오른쪽으로 간 거리당 위로 얼마나 이동했는지예요. 먼저 C의 y좌표에서 A의 y좌표를 빼 볼까요?"
        def followup(req):
            body = json.loads(req.content)
            self.assertEqual(body["input"][0]["content"][1]["type"], "input_image")
            self.assertIn("기울기", body["input"][1]["content"])
            self.assertEqual(body["input"][-1]["content"], self.body["question"])
            return self.generation_result(next_hint)
        events = await self.sdk_response(followup, lambda _: self.review_result("step"))
        self.assertEqual(events[0], {"type": "delta", "text": next_hint})
        events = await self.sdk_response(generate)
        self.assertEqual([e["type"] for e in events], ["error"])

    def test_mock_first_steps_and_smaller_followup(self):
        for question, expected, answer in [
            ("1/2 + 1/3을 어떻게 풀까요?", "공배수", "5/6"),
            ("2x²-4x+2=0을 어떻게 풀까요?", "양변을 2로", "x=1"),
        ]:
            with self.subTest(question=question):
                hint = tutor.mock_answer(tutor.Question(question=question, mode="힌트"))
                self.assertIn(expected, hint)
                self.assertNotIn(answer, hint)
        followup = tutor.Question(question="모르겠어요.", mode="힌트", history=[
            {"role": "user", "content": "1/2 + 1/3을 어떻게 풀까요?"}])
        self.assertIn("2, 4, 6", tutor.mock_answer(followup))

    async def test_withheld_logs_only_fixed_reason_codes(self):
        question = "비공개 질문 1/2 + 1/3을 어떻게 풀까요?"
        self.body = {"question": question, "mode": "힌트"}
        draft = "비공개 초안: 최종 답은 5/6이에요."
        for candidate, decision, fields, code in [
            (draft, "step", {"reason": "answer_leak"}, "decision_reason_mismatch"),
            (draft, "block", {}, "replacement_missing"),
            (draft, "block", {"replacement": draft}, "replacement_unchanged"),
            (draft, "block", {"reason": "unsafe", "replacement": "비공개 대체 힌트"}, "unsafe"),
            (draft, "confirm", {"quote": "5/6"}, "confirm_quote_not_found"),
            (draft, "step", {"reason": "비공개 비정상 필드"}, "invalid_verdict"),
            (" ", "step", {}, "empty_draft"),
            ("먼저 문제에서 구해야 하는 것과 주어진 조건 하나를 연결해 볼까요?", "step", {}, "canned_hint"),
            (draft, "block", {"reason":"ungrounded", "replacement":"먼저 문제에서 구해야 하는 것과 주어진 조건 하나를 연결해 볼까요?"}, "canned_replacement"),
        ]:
            with self.subTest(code=code), self.assertLogs("uvicorn.error") as logs:
                events = await self.sdk_response(lambda _: self.generation_result(candidate),
                    lambda _: self.review_result(decision, title="비공개 제목", **fields))
                self.assertEqual([e["type"] for e in events], ["error"])
                output = "\n".join(logs.output)
                self.assertIn("status=review_withheld", output)
                self.assertIn("code=" + code, output)
                for private in (question, draft, "비공개 대체 힌트", "비공개 제목", "비공개 비정상 필드", "test-only"):
                    self.assertNotIn(private, output)

    @staticmethod
    def photo():
        buf = BytesIO()
        exif = Image.Exif()
        exif[270] = "private metadata"
        Image.new("RGB", (80, 40), "white").save(buf, "JPEG", exif=exif)
        return base64.b64encode(buf.getvalue()).decode()

    async def test_photo_only_with_text_and_followup(self):
        photo = self.photo()
        cases = [
            {"image": photo},
            {"image": photo, "question": "3번만 풀어 줘"},
            {"image": photo, "question": "어떻게 풀지 모르겠어"},
            {"question": "그래프를 다시 봐 줘", "history": [{"role": "user", "content": "첨부한 문제 사진", "image": photo}]},
        ]
        for fields in cases:
            self.body = {"mode": "힌트", **fields}
            def handler(req):
                body = json.loads(req.content)
                self.assertEqual(body["model"], "test-vision")
                self.assertIn("해요체", body["instructions"])
                self.assertIn("첫 연산 하나", body["instructions"])
                if not self.body.get("history"):
                    self.assertIn("이번 턴은 첫 접근", body["instructions"])
                self.assertNotIn(tutor.SOLUTION, body["instructions"])
                parts = next(t["content"] for t in body["input"] if isinstance(t["content"], list))
                self.assertEqual(parts[0]["type"], "input_text")
                self.assertEqual(parts[1]["type"], "input_image")
                self.assertEqual(parts[1]["detail"], "high")
                jpg = base64.b64decode(parts[1]["image_url"].split(",", 1)[1])
                self.assertNotIn(b"private metadata", jpg)
                self.assertEqual(Image.open(BytesIO(jpg)).size, (80, 40))
                return httpx2.Response(200, headers={"content-type": "text/event-stream"},
                    text='data: {"type":"response.output_text.delta","delta":"Pick one condition from the graph."}\n\n'
                         'data: {"type":"response.completed","response":{"usage":{"input_tokens":95,"output_tokens":10}}}\n\n')
            with patch.dict("os.environ", {"OPENAI_VISION_MODEL": "test-vision"}), self.assertLogs("uvicorn.error") as logs:
                events = await self.sdk_response(handler,lambda _: self.review_result("step",title="그래프의 교점과 함수의 관계"))
            self.assertEqual(events[-1]["type"], "done")
            self.assertEqual(events[-1]["studyTitle"], "그래프의 교점과 함수의 관계")
            self.assertIn("input_tokens=95 output_tokens=10", logs.output[-1])
            self.assertNotIn(photo, str(logs.output))
        response = await self.client.post("/chat", json={"mode": "풀이", "image": photo})
        text = "".join(json.loads(s).get("text", "") for s in response.text.splitlines())
        self.assertIn("모의", text)

    async def test_photo_errors_and_paid_consent(self):
        self.body = {"mode": "풀이", "image": self.photo()}
        with patch.dict("os.environ", {"TUTOR_PROVIDER": "openai"}):
            self.assertEqual((await self.client.get("/chat/config")).json(), {"paid": True, "coachPolicy": tutor.coach_review.VERSION})
            self.assertEqual((await self.client.post("/chat", json=self.body)).status_code, 428)
        for handler in [lambda req: httpx2.Response(400, text="private image detail"),
                        lambda req: httpx2.Response(503)]:
            events = await self.sdk_response(handler)
            self.assertEqual(events[-1]["type"], "error")
            self.assertNotIn("private image detail", str(events))
        def disconnected(req):
            raise httpx2.ConnectError("offline", request=req)
        self.assertIn("연결", (await self.sdk_response(disconnected))[-1]["message"])
        invalid = {"mode": "힌트", "image": "not-a-jpeg"}
        response = await self.client.post("/chat", json=invalid)
        self.assertEqual(response.status_code, 422)
        self.assertNotIn(invalid["image"], response.text)
        with patch.object(tutor, "BODY_LIMIT", 20):
            self.assertEqual((await self.client.post("/chat", json=self.body)).status_code, 413)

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

    async def test_coach_history_and_math_transport(self):
        old = "전체 해설: 이전 최종값은 98765예요."
        self.body["history"] += [{"role":"assistant", "content":old + " 분모를 어떻게 맞출까요?"}]
        formula = "\\[\n\\iint_D x\n=\n\\frac{1}{2}\n\\]"
        def handler(req):
            body = json.loads(req.content)
            self.assertNotIn(old, str(body["input"]))
            self.assertIn("분모를 어떻게 맞출까요?", str(body["input"]))
            self.assertIn("2~5문장", body["instructions"])
            events = [{"type":"response.output_text.delta","delta":s} for s in (formula[:2], formula[2:])]
            events.append({"type":"response.completed","response":{"usage":None}})
            return httpx2.Response(200, headers={"content-type":"text/event-stream"},
                                   text="".join("data: "+json.dumps(e)+"\n\n" for e in events))
        events = await self.sdk_response(handler)
        self.assertEqual("".join(e.get("text","") for e in events), formula)

    async def test_review_before_first_visible_delta(self):
        problem = "2x²-4x+2=0을 어떻게 풀지 모르겠어."
        draft = "양변을 나누고 완전제곱식으로 바꾸면 x=1이에요."
        for question, candidate, decision, quote, visible in [
            (problem, draft, "block", "", False),
            (problem, draft, "confirm", "x=1", False),
            ("제 답은 x=1이에요.", "직접 구한 값이 맞아요.", "confirm", "x=1", True),
            ("부호를 모르겠어요.", "두 수의 곱이 양수라면 부호는 어떻게 될까요?", "step", "", True),
        ]:
            self.body = {"question":question, "mode":"힌트"}
            def generation(req):
                events = [{"type":"response.output_text.delta","delta":s} for s in (candidate[:3], candidate[3:])]
                events.append({"type":"response.completed","response":{"usage":None}})
                return httpx2.Response(200, headers={"content-type":"text/event-stream"},
                    text="".join("data: "+json.dumps(e)+"\n\n" for e in events))
            def review(body):
                self.assertEqual(body["input"][-1]["content"], candidate)
                self.assertEqual(body["input"][-2]["content"], question)
                replacement = "먼저 양변에 공통으로 들어 있는 수를 확인해 볼까요?" if decision == "block" else ""
                return self.review_result(decision, quote, replacement)
            events = await self.sdk_response(generation, review)
            self.assertEqual([e["text"] for e in events if e["type"]=="delta"],
                             [candidate] if visible else
                             ["먼저 양변에 공통으로 들어 있는 수를 확인해 볼까요?"] if decision == "block" else [])
            if not visible and decision == "confirm":
                self.assertEqual(events[-1]["type"], "error")
        events = await self.sdk_response(generation, lambda _: httpx2.Response(503))
        self.assertEqual([e["type"] for e in events], ["error"])
        with patch.dict("os.environ", TUTOR_PROVIDER="openai", OPENAI_API_KEY="test", OPENAI_MODEL="test"):
            res = await self.client.post("/chat", json=self.body, headers={"x-tutor-approved":"yes"})
            self.assertEqual(res.status_code, 428)

    def test_analysis_trigger(self):
        for text in ("어떻게 풀지 모르겠어", "x=2일 때 이 개념 설명해 줘", "정답만 알려 줘"):
            self.assertFalse(tutor.attempted(text))
        for text in ("1/2+1/3=2/5", "양변에서 3을 뺐는데", "이제 이해했어요"):
            self.assertTrue(tutor.attempted(text))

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
