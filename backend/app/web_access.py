"""발표용 공개 서버의 인증과 사용량 예약. 공개 배포에서는 PostgreSQL에 저장한다."""
import asyncio
from contextlib import closing, contextmanager
import hashlib
import hmac
import logging
import os
import re
from pathlib import Path
import secrets
import sqlite3
from uuid import UUID
from time import time

import psycopg
from psycopg.conninfo import conninfo_to_dict
from fastapi import APIRouter, HTTPException, Request
from starlette.responses import JSONResponse

from .tutor import read_body

router = APIRouter(prefix="/demo")
logger = logging.getLogger("uvicorn.error")
enabled = os.getenv("WEB_PUBLIC_DEMO") == "1" or os.getenv("RENDER") == "true"
ROUTES = {"/chat": 2, "/analysis": 1, "/practice/generate": 1, "/practice/grade": 1,
          "/notebook/detail": 1}
unit_limit = int(os.getenv("WEB_SESSION_UNITS", "12"))
budget_cents = int(os.getenv("WEB_BUDGET_CENTS", "100"))
total_units = int(os.getenv("WEB_TOTAL_UNITS", "30"))
# 모델 입력 최대 컨텍스트/출력 제한보다 보수적인 예약액. 실제 사용 비용은 공급자가 계산한다.
cents_per_call = 35
slots = asyncio.Semaphore(2)


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def ledger_tls(dsn):
    profile = os.getenv("WEB_LEDGER_TLS_PROFILE", "verify-full")
    if profile == "verify-full":
        return {"sslmode": "verify-full", "sslrootcert": "system"}
    if profile == "render-internal" and os.getenv("RENDER") == "true":
        params = conninfo_to_dict(dsn)
        # 내부의 단일 Render 호스트만 허용하고 libpq의 우회 연결 옵션도 차단한다.
        if (dsn.startswith(("postgresql://", "postgres://"))
                and re.fullmatch(r"dpg-[a-z0-9-]+", params.get("host", ""))
                and not (params.get("hostaddr") or params.get("service")
                         or os.getenv("PGHOSTADDR") or os.getenv("PGSERVICE"))):
            return {"sslmode": "require", "sslrootcert": "",
                    "gssencmode": "disable"}
    logger.warning("web_ledger stage=configuration kind=tls_profile_rejected")
    raise HTTPException(503, "원장 TLS 설정을 확인해 주세요.")


def log_ledger_failure(stage, error):
    # 연결 오류 원문은 분류에만 사용한다. DSN, 원문, traceback은 기록하지 않는다.
    message = str(error).lower()
    state = error.sqlstate
    if "certificate" in message or "unknown ca" in message:
        kind = "tls_certificate"
    elif "ssl" in message or "tls" in message:
        kind = "tls_handshake"
    elif state in ("28P01", "28000") or "password authentication failed" in message:
        kind = "authentication"
    elif "timeout" in message:
        kind = "timeout"
    elif "could not translate host" in message:
        kind = "dns"
    elif isinstance(error, psycopg.ProgrammingError) and stage == "connect":
        kind = "connection_config"
    else:
        kind = "connection" if stage == "connect" else "database"
    safe_state = state if state and re.fullmatch(r"[0-9A-Z]{5}", state) else "-"
    logger.warning("web_ledger stage=%s kind=%s sqlstate=%s", stage, kind, safe_state)


