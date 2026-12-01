# Render에서 발표용 실제 AI 준비

기존 ai-tutor-web Static Site와 HTTPS 주소를 유지한다. 같은 주소를 쓰면 브라우저의 학습 기록과 오답노트가 그대로 열린다. 앱에는 계정이나 Google 로그인을 추가하지 않는다. 무료 모의 체험은 브라우저에서 작동한다.

## 발표 버전 업데이트와 시연

1. Render에서 ai-tutor-presentation-api를 먼저 최신 feature/web-support 커밋으로 수동 배포한다. /health와 /demo/status를 확인한 뒤 같은 커밋으로 ai-tutor-web을 수동 배포한다. 기존 환경 변수와 원장은 유지한다.
2. 무료 시연은 홈의 힌트 모드에서 `1/2 + 1/3은 얼마인가요?`를 보내고, 이어 `1/2+1/3=2/5`라고 풀이를 제출한다.
3. 첫 질문을 **복습 예정**으로 표시한다. 홈의 **연습 문제** 또는 **학습 기록**에서 열면 통분을 다시 볼 이유와 실제 풀이 인용, 개념 설명을 확인할 수 있다.
4. 기본 두 문항을 풀고 채점을 확인한다. 연습이 끝나면 문제 상세에서 **학습 완료**로 바꾼다. 이전에 생성한 연습은 기존 문항 및 제출 기록과 함께 열린다.
5. 실제 AI는 마이페이지에서 승인된 체험 코드를 입력해 사용할 수 있다. 자동 제목은 힌트 답변의 기존 검토나 조건부 분석에 포함되며, 제목을 수정하면 학생이 정한 제목을 우선한다.
6. 핵심 개념 설명이 비어 있으면 학습 기록에서 요청할 수 있다. 실제 체험에서는 기존 분석 경로로 1단위를 사용한다. 출제 검산이 실패하면 원장에 1단위를 추가 예약할 수 있을 때 한 번만 재생성한다. 서버 로그의 요청 ID와 검사 코드를 함께 확인한다.

## 첫 동기화 · 실제 AI 꺼짐

1. 새 커밋을 feature/web-support에 게시한 뒤 기존 Render Blueprint에서 Manual Sync를 실행한다. 변경 미리보기에서 기존 ai-tutor-web은 업데이트, ai-tutor-presentation-api는 Free Web Service 추가인지 확인한다.
2. 기존 Blueprint를 업데이트할 때 sync: false 값은 입력 창에 나타나지 않을 수 있다. 새 API 서비스의 Environment에서 WEB_ALLOWED_ORIGINS를 직접 추가하고 기존 Static Site의 정확한 HTTPS 주소를 입력한다. 경로와 마지막 슬래시는 제외한다. 커스텀 도메인도 운영한다면 정확한 출처를 쉼표로 구분한다.
3. API는 Render의 PORT에서 실행한다. Dashboard에 표시된 API 주소의 /health가 HTTP 200, /demo/status의 live가 false인지 확인한다. POST /demo/session에 합성 코드를 보내면 503을 반환해야 한다. Static Site에는 WEB_RENDER_API_HOSTNAME이 Blueprint에서 자동 연결된다.
4. Render가 새 서비스 이름에 접미사를 붙였다면 Static Site의 Content-Security-Policy에서 connect-src에 포함된 기본 API 호스트를 실제 HTTPS 호스트로 변경한 다음 적용한다. COOP, COEP 등 나머지 헤더는 유지한다. Blueprint 재동기화 때도 이 값이 맞는지 확인한다. 기존 사이트 주소에서 무료 질문, 이미지 첨부, 새로고침과 이전 기록을 확인한다.

## 지속 원장과 무료 플랜

Render 무료 Web Service의 파일은 재시작·절전·재배포로 사라질 수 있다. 기존 로컬 SQLite 원장은 개발 테스트에만 사용한다. 공개 서버는 별도 PostgreSQL에 TLS로 연결하고, 운영자가 먼저 초기화한 원장 ID와 누적 카운터를 확인한다. 연결이 끊기거나 원장이 다르면 실제 요청을 차단한다.

