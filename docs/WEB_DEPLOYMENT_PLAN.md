# AI 튜터 웹 개발 및 배포

작업 기준은 origin/main의 2ce5d55다. 웹 변경은 feature/web-support에 있다.

## 구현 상태

| 단계 | 구현 및 현재 검증 범위 |
|---|---|
| 1. 호환성 | Expo SDK 58에 맞춰 React DOM 19.3.0과 React Native Web ~0.21.4를 설치했다. SecureStore와 FileSystem은 기존 네이티브 구현을 유지하고 웹 어댑터를 둔다. |
| 2. 기본 웹 | 기존 홈·채팅·기록·오답노트·연습 화면을 재사용한다. 뒤로가기는 History API, 모바일 키보드는 VisualViewport로 연결한다. |
| 3. 입력과 수식 | 스마트폰 갤러리와 PC 파일 선택, 드롭, 클립보드 이미지 붙여넣기, 미리보기·교체·삭제를 지원한다. Canvas는 서버 호환 JPEG 변환·크기 제한과 이미지 메타데이터 제거에만 사용한다. HEIC를 못 열면 JPEG나 PNG를 선택한다. 카메라·마이크 권한, 이미지 편집과 음성 입력은 웹 범위에서 제외하고 Android·iOS 앱에서 제공한다. |
| 4. 저장소 | Expo SQLite WASM과 IndexedDB 기반 브라우저 저장소. 기존 학습 SQL과 사진 참조를 재사용한다. 웹 PIN은 기존 scrypt 검증 로직을 사용한다. PIN 해시가 있는 브라우저 설정은 로컬 편의 기능이며 사용자가 브라우저를 관리할 수 있다. 별도의 서버 PIN 승인이 있을 때만 공개 서버가 풀이 요청을 받아들인다. |
| 5. 접근과 한도 | 무료 체험은 앱 내 모의가 기본이다. 유료 체험은 코드로 발급한 임시 인증 토큰을 메모리에만 둔다. 서버는 세션별 단위, 전체 단위, 비용 예약액, 한 코드 발급 횟수와 로그인 시도 한도를 SQLite의 원자적 트랜잭션으로 강제한다. 동일 요청 ID를 거부하고 한 인스턴스에서 동시에 두 요청까지 처리한다. |
| 6–7. 배포 준비 | render.yaml은 무료 정적 사이트 한 개와 격리 헤더를 설정한다. 공개판에는 백엔드 주소가 없다. |
| 8. 검증 | 자동 테스트와 로컬 브라우저 빌드를 확인한다. 실제 Safari·Android Chrome, 독립 모바일 앱 및 클라우드 URL 검증은 공개 승인과 실기기 점검이 필요하다. |

기기·브라우저 프로필·출처마다 학습 데이터가 분리된다. 같은 브라우저 프로필을 공유하는 사람은 그 프로필의 기록을 함께 볼 수 있다. 클라우드 동기화는 없으며 브라우저 데이터를 삭제하면 기록을 복구할 수 없다. 사이트에서 실제 개인정보가 담긴 문제나 녹음을 제출하기 전에 서비스의 대상, 동의, 삭제·문의 절차와 데이터 처리 내용을 학교 또는 운영 책임자와 확정한다. 과제 발표에는 합성 예시만 사용한다.

## 로컬 실행과 검증

```powershell
cd mobile
npm.cmd ci
$env:EXPO_OFFLINE='1'
npx.cmd expo start --web
```

Expo 개발 서버가 메인 HTML에 격리 헤더를 제공하지 않는 경우 SDK의 WASM 저장소가 열리지 않는다. 정적 빌드 확인은 아래 경로를 사용한다.

```powershell
$env:EXPO_NO_DOTENV='1'
npx.cmd expo export --platform web
node serve-web.mjs
```

`http://127.0.0.1:8090`에서 무료 모의 체험을 연다. 별도 터미널의 `mobile` 폴더에서 `node tests/web-smoke.mjs "<Chrome 또는 Edge 실행 파일 경로>"`로 모의 질문, MathML, 새로고침 후 기록과 합성 이미지 파일 선택·드롭·붙여넣기·교체·삭제를 검사한다. 표준 모바일·서버 회귀 명령은 [README](../README.md)를 따른다. 개발용 API 통신 테스트에서는 `EXPO_PUBLIC_API_BASE_URL`을 FastAPI 주소로 설정해 다시 빌드하고 `WEB_ALLOWED_ORIGINS=http://127.0.0.1:8090`으로 제한한다.

## Render 적용 순서

1. Render Dashboard에서 New → Blueprint를 열고 GitHub의 AI-Tutor-App 저장소와 `feature/web-support` 브랜치를 연결한다. 저장소 루트의 `render.yaml`은 정적 사이트 하나만 만들며 별도 환경변수가 필요 없다. 무료 정적 사이트를 확인하고 Deploy를 누른다.
2. 발급된 HTTPS 주소에서 홈, 서버가 없는 무료 모의 질문, 이미지 첨부, 새로고침과 보안 헤더를 확인한다. 학교 발표 QR에는 이 HTTPS 주소만 사용한다.
3. 공개 빌드는 로컬 환경 파일과 API 주소를 제외한다. Render의 콘텐츠 보안 정책도 외부 API 연결을 막는다. 방문자의 학습 내용과 첨부 이미지는 브라우저에 보관되며 이 배포에는 수집용 백엔드가 없다.
4. 유료 체험의 별도 승인 후에만 FastAPI 서비스와 지속 디스크를 준비한다. 무료 Render Web Service의 로컬 파일은 재시작 때 보존되지 않는다. 앱 서버는 정확한 사이트 출처와 지속 디스크 아래의 `WEB_LEDGER_PATH`, 서버 전용 API 키, 코드 해시와 상한을 설정해야 한다. 웹 API 빌드와 허용된 `connect-src`도 별도로 적용한다. 구글 로그인, 회원가입, Supabase는 이 발표 버전의 범위 밖이다.