@contextmanager
def ledger():
    dsn = os.getenv("WEB_LEDGER_DATABASE_URL")
    if dsn:
        stage = "connect"
        try:
            tls = ledger_tls(dsn)
            with psycopg.connect(dsn, connect_timeout=5, options="-c statement_timeout=5000 -c lock_timeout=3000",
                                 **tls) as db:
                stage = "transaction"
                # 모든 예약과 운영 변경을 하나의 기존 원장 행으로 직렬화한다.
                identity = db.execute("SELECT id FROM demo_ledger_identity FOR UPDATE").fetchone()
                if identity != (os.getenv("WEB_LEDGER_ID"),):
                    logger.warning("web_ledger stage=transaction kind=identity_mismatch")
                    raise HTTPException(503, "체험 원장을 확인할 수 없어요.")
                yield PostgresLedger(db)
            return
        except psycopg.Error as error:
            log_ledger_failure(stage, error)
            raise HTTPException(503, "사용량을 확인할 수 없어서 실제 AI를 잠시 중단했어요.") from None
    if os.getenv("RENDER") == "true" or os.getenv("WEB_REQUIRE_POSTGRES") == "1":
        raise HTTPException(503, "지속 사용량 저장소를 설정해 주세요.")
    path = os.environ["WEB_LEDGER_PATH"]
    with closing(sqlite3.connect(path, timeout=2)) as db, db:
        db.executescript("""
            CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, epoch TEXT, expiry INTEGER, used INTEGER, unlocked INTEGER);
            CREATE TABLE IF NOT EXISTS limits(name TEXT PRIMARY KEY, used INTEGER);
            CREATE TABLE IF NOT EXISTS requests(token TEXT, id TEXT, PRIMARY KEY(token,id));
        """)
        db.execute("BEGIN IMMEDIATE")
        yield db


class PostgresLedger:
    def __init__(self, connection):
        self.connection = connection

    def execute(self, query, params=()):
        # 쿼리는 모듈 내부의 고정 SQL만 사용한다.
        query = query.replace("?", "%s")
        if query.startswith("INSERT OR IGNORE "):
            query = query.replace("INSERT OR IGNORE ", "INSERT ", 1) + " ON CONFLICT DO NOTHING"
        return self.connection.execute(query, params)


def demo_live():
    return enabled and os.getenv("WEB_LIVE_ENABLED") == "1" and os.getenv("TUTOR_PROVIDER") == "openai"


def increment(db, name, amount, limit):
    if name not in ("total-units", "reserved-cents") or isinstance(db, sqlite3.Connection):
        db.execute("INSERT OR IGNORE INTO limits VALUES(?,0)", (name,))
    row = db.execute("UPDATE limits SET used=used+? WHERE name=? AND used+?<=?", (amount, name, amount, limit))
    if not row.rowcount:
        raise HTTPException(429, "체험 한도에 도달했어요.")


def active_session(db, request):
    token = request.headers.get("authorization", "").removeprefix("Bearer ")
    key = digest(token)
    session = db.execute("SELECT used,unlocked FROM sessions WHERE token=? AND epoch=? AND expiry>?",
                         (key, epoch(), int(time()))).fetchone()
    if int(os.getenv("WEB_DEMO_EXPIRES", "0")) <= time():
        session = None
    if not session:
        raise HTTPException(401, "유효한 체험 코드로 다시 시작해 주세요.")
    return key, session


def epoch():
    return os.getenv("WEB_DEMO_EPOCH", "1") + ":" + os.getenv("WEB_DEMO_CODE_SHA256", "")


def reserve_practice_retry(request):
    """한 요청의 첫 출제와 별도로 수정 호출 1단위를 같은 원장에 예약한다."""
    if not getattr(request.state,"demo_reserved",False) or not demo_live():
        return False
    with ledger() as db:
        token, _ = active_session(db, request)
        row = db.execute("UPDATE sessions SET used=used+1 WHERE token=? AND used+1<=?", (token, unit_limit))
        if not row.rowcount:
            raise HTTPException(429, "이 세션의 체험 한도에 도달했어요.")
        increment(db, "total-units", 1, total_units)
        increment(db, "reserved-cents", cents_per_call, budget_cents)
    return True


