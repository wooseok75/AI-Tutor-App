import os
import subprocess
import sys
from pathlib import Path
from tempfile import TemporaryDirectory
from time import time
import unittest
from unittest.mock import MagicMock, patch
from uuid import uuid4

from fastapi import FastAPI, HTTPException, Request
import httpx2
import psycopg

from app import web_access


class PublicDemoTests(unittest.IsolatedAsyncioTestCase):
    async def test_auth_budget_deduplication_and_persistent_quota(self):
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {
            "WEB_LEDGER_PATH": str(Path(tmp) / "ledger.db"),
            "WEB_DEMO_CODE_SHA256": web_access.digest("fixture-only"),
            "WEB_DEMO_EXPIRES": str(int(time()) + 120),
            "TUTOR_PROVIDER": "openai",
            "WEB_LIVE_ENABLED": "1",
            "WEB_REQUIRE_POSTGRES": "0",
            "WEB_LEDGER_DATABASE_URL": "",
        }), patch.object(web_access, "enabled", True), patch.object(web_access, "budget_cents", 105):
            app = FastAPI()
            app.include_router(web_access.router)
            app.add_middleware(web_access.DemoGate)

            @app.post("/chat")
            async def fake_chat(request: Request):
                return {"solution": request.state.demo_solution_allowed}

            @app.post("/speech/transcriptions")
            async def fake_speech():
                self.fail("공개 웹 체험에서 음성 경로를 호출할 수 없어요.")

            @app.post("/analysis")
            async def fake_analysis():
                return {"ok": True}

            async with httpx2.AsyncClient(transport=httpx2.ASGITransport(app=app),base_url="http://test") as http:
                self.assertEqual((await http.post("/chat",headers={"x-demo-request":str(uuid4())})).status_code,401)
                self.assertEqual((await http.post("/demo/session",content="incorrect")).status_code,401)
                session = await http.post("/demo/session",content="fixture-only")
                self.assertEqual(session.status_code, 200)
                headers = {"Authorization":"Bearer "+session.json()["token"], "X-Demo-Request":str(uuid4())}
                self.assertEqual((await http.post("/chat",headers=headers)).json(), {"solution":False})
                self.assertEqual((await http.post("/chat",headers=headers)).status_code,409)
                self.assertEqual((await http.post("/speech/transcriptions",headers=headers)).status_code,404)
                self.assertEqual((await http.get("/demo/usage",headers=headers)).json()["remaining"],web_access.unit_limit-2)
                headers["X-Demo-Request"] = str(uuid4())
                self.assertEqual((await http.post("/analysis",headers=headers)).status_code,200)
                headers["X-Demo-Request"] = str(uuid4())
                self.assertEqual((await http.post("/analysis",headers=headers)).status_code,429)
                restart = """
import sys
from uuid import uuid4
from fastapi import HTTPException, Request
from app.web_access import DemoGate, active_session, ledger
token = sys.stdin.readline().strip()
headers = [(b"authorization", token.encode()), (b"x-demo-request", str(uuid4()).encode())]
request = Request({"type": "http", "headers": headers})
with ledger() as db:
    _, (used, _) = active_session(db, request)
    assert used == 3
try:
    DemoGate.reserve(request, 1)
except HTTPException as exc:
    assert exc.status_code == 429
else:
    raise AssertionError("budget was reset")
"""
                subprocess.run([sys.executable, "-c", restart], input=headers["Authorization"],
                               text=True, check=True, timeout=15,
                               env={**os.environ, "WEB_BUDGET_CENTS":"105", "WEB_SESSION_UNITS":"12",
                                    "WEB_TOTAL_UNITS":"30"})
                with patch.dict(os.environ, WEB_REQUIRE_POSTGRES="1"):
                    self.assertEqual((await http.post("/analysis",headers=headers)).status_code,503)
                with patch.dict(os.environ, WEB_LIVE_ENABLED="0"):
                    self.assertEqual((await http.post("/analysis",headers=headers)).status_code,503)
                    self.assertEqual((await http.post("/demo/session",content="fixture-only")).status_code,503)
                    with patch.dict(os.environ, WEB_LEDGER_DATABASE_URL="fixture", WEB_LEDGER_ID="expected"), \
                            patch.object(web_access, "validate_ledger") as readiness:
                        self.assertEqual((await http.get("/demo/status")).json(),
                                         {"live": False, "ledgerReady": True})
                        readiness.assert_called_once()
                with patch.dict(os.environ,WEB_DEMO_EPOCH="revoked"):
                    self.assertEqual((await http.get("/demo/usage",headers=headers)).status_code,401)

    def test_cloud_ledger_requires_matching_identity_and_fails_closed(self):
        connect = MagicMock()
        connection = connect.return_value.__enter__.return_value
        connection.execute.return_value.fetchone.return_value = ("unexpected",)
        with patch.dict(os.environ, WEB_LEDGER_DATABASE_URL="fixture", WEB_LEDGER_ID="expected"), \
                patch.object(psycopg, "connect", connect):
            with self.assertRaises(HTTPException) as error, web_access.ledger():
                self.fail("unknown ledger accepted")
            self.assertEqual(error.exception.status_code, 503)
            connect.assert_called_once()
            self.assertEqual(connect.call_args.kwargs["sslmode"], "verify-full")
            connection.execute.assert_called_once_with("SELECT id FROM demo_ledger_identity FOR UPDATE")
            connect.side_effect = psycopg.OperationalError("fixture-secret")
            with self.assertRaises(HTTPException) as unavailable, web_access.ledger():
                self.fail("database failure accepted")
            self.assertEqual(unavailable.exception.status_code, 503)
            self.assertNotIn("fixture-secret", unavailable.exception.detail)