발표 기간이 30일 이내면 무료 Render Postgres를 검토할 수 있다. 만료일과 TLS 호스트명 검증이 가능한 연결 주소를 확인한다. 다른 선택지는 Neon Free 등의 별도 PostgreSQL이다. 프로젝트를 새로 만들어 원장을 갈아끼우면 기존 예산을 이어받을 수 없다. 기존 원장을 유지하고, 만료·장애 시 실제 체험을 중단한다. 한도 원장에는 질문, 답변, 사진, 원본 접속 코드, API 키를 저장하지 않는다. [Render 무료 환경](https://render.com/docs/free) · [Neon 플랜](https://neon.com/pricing)

전용 빈 DB에서 SQL 콘솔 또는 psql로 [web_ledger.sql](../backend/web_ledger.sql)을 **한 번** 실행한다. 마지막 SELECT가 반환한 ID를 WEB_LEDGER_ID에 입력한다. API는 새 원장을 자동 생성하지 않는다. Render 내부 연결은 API 서비스와 DB가 같은 계정·지역에 있을 때 사용한다. Dashboard의 Internal Database URL과 WEB_LEDGER_TLS_PROFILE=render-internal을 함께 설정한다. 내부 자체 서명 인증서에는 TLS를 강제하는 require를 사용한다. External Database URL이나 다른 제공자의 URL에는 기본값 verify-full을 사용한다. [Render 내부 연결 TLS](https://render.com/docs/postgresql-creating-connecting#internal-connections)

## API Web Service에서만 입력할 값

| 이름 | 설정 |
|---|---|
| WEB_PUBLIC_DEMO | 1. Blueprint 기본값. 체험 인증과 음성 차단을 적용한다. |
| WEB_REQUIRE_POSTGRES | 1. Blueprint 기본값. |
| WEB_ALLOWED_ORIGINS | 위에서 입력한 기존 사이트의 정확한 HTTPS 출처. |
| WEB_LEDGER_DATABASE_URL | 전용 PostgreSQL 연결 문자열. Render 백엔드 Environment에만 입력한다. |
| WEB_LEDGER_TLS_PROFILE | Render Internal Database URL에서만 render-internal. 외부 연결은 기본값 verify-full. |
| WEB_LEDGER_ID | 초기화 SQL이 반환한 원장 ID. |
| OPENAI_API_KEY | 운영자가 백엔드 Environment에 입력한다. |
| OPENAI_MODEL, OPENAI_VISION_MODEL | gpt-5.4-mini. 선택 모델을 설정하는 경우 같은 모델을 사용한다. |
| WEB_DEMO_CODE_SHA256 | 발표용 무작위 접속 코드의 SHA-256 16진수 해시. 방문자에게는 원본 코드를 별도로 전달한다. |
| WEB_DEMO_EXPIRES | 코드 만료 시각의 Unix 초. 권한은 발급 후 최대 한 시간 또는 코드 만료까지다. |
| WEB_DEMO_EPOCH | 권한을 일괄 폐기할 때 새 값으로 설정한다. 누적 예산은 유지한다. |
| WEB_SESSION_UNITS, WEB_TOTAL_UNITS, WEB_BUDGET_CENTS | 세션·전체 요청 단위와 누적 비용 예약 상한. 기본값은 12, 30, 100센트다. 채팅은 검토를 포함해 2단위, 분석·출제·상세 분석·채점은 1단위다. 단위당 35센트를 보수적으로 예약한다. 실제 청구액과 남은 외부 계정 잔액은 별개다. |
| WEB_SOLUTION_PIN_SCRYPT | 실제 풀이 모드를 열 경우에만 설정한다. 16바이트 salt의 hex, 콜론, scrypt 64바이트 결과의 hex 형식이다. N=16384, r=8, p=1을 사용한다. 브라우저의 로컬 PIN과 별개다. |
| WEB_LIVE_ENABLED, TUTOR_PROVIDER | 최초에는 0, mock으로 유지한다. 원장 지속성과 서버 검증을 마친 뒤 운영자가 실제 체험을 열기로 결정하면 1, openai를 함께 적용한다. |

코드는 최소 128비트 무작위값을 사용하고 해시와 다른 곳에 비공개로 보관한다. 실제 키, DB 연결 문자열, 원본 접속 코드 및 PIN은 GitHub, 프런트 환경변수, 브라우저 저장소에 두지 않는다.

## 실제 AI를 열기 전 확인과 중단

- 무료 설정에서 허용 출처와 다른 출처로 CORS 사전 요청을 비교한다. API가 재시작된 뒤도 /health와 /demo/status를 확인한다. 기존 무료 체험과 이미지가 계속 복원되어야 한다.
- PostgreSQL SQL 콘솔에서 demo_ledger_identity의 ID와 limits의 두 누적 카운터를 확인한다. WEB_LEDGER_DATABASE_URL과 WEB_LEDGER_ID를 API에 입력하고 실제 AI 설정은 0, mock으로 유지한다. 재배포 전후 /demo/status가 live=false, ledgerReady=true인지 확인하고 DB의 ID와 카운터가 그대로인지 비교한다. 개발 자동 검사는 임시 SQLite 원장 재시작과 PostgreSQL 연결 실패·ID 불일치 차단을 모의한다. 별도의 로컬 PostgreSQL 18.3 검사에서는 동시에 예약 6개를 보내 3개만 승인했고, DB와 앱 프로세스를 재시작한 뒤도 한도 초과를 차단했다. 이 임시 루프백 검사에서는 TLS만 시험용으로 대체했다. Render에서 실제 PostgreSQL까지의 TLS 연결 검증은 공개 활성화 전에 남아 있다.
- 실제 설정을 배포하더라도 합성 코드 인증과 사용량 조회는 OpenAI를 호출하지 않는다. API 검증에서는 학생 콘텐츠를 쓰지 않는다. 실제 질문 테스트는 별도 승인 이후에 진행한다.
- 중단하려면 백엔드의 WEB_LIVE_ENABLED를 0으로 바꾸고 Save and deploy를 적용한다. 적용을 기다리지 못하는 긴급 상황에는 Web Service를 Suspend하거나 OpenAI 관리 화면에서 이 서비스 전용 키를 폐기한다. 이미 공급자에 전달된 요청까지 회수할 수는 없다.
- 발표에서는 이름·학교·얼굴이 없는 합성 문제만 사용한다. 실제 요청의 외부 전송 동의는 기능에 유지한다. HTTP 접근 로그를 끄고 학생 질문·사진을 앱 서버 로그에 기록하지 않는다. 학생에게 서비스를 열기 전 학교 운영 담당자와 국외 전송, 보유·삭제 및 문의처를 확인한다. 만 14세 미만 아동 개인정보를 처리할 계획이라면 법정대리인 동의 및 확인 절차도 별도로 검토한다. [개인정보보호위원회 안내](https://pipc.go.kr/np/cop/bbs/selectBoardArticle.do?bbsId=BS292&mCode=C050010000&nttId=10951)

## 원장 연결 진단

실제 AI를 닫은 상태에서 API 서비스를 재배포하고 /demo/status의 ledgerReady를 확인한다. false이면 Render 로그의 web_ledger 항목을 확인한다. tls_certificate는 인증서 또는 CA 검증, tls_handshake는 TLS 협상, authentication은 DB 인증, dns는 이름 확인, timeout은 시간 초과를 뜻한다. identity_mismatch이면 초기화 SQL이 반환한 원장 ID를 다시 확인한다. 로그에는 정해진 분류와 SQLSTATE만 기록한다. Internal Database URL이나 비밀번호를 로그나 채팅에 붙이지 않는다.
