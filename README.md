# AI 튜터

대한민국 수험생을 위한 모바일 AI 튜터 프로젝트입니다. 1단계에서는 `mobile/`의 Expo 시작 화면과 `backend/`의 FastAPI 상태 확인 경로를 실행할 수 있습니다.

## Windows에서 모바일 앱 실행

프로젝트 루트에서 PowerShell을 열고 실행합니다. 검증한 환경은 Node.js 26.13.1, npm 11.20.0, Expo SDK 58입니다.

```powershell
cd mobile
npm.cmd ci
npm.cmd start -- --go --lan
```

PC와 Android 휴대폰을 같은 Wi-Fi에 연결한 뒤 Expo Go에서 터미널의 QR 코드를 스캔합니다. 시작 화면에는 **AI 튜터**와 **개발 환경이 준비되었습니다.**가 표시됩니다. 연결 주소를 직접 입력할 때는 `exp://<PC의 Wi-Fi IPv4 주소>:8081`을 사용합니다. SDK 불일치가 표시되면 [Expo Go 다운로드](https://expo.dev/go)에서 Android와 SDK 58을 선택합니다. 서버는 해당 터미널에서 Ctrl+C로 종료합니다.

## Windows에서 백엔드 실행

프로젝트 루트에서 두 번째 PowerShell을 엽니다. Python 3.12를 사용합니다.

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

이미 설치한 경우 마지막 줄만 실행합니다. 다른 터미널에서 `Invoke-RestMethod http://127.0.0.1:8000/health`를 실행하면 `status`가 `ok`로 반환됩니다. 현재 시작 화면은 서버 연결이나 API 키 없이 열립니다. 모바일의 공개 환경 변수에는 서버 주소만 넣고, 향후 OpenAI 키와 모델명은 백엔드에서 설정합니다. 예시는 각 폴더의 `.env.example`에 있습니다.

## 검증

`mobile/`에서 타입 검사와 Android 배포용 번들 생성을 다시 실행할 수 있습니다.

```powershell
npx.cmd tsc --noEmit
npx.cmd expo export --platform android
```

2026-11-24 Windows에서 타입 검사, Android 번들 생성, Metro의 Android 매니페스트 및 개발용 번들 응답, FastAPI의 HTTP 200 응답과 Python 패키지 의존성 검사를 확인했습니다. 사용자가 Android 실기기의 Expo Go에서 1단계 시작 화면 실행을 확인했습니다. iOS 실행은 미검증입니다.
