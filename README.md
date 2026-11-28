# AI 튜터

대한민국 수험생이 사진·텍스트·음성으로 문제를 질문하고, 한 단계씩 직접 풀어 보는 모바일 앱입니다. 학습 세션을 다시 열거나 오답노트에서 근거 대화를 확인하고 기본·응용 문제를 풀 수 있습니다.

팀원은 [인수인계 문서](docs/HANDOFF.md)에서 UI 파일 지도, APK 준비 절차, 검증 범위를 확인하세요. 제품 요구사항과 API 계약, 사업 가설은 [PRD](docs/PRD.md), [기술 명세](docs/TECHNICAL_SPEC.md), [Lean Canvas](docs/LEAN_CANVAS.md)에 있습니다.

## 처음 실행하기 · Windows PowerShell

Python 3.12, Git, Node.js와 npm, SDK 58 호환 Expo Go를 준비합니다. 최종 자동 검사 환경은 Node.js 26.13.1과 npm 11.20.0입니다. 아래 명령은 저장소 루트에서 시작합니다. 두 터미널을 사용하세요.

**터미널 1 · FastAPI**

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
if (!(Test-Path .env)) { Copy-Item .env.example .env }
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8001 --no-proxy-headers
```

PC에서 `http://127.0.0.1:8001/health`를 열면 `{"status":"ok"}`가 표시됩니다. `/chat/config`에서 제공자 과금 여부와 과외 정책 버전 `one-step-review-v1`을 확인합니다. 서버 코드나 환경 설정을 변경하면 서버를 재시작하세요.

**터미널 2 · 모바일**

```powershell
cd mobile
npm.cmd ci
if (!(Test-Path .env)) { Copy-Item .env.example .env }
ipconfig
```

`mobile/.env`에서 `EXPO_PUBLIC_API_BASE_URL=http://192.168.0.10:8001`의 예시 주소를 PC의 Wi-Fi IPv4로 바꿉니다. 같은 Wi-Fi에 연결된 스마트폰 브라우저에서 그 주소의 `/health`가 열리는지 먼저 확인하세요. 접속이 안 되면 PC의 사설 네트워크 방화벽과 Wi-Fi 기기 간 연결을 확인합니다.

```powershell
npm.cmd start -- --go --lan --port 8082
```

Expo Go에서 QR 코드를 스캔합니다. 서버 주소를 바꾸면 Expo 개발 서버를 재시작하고 앱을 다시 로드하세요.

## 키 없이 개발하기

- **기기 내 모의 답변**은 마이페이지에서 켭니다. 서버 없이 화면과 학습 기록 흐름을 확인할 수 있습니다.
- **서버 모의 모드**는 두 제공자를 `mock`으로 둔 뒤 기기 내 모의를 끄면 됩니다. 사진·음성 업로드와 서버 응답 경로를 비용 없이 점검합니다. 모의 응답은 실제 이미지 판독이나 전사 품질을 나타내지 않습니다.
- **실제 연결**에는 백엔드의 `OPENAI_API_KEY`, `OPENAI_MODEL`, 사진용 `OPENAI_VISION_MODEL`과 `TUTOR_PROVIDER=openai`가 필요합니다. 유료 전사는 `STT_PROVIDER=openai`와 접근 가능한 `OPENAI_STT_MODEL`을 사용합니다. 프로젝트를 처음 내려받으면 모의 모드로 실행하세요.

최초 유료 채팅 동의는 기기에 저장하고 마이페이지에서 철회합니다. 과외는 생성과 공개 전 검토에 최대 2회, 풀이는 생성 1회 호출합니다. 학생 풀이 분석 조건에 해당하면 별도 분석이 최대 1회 추가됩니다. 전사와 오답노트 상세 분석, 연습 생성·AI 채점은 별도 비용 경로입니다. 키는 서버 환경에만 둡니다.

## 회귀 검사

```powershell
# backend 폴더
.\.venv\Scripts\python.exe -m unittest discover -s tests -v

# mobile 폴더
npx.cmd --no-install tsc --noEmit --noUnusedLocals --noUnusedParameters
node --test tests/*.test.mjs
npx.cmd --no-install expo export --platform android
```

마지막 명령은 Android용 JavaScript 번들을 생성합니다. 스마트폰에 설치할 APK는 별도 빌드가 필요합니다. [APK 인수인계](docs/HANDOFF.md)
