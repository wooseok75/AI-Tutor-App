# UI/UX 및 Android 빌드 인수인계

기능 기준은 `26b5179`, 작업 브랜치는 `codex/device-feedback`이다. 원격에 이 브랜치가 게시된 **후** 아래와 같이 내려받는다. UI 담당자는 받은 기준점에서 자신의 브랜치를 만든다.

```powershell
git clone --branch codex/device-feedback https://github.com/wooseok75/AI-Tutor-App.git
cd AI-Tutor-App
git switch -c feature/ui-ux
```

## 첫 시연

1. [README의 Windows 실행 절차](../README.md)에 따라 터미널 두 개에서 FastAPI와 Expo를 시작한다. 모바일은 `npm.cmd ci`, 백엔드는 프로젝트 가상환경에서 `pip install -r requirements.txt`로 설치한다.
2. 기본 예시 설정은 서버 모의다. 폰 브라우저에서 PC 주소의 `/health`와 `/chat/config`를 연다. 서버 모의에서는 `paid=false`이고 현재 정책은 `one-step-review-v1`이다.
3. 기기 내 모의를 켜고 사진 선택 → 편집 확인 → 음성 초안 수정 → 전송 → 기록 복원 → 오답노트 → 기본·응용 문제 순서로 화면을 본다. 서버 연결을 점검할 때는 기기 내 모의를 끄고 서버 제공자 두 개를 `mock`으로 유지한다.
4. 테스트 기록을 이용해 작은 화면의 여러 줄 입력, 키보드 열기·닫기, 생성 중 취소, 실패 후 재시도, 긴 표·수식, 마이크 권한 거부를 확인한다. PIN 잠금 때에는 새 풀이, 재시도, 연습 피드백에서 정답 우회가 없는지 점검한다.

## 설정 파일

| 위치 | 팀원이 설정할 값 |
|---|---|
| `mobile/.env` | 예시 파일을 복사하고 `EXPO_PUBLIC_API_BASE_URL`을 폰에서 접근할 서버로 지정한다. 빌드 때 앱에 포함되는 공개 값이다. |
| `backend/.env` 채팅 | `TUTOR_PROVIDER`, `OPENAI_API_KEY`, `OPENAI_MODEL`, `OPENAI_VISION_MODEL`, `MAX_OUTPUT_TOKENS`, `REQUESTS_PER_MINUTE`. 모의는 키 없이 실행한다. |
| 전사 | `STT_PROVIDER`, `OPENAI_STT_MODEL`, `STT_REQUESTS_PER_MINUTE`. 튜터 제공자가 mock이면 전사도 mock으로 동작한다. |
| 복습 | `NOTEBOOK_MODEL`, `NOTEBOOK_OUTPUT_TOKENS`, `PRACTICE_MODEL`, `PRACTICE_OUTPUT_TOKENS`. 선택적 단가 두 개는 연습 호출의 비용 추정에 쓰인다. 기본값은 [서버 예시 파일](../backend/.env.example)에 있다. |

## 화면별 수정 위치

경로는 `mobile/` 기준이다. 레이아웃·색·글꼴·문구는 화면과 공통 컴포넌트에서 수정한다.

| 영역 | 먼저 열 파일 | 유지할 동작 |
|---|---|---|
| 공통·탭·마이페이지 | `App.tsx`, `src/components/ui.tsx`, `src/features/parental/ParentSettings.tsx` | 키보드 보정, 탭 숨김, 뒤로가기, PIN 잠금, AI 이용 동의 철회 |
| 홈·최근 학습 | `src/features/Home.tsx`, `src/history/History.tsx` | 새 세션 시작과 기존 세션 이어가기 구분 |
| 채팅·첨부 | `src/features/Chat.tsx`, `src/components/PhotoPreview.tsx` | `useChat.ts`의 send/cancel/retry, 사진 최종 확인, 편집 가능한 전사 초안, 생성 중 모드 변경 제한 |
| 수식 | `src/components/TutorAnswer.tsx`, `renderAnswer.ts`, `answerDocument.ts` (모두 components 폴더) | 수식을 먼저 해석하고 긴 수식 가로 스크롤 지원. WebView 외부 탐색·스크립트 제한 유지 |
| 오답노트·연습 | `src/notebook/Notebook.tsx`, `src/practice/Practice.tsx` | 개념별 카드·접힌 근거, 채점 전 해설 숨김, 문제 ID와 마지막 제출 연결 |

