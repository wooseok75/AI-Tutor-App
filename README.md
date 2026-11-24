# AI 튜터

대한민국 수험생을 위한 Expo SDK 58 모바일 앱과 Python 3.12 FastAPI 서버입니다. 3단계에서는 텍스트 질문, 후속 대화, 풀이·힌트 선택, 스트리밍, 생성 취소와 재시도를 지원합니다. 사진 버튼은 고정된 연습 문제의 텍스트를 첨부합니다.

## Windows에서 서버 실행

프로젝트 루트에서 PowerShell을 열어 실행합니다. 환경 예시는 최초 설정할 때만 복사합니다.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8001 --no-proxy-headers
```

PC 브라우저에서 http://127.0.0.1:8001/health 를 열어 status가 ok인지 확인합니다. 이 서버는 로그인 없는 개발용이며 같은 신뢰된 Wi-Fi의 기기가 접근할 수 있습니다.

| backend/.env 변수 | 용도 |
|---|---|
| TUTOR_PROVIDER | 기본값 mock은 키 없이 서버가 답변을 생성합니다. openai는 실제 호출을 활성화합니다. |
| OPENAI_API_KEY | 실제 호출용 키. 백엔드에만 설정합니다. |
| OPENAI_MODEL | 계정에서 사용 가능한 Responses API 텍스트 모델 ID. 실제 호출 시 필수입니다. |
| MAX_OUTPUT_TOKENS | 요청당 최대 출력 토큰. 기본 1200, 설정 범위 1~8192. |
| REQUESTS_PER_MINUTE | 단일 서버 프로세스 전체의 최근 60초 요청 한도. 기본 12, 설정 범위 1~600. |

실제 호출 테스트를 승인한 뒤에만 키·모델을 입력하고 TUTOR_PROVIDER=openai로 변경해 서버를 재시작합니다. 빈 키 또는 모델은 503으로 처리합니다. 서버의 시작이나 /health 조회는 API 호출을 발생시키지 않습니다. 환경 변수 변경은 재시작 후 반영되며 PowerShell 환경 변수가 .env보다 우선합니다.

## Android 실기기에서 앱 실행

다른 PowerShell을 프로젝트 루트에서 엽니다.

```powershell
cd mobile
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
ipconfig
```

mobile/.env의 EXPO_PUBLIC_API_BASE_URL을 PC Wi-Fi의 IPv4 주소와 포트로 지정합니다. 예를 들어 PC가 192.168.0.10이면 http://192.168.0.10:8001 입니다. 모바일의 EXPO_PUBLIC_ 변수는 앱에 포함되므로 공개할 수 있는 서버 주소만 입력합니다.

```powershell
npm.cmd start -- --go --lan --port 8082
```

같은 Wi-Fi에서 Android Expo Go로 QR을 스캔합니다. 수동 접속 형식은 exp://<PC의 Wi-Fi IPv4>:8082 입니다. 연결이 실패하면 휴대폰 브라우저에서 PC의 /health 주소를 열고 IP, 네트워크 격리, Windows 개인 네트워크 방화벽 설정을 확인합니다. IP가 바뀌면 모바일 .env를 고치고 Expo를 재시작합니다. 개발 서버는 각 터미널에서 Ctrl+C로 종료합니다.

## 대화와 사용량

- 기본 경로는 앱 → POST /chat → 서버입니다. mock과 openai는 같은 줄 단위 JSON 스트림(delta, done, error)을 사용합니다.
- 최근 완료된 6개 질의·응답 쌍을 기기 메모리에 보관하고 다음 요청에 보냅니다. 모드 전환(기기 내/서버)과 새 대화는 전송 문맥을 초기화합니다. 생성 중 취소하면 이후 조각을 무시하고, 오류 후 재시도는 기존 질문에 답변을 다시 생성합니다.
- 마이페이지의 **기기 내 모의 답변**을 켜면 서버 없이도 연습할 수 있습니다. 이 모드에서 **다음 답변에서 오류 재현**을 켜면 재시도 UI를 테스트할 수 있습니다.
- 서버 로그에 요청 ID, 제공자, 종료 상태, 입력·출력 토큰을 기록합니다. 모의 응답은 0이며 취소·단절 등으로 제공자 usage를 받지 못하면 None입니다. 실제 요청은 store=False를 사용합니다. 앱은 질문 본문·답변·키를 사용량 로그에 기록하지 않습니다.
- 앱의 대화는 재시작하면 초기화됩니다. 요청 횟수 제한은 단일 프로세스의 메모리 기준이며 서버 재시작 시 초기화됩니다.

## 검증

backend 폴더에서 실행하는 자동 테스트는 실제 키 없이 공식 SDK와 메모리 전송기로 스트림, 문맥, 사용량, 오류, 한도와 취소 처리를 확인합니다.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```

mobile 폴더에서 타입 검사와 Android 번들을 생성합니다.

```powershell
npx.cmd tsc --noEmit
npx.cmd expo export --platform android
```

1·2단계는 사용자가 Android Expo Go에서 확인했습니다. 3단계는 PC에서 Wi-Fi 모의 엔드포인트와 Expo 개발 번들을 확인했습니다. 3단계 실기기, iOS, 실제 유료 모델의 응답 품질은 별도 검증 대상입니다.

## npm 보안 점검 (2026-11-24)

npm audit의 중간 등급 3건은 하나의 권고가 minimatch 10.2.6 → @expo/fingerprint 0.21.10 → expo 58.0.26으로 전파된 집계입니다. 신뢰할 수 없는 glob 패턴을 처리하면 CPU·메모리 소모로 도구 실행이 지연되거나 중단될 수 있습니다. 이 앱에서 확인한 경로는 프로젝트 파일의 지문을 계산하는 Expo 도구입니다. 학생의 질문 텍스트는 해당 패턴 입력으로 전달되지 않습니다. npm이 제안한 수정은 Expo 52.0.49로의 메이저 다운그레이드여서 적용하지 않았습니다. 호환되는 상위 패키지 수정판이 나오면 잠금 파일과 Android 번들을 함께 검증합니다. [보안 권고](https://github.com/advisories/GHSA-g3hv-75wg-m249)

사용자가 Android 실기기에서 실제 OpenAI 응답 생성과 키보드 입력창 수정 결과를 확인했습니다.

## Markdown·수식 표시 확인

마이페이지에서 **기기 내 모의 답변**을 켜고 새 대화에서 **수식 예시 입력 → 전송**을 선택합니다. 기존 대화에서는 `수식 예시`라고 직접 입력해도 됩니다. 예시는 여러 조각으로 전송되므로 생성 중 표시와 완료 후 표시를 같은 질문으로 확인할 수 있습니다. 긴 수식과 표는 해당 영역 안에서 좌우로 밀어 확인합니다.

튜터 답변은 markdown-it과 KaTeX로 변환해 기기의 WebView에서 MathML로 표시합니다. 외부 폰트나 CDN 연결은 필요하지 않습니다. Markdown 안의 HTML은 텍스트로 처리하며 외부 페이지 이동과 원격 리소스 로딩을 차단합니다. 인라인 코드와 코드 블록 안의 수식 문법은 원문을 유지합니다. mobile 폴더에서 `node --test tests/renderAnswer.test.mjs`로 혼합 문서, 스트리밍 경계 및 안전한 출력을 검사할 수 있습니다.
