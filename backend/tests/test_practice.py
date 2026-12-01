import json
import base64
from io import BytesIO
from PIL import Image
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from time import time
from uuid import uuid4
import unittest
from unittest.mock import AsyncMock, patch

import httpx2
import openai
from fastapi import FastAPI, HTTPException
from app.main import app
from app import practice, tutor, web_access


class PracticeTests(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        self.enterContext(patch.dict(os.environ, TUTOR_PROVIDER="mock"))
        tutor.recent.clear()
        self.client = httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app), base_url="http://test")
        self.addAsyncCleanup(self.client.aclose)
        self.context = dict(question="1/2+1/3", concepts=[], weaknesses=[], previous=[])

    async def test_pair_reuse_context_and_grading(self):
        pair = (await self.client.post("/practice/generate", json=self.context)).json()["problems"]
        self.assertEqual([p["difficulty"] for p in pair], ["기본", "기본"])
        self.assertNotEqual(pair[0]["id"], pair[1]["id"])
        self.context.update(previous=[p["body"] for p in pair], weaknesses=[{"name":"통분"}])
        next_pair = (await self.client.post("/practice/generate", json=self.context)).json()["problems"]
        essay = next_pair[1]
        for response, status in [(essay["answer"],"부분 정답"), (essay["solution"],"정답"), ("모르겠어요","판단 보류")]:
            r = await self.client.post("/practice/grade", json=dict(problem=essay, response=response))
            self.assertEqual(r.json()["status"],status)

    async def test_refuses_unreadable_and_requires_paid_consent(self):
        for update in [dict(question=""),dict(question="사진", image="invalid")]:
            r = await self.client.post("/practice/generate",json=self.context|update)
            self.assertEqual(r.status_code,422)
        with patch.dict(os.environ,TUTOR_PROVIDER="openai"):
            self.assertEqual((await self.client.post("/practice/generate",json=self.context)).status_code,428)
            self.assertEqual((await self.client.post("/practice/grade",json={})).status_code,428)

    async def test_two_basic_problems_for_review(self):
        context = self.context | {"basic_only": True, "weaknesses": [{"name": "통분"}]}
        response = await self.client.post("/practice/generate", json=context)
        self.assertEqual(response.status_code, 200)
        problems = response.json()["problems"]
        self.assertEqual([p["difficulty"] for p in problems], ["기본", "기본"])
        self.assertTrue(all(p["concept"] == "통분" for p in problems))
        grade = await self.client.post("/practice/grade", json={"problem": problems[0], "response": problems[0]["solution"]})
        self.assertEqual(grade.json()["status"], "정답")

    async def test_invalid_audit_retries_once_only_with_reserved_demo_budget(self):
        rows=json.loads(practice.examples.read_text(encoding="utf8"))[0]
        valid=practice.Audit(sufficient_conditions=True,solution_matches=True,appropriate_prerequisites=True,answer_hidden=True)
        invalid=valid.model_copy(update={"solution_matches":False})
        passed=practice.GeneratedPair(readable=True,problems=rows,checks=[valid,valid])
        failed=passed.model_copy(update={"checks":[valid,invalid]})
        app=FastAPI()
        app.include_router(web_access.router)
        app.include_router(practice.router)
        app.add_middleware(web_access.DemoGate)
        for budget, second, expected, units in [(70,passed,200,2),(70,failed,422,2),(35,passed,429,1)]:
            with (self.subTest(budget=budget,expected=expected), TemporaryDirectory() as directory,
                patch.dict(os.environ,WEB_LEDGER_PATH=str(Path(directory)/"ledger.db"),WEB_LEDGER_DATABASE_URL="",
                    WEB_REQUIRE_POSTGRES="0",WEB_DEMO_CODE_SHA256=web_access.digest("fixture-only"),
                    WEB_DEMO_EXPIRES=str(int(time())+120),WEB_LIVE_ENABLED="1",TUTOR_PROVIDER="openai",OPENAI_API_KEY="test-only"),
                patch.object(web_access,"enabled",True),patch.object(web_access,"budget_cents",budget),
                patch.object(practice,"structured",new_callable=AsyncMock,side_effect=[failed,second]) as generate,
                self.assertLogs("uvicorn.error") as logs):
                async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app),base_url="http://test") as client:
                    session=await client.post("/demo/session",content="fixture-only")
                    headers={"Authorization":"Bearer "+session.json()["token"],"X-Demo-Request":str(uuid4()),"X-Tutor-Approved":"yes"}
                    response=await client.post("/practice/generate",json=self.context,headers=headers)
                    usage=await client.get("/demo/usage",headers=headers)
                self.assertEqual(response.status_code,expected)
                self.assertEqual(generate.await_count,units)
                self.assertEqual(usage.json()["remaining"],web_access.unit_limit-units)
                with web_access.ledger() as db:
                    self.assertEqual(db.execute("SELECT used FROM limits WHERE name='total-units'").fetchone()[0],units)
                    self.assertEqual(db.execute("SELECT used FROM limits WHERE name='reserved-cents'").fetchone()[0],35*units)
                self.assertIn("code=audit_solution_matches_2",str(logs.output))

    def test_duplicate_checks_include_image_transcription_and_near_copies(self):
        rows = json.loads(practice.examples.read_text(encoding="utf8"))[-1]
        context = practice.Context(**(self.context | {"question":"사진 속 문제", "figures":True}))
        pair = practice.Pair(readable=True,problems=rows)
        practice.validate_pair(pair,context,"점 P(1, 0), Q(4, 2), R(1, 8)을 꼭짓점으로 하는 영역을 이등분하세요.")
        for excerpt in (rows[0]["body"], "좌표평면에서 점 D(1, 2)과 C(4, 7)를 지나는 직선 DC의 기울기를 구하여라.",
                        "A(-1, 1), B(3, 5), C(0, 7)를 잇는 삼각형의 넓이를 이등분하세요."):
            with self.subTest(excerpt=excerpt), self.assertRaisesRegex(ValueError,"원본 문제 중복"):
                practice.validate_pair(pair,context,excerpt)
        altered = rows[0] | {"body":rows[0]["body"].replace("-1","-2"),"figure":None,"diagram_required":False}
        with self.assertRaisesRegex(ValueError,"생성 문제 사이 중복"):
            practice.validate_pair(practice.Pair(readable=True,problems=[rows[0],altered]),context)
        self.assertTrue(practice.too_similar("1/2 + 1/3의 값을 구하세요.",r"$\frac{1}{2}+\frac{1}{3}$"))

    def test_diagram_coordinates_conditions_and_numeric_answers(self):
        rows = json.loads(practice.examples.read_text(encoding="utf8"))[-1]
        context = practice.Context(**(self.context | {"figures":True}))
        self.assertEqual(practice.validate_figure(practice.Figure.model_validate(rows[0]["figure"]),rows[0]["body"]),1)
        self.assertEqual(practice.validate_figure(practice.Figure.model_validate(rows[1]["figure"]),rows[1]["body"]),9)
        for update, error in [
            ({"figure":None},"그림 누락"),
            ({"figure":None,"diagram_required":False,"body":"아래 그림과 같이 직선의 기울기를 구하세요."},"그림 누락"),
            ({"body":rows[0]["body"].replace("3, 5","3, 6")},"도형 조건 불일치"),
            ({"figure":rows[0]["figure"] | {"edges":[{"start":"A","end":"B","kind":"segment"}]}},"도형 조건 불일치"),
            ({"figure":rows[0]["figure"] | {"task":"none","task_points":[]}},"도형 조건 불일치"),
            ({"answer":"2"},"좌표 검산"),
        ]:
            with self.subTest(error=error), self.assertRaisesRegex(ValueError,error):
                practice.validate_pair(practice.Pair(readable=True,problems=[rows[0]|update, rows[1]]),context)

    async def test_diagram_sdk_schema_and_existing_mock_compatibility(self):
        ctx=self.context | {"figures":True,"question":"좌표평면 위 삼각형을 이등분하는 직선을 구하세요."}
        response=await self.client.post("/practice/generate",json=ctx)
        self.assertEqual(response.status_code,200)
        rows=response.json()["problems"]
        self.assertEqual([row["figure"]["task"] for row in rows],["slope","triangle_area"])
        self.assertEqual([row["difficulty"] for row in rows],["기본","기본"])
        checks=dict(sufficient_conditions=True,solution_matches=True,appropriate_prerequisites=True,answer_hidden=True)
        def handler(request):
            schema=json.loads(request.content)["text"]["format"]["schema"]
            self.assertIn("figure",schema["$defs"]["GeneratedProblem"]["required"])
            output=json.dumps(dict(readable=True,problems=rows,checks=[checks,checks],
                source_excerpt="좌표평면 위 점 P(1, 0), Q(4, 2), R(1, 8)로 된 삼각형을 이등분하세요.",
                distinct_from_source=True,distinct_from_other=True))
            return httpx2.Response(200,json={"status":"completed","output":[{"type":"message","role":"assistant",
                "content":[{"type":"output_text","text":output,"annotations":[]}]}]})
        sdk=openai.AsyncOpenAI(api_key="test-only",base_url="http://test.invalid/v1",
                              http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
        img=BytesIO()
        Image.new("RGB",(24,24)).save(img,format="JPEG")
        with patch.dict(os.environ,TUTOR_PROVIDER="openai",OPENAI_API_KEY="test-only",OPENAI_MODEL="test"), \
                patch.object(openai,"AsyncOpenAI",return_value=sdk):
            response=await self.client.post("/practice/generate",json=ctx|{"image":base64.b64encode(img.getvalue()).decode()},
                                           headers={"X-Tutor-Approved":"yes"})
        self.assertEqual(response.status_code,200)
        self.assertNotIn("source_excerpt",response.json())

    def test_rejects_invalid_generated_pairs(self):
        problems = json.loads(practice.examples.read_text(encoding="utf8"))[0]
        ctx = practice.Context(**self.context)
        for i,changes in [(0,dict(answer="9/4")), (0,dict(body=problems[1]["body"])),
                          (1,dict(choices=["a","a"])), (1,dict(answer="없음")),
                          (0,dict(body="정답: 3/4")), (1,dict(solution="")),
                          (0,dict(weakness="근거 없는 약점"))]:
            rows=problems.copy()
            rows[i]=rows[i]|changes
            with self.assertRaises(ValueError):
                practice.validate_pair(practice.Pair(readable=True,problems=rows),ctx)
        with self.assertRaises(HTTPException):
            practice.validate_pair(practice.Pair(readable=False,problems=[]),ctx)
        for unsafe in ["x","f(1)","1//2","2**99","[1]"]:
            with self.assertRaises(ValueError):
                practice.arithmetic(unsafe)

    async def test_paid_route_with_stub_checks_both_problems(self):
        rows = json.loads(practice.examples.read_text(encoding="utf8"))[0]
        check = practice.Audit(sufficient_conditions=True, solution_matches=True,
                               appropriate_prerequisites=True, answer_hidden=True)
        result = practice.GeneratedPair(readable=True, problems=rows, checks=[check,check])
        with patch.dict(os.environ,TUTOR_PROVIDER="openai",OPENAI_MODEL="test",OPENAI_API_KEY="test-only"), \
                patch.object(practice,"structured",new_callable=AsyncMock,return_value=result) as stub:
            headers = {"X-Tutor-Approved":"yes"}
            buf=BytesIO()
            Image.new("RGB",(20,20)).save(buf,format="JPEG")
            photo=base64.b64encode(buf.getvalue()).decode()
            response = await self.client.post("/practice/generate",json=self.context|{"image":photo},headers=headers)
            self.assertEqual(response.status_code,200)
            stub.assert_awaited_once()
            self.assertEqual(stub.await_args.args[-1][0]["content"][1]["type"],"input_image")
            check.solution_matches=False
            result.checks=[check,check]
            response = await self.client.post("/practice/generate",json=self.context,headers=headers)
            self.assertEqual(response.status_code,422)
            self.assertIn("1번 문제의 정답과 해설",response.json()["detail"])

    def test_latex_answers_still_require_correct_arithmetic(self):
        rows=json.loads(practice.examples.read_text(encoding="utf8"))[0]
        rows[0]["answer"]=r"$\frac{3}{4}$"
        ctx=practice.Context(**self.context)
        practice.validate_pair(practice.Pair(readable=True,problems=rows),ctx)
        rows[0]["answer"]=r"$\frac{2}{4}$"
        with self.assertRaises(ValueError):
            practice.validate_pair(practice.Pair(readable=True,problems=rows),ctx)

    async def test_truncated_and_malformed_outputs_have_distinct_errors(self):
        for status, message in [("incomplete","출력 한도"),("completed","구조화 응답 형식")]:
            def handler(req):
                return httpx2.Response(200,json={"status":status,"incomplete_details":{"reason":"max_output_tokens"},
                    "output":[{"type":"message","role":"assistant","content":[{"type":"output_text","text":"{","annotations":[]}]}]})
            sdk=openai.AsyncOpenAI(api_key="test-only",base_url="http://test.invalid/v1",
                                   http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
            with patch.dict(os.environ,TUTOR_PROVIDER="openai",OPENAI_API_KEY="test-only",OPENAI_MODEL="test"), patch.object(openai,"AsyncOpenAI",return_value=sdk):
                response=await self.client.post("/practice/generate",json=self.context,headers={"X-Tutor-Approved":"yes"})
            self.assertEqual(response.status_code,502)
            self.assertIn(message,response.json()["detail"])

    async def test_sdk_serializes_image_schema_and_practice_budget(self):
        rows=json.loads(practice.examples.read_text(encoding="utf8"))[0]
        audit=dict(sufficient_conditions=True,solution_matches=True,appropriate_prerequisites=True,answer_hidden=True)
        captured=[]
        def handler(request):
            captured.append(json.loads(request.content))
            output=json.dumps(dict(readable=True,problems=rows,checks=[audit,audit]))
            return httpx2.Response(200,json={"status":"completed","output":[{"type":"message","role":"assistant",
                "content":[{"type":"output_text","text":output,"annotations":[]}]}]})
        sdk=openai.AsyncOpenAI(api_key="test-only",base_url="http://test.invalid/v1",
                               http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
        image=BytesIO()
        Image.new("RGB",(16,16)).save(image,format="JPEG")
        with patch.dict(os.environ,TUTOR_PROVIDER="openai",OPENAI_API_KEY="test-only",OPENAI_MODEL="text-test",
                        OPENAI_VISION_MODEL="vision-test",PRACTICE_MODEL="",PRACTICE_OUTPUT_TOKENS="3200"), \
                patch.object(openai,"AsyncOpenAI",return_value=sdk):
            response=await self.client.post("/practice/generate",json=self.context|{
                "image":base64.b64encode(image.getvalue()).decode()},headers={"X-Tutor-Approved":"yes"})
        self.assertEqual(response.status_code,200)
        self.assertEqual(len(response.json()["problems"]),2)
        self.assertEqual(captured[0]["model"],"vision-test")
        self.assertEqual(captured[0]["max_output_tokens"],3200)
        self.assertTrue(captured[0]["text"]["format"]["strict"])