메시지 ID, SQLite 외래 키, 마이그레이션, 모드 전송값은 화면 레이블과 독립적이다. 스타일 변경을 위해 저장 값을 바꾸거나 기존 DB를 초기화하면 이전 기록을 복원할 수 없다. 카메라·마이크 권한과 Android 키보드 resize 설정은 `app.json`에서 관리한다.

## APK를 만들 담당자에게

현재 저장소에는 EAS 프로젝트 연결, `eas.json`, 최종 Android 패키지 식별자가 설정되어 있지 않다. 아래는 후속 작업 절차다. 팀 소유 Expo 계정과 고유한 `expo.android.package`를 정하고 서명 키 접근권한과 보관 담당자를 먼저 정한다.

1. `mobile/`에서 `npm.cmd ci` 후 `npx.cmd eas-cli@latest login`, `npx.cmd eas-cli@latest build:configure --platform android`로 팀 프로젝트를 연결한다.
2. 생성된 `eas.json`의 `build`에 다음 preview 프로필을 반영한다. Expo 프로젝트의 preview 환경에 `EXPO_PUBLIC_API_BASE_URL`을 설정한다. 저장소에서 제외한 로컬 .env가 원격 빌드에 전달된다고 가정하면 안 된다.

```json
{
  "build": {
    "preview": {
      "distribution": "internal",
      "environment": "preview",
      "android": { "buildType": "apk" }
    }
  }
}
```

3. 빌드 담당자가 준비를 마치면 `npx.cmd eas-cli@latest build --platform android --profile preview`를 실행한다. 완료된 APK를 테스트 기기에 설치하고, Metro가 꺼진 상태에서 앱 실행, 저장·복원, 사진·녹음 권한, 서버 연결을 확인한다. 향후 같은 앱을 업데이트하려면 패키지 식별자와 서명 키를 유지한다. [Expo 빌드 설정](https://docs.expo.dev/build/setup/) · [Android APK 공식 안내](https://docs.expo.dev/build-reference/apk/)

**백엔드 주소는 APK를 만들기 전에 결정한다.** 기기 내 모의는 서버 없이 시연할 수 있다. 실제 AI와 서버 모의는 실행 중인 FastAPI가 필요하다. PC의 사설 IP는 같은 LAN 시연용이고 폰의 localhost는 폰 자신이다. 외부 배포에는 기기에서 접근 가능한 HTTPS API와 서버 환경의 비밀 키가 필요하다. 인증 없는 개발 서버를 인터넷에 그대로 공개하면 타인이 유료 요청을 보낼 수 있다. 공개 전 인증·사용자별 비용 한도·시간 제한, 운영 로그의 개인정보 최소화, 미성년자 이용 안내와 보호자 동의 절차를 검토한다. APK에 서버나 API 키를 넣지 않는다.

## 검증 범위와 미검증 항목

- 2026-11-28 최종 회귀 검사에서 엄격한 TypeScript 검사, 모바일 34개, 백엔드 26개가 통과했다. 모의 SDK/전송기, 합성 사진·오디오, 임시 SQLite로 재시도·복원·근거 연결·채점과 과외 초안 차단을 검사했다. 재현 명령은 [README](../README.md)에 있다.
- 개발자가 Android 스마트폰에서 앱을 테스트했다. 앞선 실제 기기 확인에는 텍스트 답변, 키보드, PIN, 음성 질문 등이 포함된다. 기능 기준 커밋에서 Android JS 번들 생성이 성공했다. 이번 인수인계에서는 스마트폰이나 설치 APK를 새로 시험하지 않았다.
- 9개 과외 사례의 실제 모델 품질 평가, 여러 기종의 사진 판독·전사 정확도, iOS 실기기, 서명 APK 설치·업데이트, 배포 서버 성능은 미검증이다. 검토 모델의 오판과 추가 대기 시간이 가능하다.
- 기기 단위 저장이므로 앱 데이터 삭제·재설치 시 학습 기록을 잃을 수 있다. 기기 변경 시 동기화와 서버 기반 PIN 인증은 제공하지 않는다. 기존 자동 검사와 다음 실기기 검증을 구분해 기록한다.

## 협업 기준

인수인계 시 가져온 `origin/main`은 `f52115b`이며 기능 기준 커밋의 조상이다. 이 시점에는 양쪽에서 갈라진 커밋이 없다. PR 직전 다시 `git fetch origin`과 `git rev-list --left-right --count origin/main...HEAD`로 차이를 확인한다. 팀 UI 수정과 기능 수정이 같은 파일에 들어오면 콜백·화면 동작을 함께 검토한다.
