# AI Tutor App

대한민국 수험생이 문제 사진 또는 텍스트 질문으로 풀이를 배우는 Android·iOS용 AI 튜터입니다. 모바일은 Expo, React Native, TypeScript를 사용하고 서버는 FastAPI와 OpenAI Responses API를 사용합니다.

## 저장소 구성

- `mobile/` — Expo 앱, 채팅 UI, 사진 촬영·편집, Markdown·LaTeX 표시
- `backend/` — FastAPI, Responses API 스트리밍, 이미지 검증과 사용량 로그
- `docs/` — 제품 요구사항, 기술 명세, Lean Canvas

제품 범위와 현재 설계는 [PRD](docs/PRD.md), [기술 명세](docs/TECHNICAL_SPEC.md), [Lean Canvas](docs/LEAN_CANVAS.md)를 참고하세요.

## 준비 사항

학습한 문제를 다시 복습하는 방법과 상세 분석 비용은 [개인 맞춤형 오답노트](docs/NOTEBOOK.md)에서 확인할 수 있습니다.

오답노트의 기본·응용 문제 풀이, 채점 범위, 모의 테스트와 비용 설정은 [유사 문제 연습](docs/PRACTICE.md)을 참고하세요.

학습 세션의 저장 구조, 기록 삭제 및 실기기 재시작 점검 방법은 [기기 내 학습 기록](docs/LEARNING_HISTORY.md)에 있습니다.

음성 질문은 채팅의 마이크로 녹음한 뒤 전사된 문장을 확인하고 전송합니다. [음성 질문 설정과 실기기 점검](docs/VOICE_QUESTIONS.md)에 모의 모드, 서버 설정, 비용 및 API 명세를 정리했습니다.

- Node.js LTS 및 npm
- Python 3.12
- Git
- Android 테스트용 Expo Go. Android Studio는 선택 사항입니다.
- 실제 AI 응답을 사용할 경우 OpenAI API 키와 Responses API에서 이용 가능한 텍스트 및 이미지 입력 모델

## 백엔드 설정

Windows PowerShell에서:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

`backend/.env`의 기본 `TUTOR_PROVIDER=mock`은 API 키 없이 모의 응답을 사용합니다. 실제 OpenAI 호출을 사용할 때에만 키를 `OPENAI_API_KEY`에 입력하고 `TUTOR_PROVIDER=openai`로 바꾸세요. `OPENAI_MODEL`에는 텍스트 모델을, `OPENAI_VISION_MODEL`에는 이미지 입력 모델을 지정합니다. 키는 백엔드 환경 파일에만 두며 Git에서 제외됩니다.

서버 실행:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8001 --no-proxy-headers
```

PC에서 <http://127.0.0.1:8001/health> 를 열어 `ok`를 확인합니다. 개발 서버는 인증이 없으므로 신뢰할 수 있는 로컬 네트워크에서만 사용하세요. 실제 호출 모드에서는 요청마다 비용 동의를 받습니다. 키와 이미지 파일은 로그에 남기지 않습니다.

## Android 앱 실행

다른 PowerShell에서:

```powershell
cd mobile
npm ci
Copy-Item .env.example .env
ipconfig
```

`mobile/.env`의 `EXPO_PUBLIC_API_BASE_URL`을 PC의 Wi-Fi IPv4 주소로 지정합니다. 예를 들면 `http://192.168.0.10:8001`입니다. 이 변수는 앱 번들에서 볼 수 있으므로 서버 주소 외 비밀값을 넣지 마세요. PC와 스마트폰을 같은 Wi-Fi에 연결합니다.

```powershell
npm.cmd start -- --go --lan --port 8082
```

Expo Go로 터미널의 QR 코드를 스캔합니다. 카메라 권한을 허용하면 문제를 촬영할 수 있으며 갤러리 선택과 미리보기 편집도 지원합니다.

## 비용 없이 테스트

백엔드 기본 모의 모드 또는 앱의 **마이페이지 → 기기 내 모의 답변**을 사용하세요. 백엔드 모의 모드는 사진 파일의 형식과 크기를 검증하고 모의 스트림을 돌려주지만 이미지 내용은 분석하지 않습니다.

## 검사 명령

```powershell
# backend 폴더에서
.\.venv\Scripts\python.exe -m unittest discover -s tests -v

# mobile 폴더에서
npx.cmd tsc --noEmit
node --test tests/*.test.mjs
npx.cmd expo export --platform android
```

실제 모델 응답 품질, 카메라 권한 대화상자, 기기별 UI는 각 모델과 기기에서 확인해야 합니다.

## Git과 환경 파일

`backend/.env`, `mobile/.env`, 가상환경, 의존성 폴더, Expo 캐시, 빌드 결과, 로그, 임시 파일은 Git에서 제외합니다. 예시 환경 파일에는 빈 API 키와 예시 서버 주소만 둡니다. 커밋 전에 다음 명령으로 제외 상태를 확인하세요.

```powershell
git check-ignore backend/.env mobile/.env backend/.venv mobile/node_modules mobile/.expo
git status --short
```

기존 커밋 이력은 유지합니다. 키가 노출된 것이 발견되면 해당 키를 폐기하고 공개 전에 이력 정리 범위를 검토해야 합니다.