def validate_settings():
    if not demo_live():
        return
    if not all(re.fullmatch(r"https://[a-z0-9.-]+(?::[0-9]+)?", origin.strip())
               for origin in os.getenv("WEB_ALLOWED_ORIGINS", "").split(",")):
        raise RuntimeError("Live public demo requires an exact HTTPS browser origin.")
    now = time()
    code = os.getenv("WEB_DEMO_CODE_SHA256", "")
    if not 1 <= unit_limit <= 200 or not 1 <= total_units <= 1000 or not 35 <= budget_cents <= 35000:
        raise RuntimeError("Set a bounded public demo budget.")
    if not re.fullmatch(r"[0-9a-f]{64}", code) or int(os.getenv("WEB_DEMO_EXPIRES", "0")) <= now:
        raise RuntimeError("Public demo requires a code hash and expiry.")
    if not os.getenv("WEB_LEDGER_DATABASE_URL") or not re.fullmatch(r"[0-9a-f]{32}", os.getenv("WEB_LEDGER_ID", "")):
        raise RuntimeError("Live public demo requires its initialized PostgreSQL ledger.")
    if not os.getenv("OPENAI_API_KEY") or os.getenv("OPENAI_MODEL") != "gpt-5.4-mini":
        raise RuntimeError("Live public demo requires the API key and the budgeted model.")
    for name in ("OPENAI_MODEL", "OPENAI_VISION_MODEL", "NOTEBOOK_MODEL", "PRACTICE_MODEL"):
        if os.getenv(name) and os.environ[name] != "gpt-5.4-mini":
            raise RuntimeError("Public demo permits only the budgeted model.")
    validate_ledger()


def validate_ledger():
    with ledger() as db:
        if db.execute("SELECT count(*) FROM limits WHERE name IN ('total-units','reserved-cents')").fetchone() != (2,):
            logger.warning("web_ledger stage=transaction kind=missing_counters")
            raise RuntimeError("Public demo ledger counters are missing.")
        db.execute("SELECT token FROM sessions LIMIT 0")
        db.execute("SELECT id FROM requests LIMIT 0")


@router.get("/status")
def status():
    ready = False
    if os.getenv("WEB_LEDGER_DATABASE_URL") and os.getenv("WEB_LEDGER_ID"):
        try:
            validate_ledger()
            ready = True
        except (HTTPException, RuntimeError):
            pass
    return JSONResponse({"live": demo_live() and ready, "ledgerReady": ready}, headers={"Cache-Control": "no-store"})