[Expo SQLite 웹 설정](https://docs.expo.dev/versions/v58.0.0/sdk/sqlite/) · [Render 무료 서비스](https://render.com/docs/free) · [Render 영구 디스크](https://render.com/docs/disks) · [Render Blueprint](https://render.com/docs/blueprint-spec)

## 발표 체험 설정과 중단

- 충분히 긴 무작위 체험 코드를 발표 담당자가 비공개로 공유한다. 서버의 `WEB_DEMO_CODE_SHA256`에는 코드의 SHA-256 16진수 해시만 설정한다. `WEB_DEMO_EXPIRES`는 Unix 초 단위 만료 시각이다. 세션은 발급 후 최대 한 시간 또는 코드 만료까지 유지된다. 재시작 후에도 같은 원장의 사용량은 유지된다.
- `WEB_SESSION_UNITS`는 세션당, `WEB_TOTAL_UNITS`는 전체 호출 단위다. 답변과 검토를 포함한 채팅은 보수적으로 2단위, 분석·상세 분석·생성·채점은 각 1단위를 예약한다. `WEB_BUDGET_CENTS`는 누적 예약 상한이고 기본값은 100센트다. 단위당 35센트를 예약하며 실제 청구액이나 환불 계산과는 다르다. 가격이나 모델이 달라지면 예약 상한을 다시 검토한다. 여러 인스턴스를 운영하려면 공유 원장과 공유 동시 요청 제한으로 바꾼다.
- 실제 풀이를 허용할 때만 `WEB_SOLUTION_PIN_SCRYPT`를 설정한다. 값은 16바이트 이상 무작위 salt의 hex와 scrypt 해시 hex를 콜론으로 연결한다. scrypt 설정은 N=16384, r=8, p=1, 출력 64바이트다. PIN을 앱 번들·저장소·로그에 기록하지 않는다. 출제와 채점은 발표 체험 승인 범위이며, 브라우저에서 응답을 볼 수 있으므로 로컬 학부모 잠금은 연습 정답 보호 수단이 아니다.
- 발표 QR에는 사이트 HTTPS 주소만 넣고 체험 코드는 분리한다. 무상 시연은 마이페이지에서 실제 체험을 시작하지 않고 기본 모의로 진행한다. 체험을 중단하려면 서버의 `TUTOR_PROVIDER=mock`, `STT_PROVIDER=mock`으로 바꾸고 다시 배포한다. 기존 세션을 일괄 폐기하려면 `WEB_DEMO_EPOCH` 또는 코드 해시를 변경한다. 원장의 누적 사용량은 그대로 남는다.
- 정적 사이트와 무료 모의 서버는 Render 무료 할당량에서 시작할 수 있다. 지속 디스크를 쓰는 유료 서버는 별도 요금 확인과 승인이 필요하다. 실제 AI 비용은 호출 내용과 모델 토큰에 따라 달라진다. 발표 예산은 서버의 예약 상한과 운영 계정의 별도 지출 통제를 함께 검토한다.

## 검사 기록

- Chrome과 Edge에서 정적 웹 홈, 모의 수식 질문, MathML, 새로고침 후 질문 기록 복원, 합성 이미지의 세 가지 첨부 경로와 모의 전송을 확인했다.
- TypeScript 검사, 모바일 자동 테스트 36개, 백엔드 자동 테스트 28개, Android·iOS JS 번들 생성이 통과했다. 인증 테스트는 합성 접속 코드와 임시 원장, 모의 엔드포인트를 사용했다.
- 내보낸 웹 JS·HTML·JSON 4개에서 로컬 환경 파일의 실제 키 값과 일반 API 키 패턴의 일치는 0건이었다. 웹 번들에서 녹음·마이크 API의 일치도 0건이었다. 공개 Render 빌드와 스마트폰 갤러리의 실제 기기 검증은 별도다.

## 비용 예시

Render Starter 컴퓨팅이 월 US$7, 디스크는 월 US$0.25/GB로 안내된다. 무료 모의 시연에서는 지속 디스크와 OpenAI 호출을 사용하지 않는다. GPT‑5.4 mini에서 입력 2,000개·출력 200개 토큰이 드는 호출을 두 번 하면 약 US$0.0048이다. 사진·후속 대화·추가 분석 비용은 사용량에 따라 달라진다. [Render 가격](https://render.com/pricing) · [OpenAI 모델 가격](https://developers.openai.com/api/docs/models/gpt-5.4-mini)

실제 AI를 연결하는 현재 절차는 [Render 실제 AI 준비](RENDER_LIVE_DEMO.md)를 따른다. 이 문서의 무료 단독 배포 설명은 7057044 당시 기록이다.
