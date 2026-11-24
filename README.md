# AI 튜터

대한민국 수험생을 위한 모바일 AI 튜터 프로젝트입니다. 현재 모바일 앱에서 홈, AI 튜터, 오답노트, 마이페이지를 이동하고 기기 안에서 모의 대화를 연습할 수 있습니다. 백엔드는 독립적으로 실행합니다.

## Windows에서 모바일 앱 실행

프로젝트 루트에서 PowerShell을 열고 실행합니다. 검증한 환경은 Node.js 26.13.1, npm 11.20.0, Expo SDK 58입니다.

```powershell
cd mobile
npm.cmd ci
npm.cmd start -- --go --lan
```

PC와 Android 휴대폰을 같은 Wi-Fi에 연결한 뒤 Expo Go에서 터미널의 QR 코드를 스캔합니다. 홈에서 **사진으로 질문하기**를 누르면 예시 수학 이미지가 첨부되고, **텍스트로 질문하기**를 누르면 질문 입력창이 열립니다. 연결 주소를 직접 입력할 때는 `exp://<PC의 Wi-Fi IPv4 주소>:8081`을 사용합니다. SDK 불일치가 표시되면 [Expo Go 다운로드](https://expo.dev/go)에서 Android와 SDK 58을 선택합니다. 서버는 해당 터미널에서 Ctrl+C로 종료합니다.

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

## 2단계 UI 확인

- 홈의 수학 또는 영어 연습 문제를 선택하고 풀이·힌트 모드를 바꿔 전송합니다. 사진 첨부 버튼은 수학 예시 카드를 사용합니다. 실제 촬영과 갤러리 선택은 4단계 범위입니다.
- 마이페이지에서 **다음 답변에서 오류 재현**을 켜고 질문을 전송합니다. **다시 시도**를 누르면 같은 질문에 모의 답변이 이어집니다.
- 작성 중 탭을 이동해도 대화가 유지됩니다. 채팅 우측 상단의 + 버튼으로 새 대화를 시작합니다. 앱 재시작 시 연습 대화는 초기화됩니다.
- 실기기에서는 키보드를 올린 상태에서 여러 줄 입력, 전송, 키보드 닫기, 하단 탭 복귀를 확인합니다.

사용자가 Android 실기기에서 2단계 홈, 탭 이동, 채팅, 모의 답변을 확인했습니다.