@router.post("/session")
async def create_session(request: Request):
    if not demo_live():
        raise HTTPException(503, "현재 실제 AI 체험이 닫혀 있어요.")
    code = (await read_body(request, 128)).decode("ascii", errors="replace").strip()
    now = int(time())
    code_hash = os.environ["WEB_DEMO_CODE_SHA256"]
    expected_expiry = int(os.environ["WEB_DEMO_EXPIRES"])
    with ledger() as db:
        # 잘못된 시도도 커밋해 분당 인증 시도를 서버 전체에서 제한한다.
        increment(db, "login:"+str(now//60), 1, 12)
        if now >= expected_expiry or not hmac.compare_digest(digest(code), code_hash):
            invalid = True
        else:
            invalid = False
            increment(db, "issue:"+epoch(), 1, 40)
            token = secrets.token_urlsafe(32)
            expiry = min(now+3600, expected_expiry)
            db.execute("INSERT INTO sessions VALUES(?,?,?,0,0)", (digest(token), epoch(), expiry))
    if invalid:
        raise HTTPException(401, "체험 코드가 올바르지 않거나 만료됐어요.")
    return JSONResponse({"token":token,"remaining":unit_limit,"expires":expiry}, headers={"Cache-Control":"no-store"})


@router.get("/usage")
async def usage(request: Request):
    if not demo_live():
        raise HTTPException(503, "현재 실제 AI 체험이 닫혀 있어요.")
    with ledger() as db:
        _, (used, _) = active_session(db, request)
    return JSONResponse({"remaining":max(0,unit_limit-used)}, headers={"Cache-Control":"no-store"})


class DemoGate:
    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        route = scope.get("path", "").rstrip("/")
        if scope["type"] == "http" and route.startswith("/speech/"):
            return await JSONResponse({"detail":"웹 체험에서는 음성 입력을 제공하지 않아요."},404)(scope,receive,send)
        if not (scope["type"] == "http" and scope["method"] == "POST" and route in ROUTES):
            return await self.app(scope, receive, send)
        if slots.locked():
            return await JSONResponse({"detail":"다른 요청이 처리 중이에요."},429)(scope,receive,send)
        async with slots:
            request = Request(scope)
            try:
                if request.headers.get("authorization") and not demo_live():
                    raise HTTPException(503, "현재 실제 AI 체험이 닫혀 있어요.")
                if os.getenv("TUTOR_PROVIDER", "mock") == "openai":
                    if not demo_live():
                        raise HTTPException(503, "현재 실제 AI 체험이 닫혀 있어요.")
                    await asyncio.to_thread(self.reserve, request, ROUTES[route])
            except HTTPException as error:
                return await JSONResponse({"detail":error.detail}, error.status_code)(scope,receive,send)
            await self.app(scope, receive, send)

    @staticmethod
    def reserve(request, units):
        request_id = request.headers.get("x-demo-request", "")
        try:
            request_id = str(UUID(request_id))
        except ValueError:
            raise HTTPException(400, "유효한 요청 식별자가 필요해요.") from None
        with ledger() as db:
            token, (used, unlocked) = active_session(db, request)
            if used + units > unit_limit:
                raise HTTPException(429, "이 세션의 체험 한도에 도달했어요.")
            row = db.execute("INSERT OR IGNORE INTO requests VALUES(?,?)", (token, request_id))
            if not row.rowcount:
                raise HTTPException(409, "이미 접수된 요청이에요.")
            row = db.execute("UPDATE sessions SET used=used+? WHERE token=? AND used+?<=?",
                             (units,token,units,unit_limit))
            if not row.rowcount:
                raise HTTPException(429, "이 세션의 체험 한도에 도달했어요.")
            increment(db, "total-units", units, total_units)
            increment(db, "reserved-cents", cents_per_call*units, budget_cents)
            request.state.demo_solution_allowed = bool(unlocked)
            request.state.demo_reserved = True


@router.post("/end")
async def end(request: Request):
    if not demo_live():
        raise HTTPException(503, "현재 실제 AI 체험이 닫혀 있어요.")
    with ledger() as db:
        token, _ = active_session(db, request)
        db.execute("DELETE FROM sessions WHERE token=?", (token,))
    return {"ended":True}


@router.post("/lock")
async def lock(request: Request):
    if not demo_live():
        raise HTTPException(503, "현재 실제 AI 체험이 닫혀 있어요.")
    with ledger() as db:
        token, _ = active_session(db, request)
        db.execute("UPDATE sessions SET unlocked=0 WHERE token=?", (token,))
    return {"locked":True}


@router.post("/solution")
async def unlock(request: Request):
    if not demo_live():
        raise HTTPException(503, "현재 실제 AI 체험이 닫혀 있어요.")
    pin = (await read_body(request, 32)).decode("ascii", errors="replace")
    verifier = os.getenv("WEB_SOLUTION_PIN_SCRYPT", "")
    with ledger() as db:
        token, _ = active_session(db, request)
        increment(db, "unlock:"+str(int(time())//60), 1, 5)
    salt, sep, expected = verifier.partition(":")
    if (not sep or not re.fullmatch(r"[0-9a-f]{32}", salt) or not re.fullmatch(r"[0-9a-f]{128}", expected)
            or len(pin)!=6 or not pin.isascii() or not pin.isdecimal()):
        raise HTTPException(403, "풀이 모드 승인 정보를 확인해 주세요.")
    hashed = hashlib.scrypt(pin.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()
    if not hmac.compare_digest(hashed, expected):
        raise HTTPException(403, "풀이 모드 승인 정보를 확인해 주세요.")
    with ledger() as db:
        token, _ = active_session(db, request)
        db.execute("UPDATE sessions SET unlocked=1 WHERE token=?", (token,))
    return {"unlocked":True}
