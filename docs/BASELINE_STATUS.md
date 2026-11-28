# AI 튜터 기능 베이스라인

2026-11-28 · 로컬 브랜치 `codex/baseline-stability` · 구현 기준 `aadcaa4` · 개념 카드 통합 `7bae58a`. 원격을 갱신해 확인한 main은 `f52115b`이며 기준 커밋에 포함된다. 이 문서와 테스트 결과는 같은 안정화 커밋에 속한다. 실행 방법은 루트 README, 단계별 결정은 PERSONAL_TUTOR_PLAN과 PARENTAL_SETTINGS, TUTOR_ANALYSIS, VOICE_QUESTIONS, LEARNING_HISTORY, NOTEBOOK, PRACTICE 문서를 함께 본다.

## 기능과 확인 범위

| 학생 흐름 | 연결과 예외 처리 | 검증 경계 |
|---|---|---|
| 텍스트·사진 질문 | 홈 또는 채팅 → Camera/System Picker → PhotoPreview 자르기·회전 → JPEG 압축 → 학생이 전송. 이전 사진은 해당 사진의 추가 질문 버튼으로 다시 첨부한다. 권한 거부·취소·누락·용량 초과를 처리한다. | 합성 JPEG 서버 처리, 권한 분기, 저장·복원 자동 검사. 실제 카메라·자르기 좌표·회전 방향은 기기 점검 |
| 음성 질문·연습 답안 | useVoice → 권한·전송 동의 → 30초 이내 녹음 → 모의 또는 서버 STT → 편집 가능한 초안. 기존 글에 덧붙이고 직접 제출한다. 종료·취소 시 녹음 정리, 다음 시작에 앱 소유 캐시 재검사 | 권한 거부, 중복, 시간 제한, 화면 이탈, 늦은 응답, AAC 디코딩 검사. 마이크·통화 중단·실제 인식 정확도는 수동 |
| 과외·풀이·잠금 | 기본 과외는 서버의 힌트 모드 값 사용. 더보기의 풀이는 현재 PIN 정책을 확인한다. 서버가 모드별 지침으로 NDJSON을 스트리밍하고 기기에서 Markdown·LaTeX를 그린다. 이전 풀이 열람은 허용 | PIN 등록·변경·잠금·재시작·인증 실패, 모드 선택 및 수식 안전 렌더링 자동 검사. 실제 답변 품질·키보드·WebView 스크롤은 수동 |
| 분석과 학습 기록 | 완료된 학생·튜터 쌍에 학생 메시지 ID·인용을 연결한다. 근거가 약하면 보류한다. 세션 복원 후 같은 환경의 첫 쌍과 최근 다섯 쌍까지 사용한다. 실패 답변은 같은 번호로 갱신한다. | 중단 복구·다른 세션 격리·완료 상태와 최대 문맥 검사. 실제 종료 직전 마지막 체크포인트 이후 조각은 유실 가능 |
| 오답노트 | 채팅·기록 → 세션당 노트 1개 → 검증된 근거를 개념별로 통합. 같은 학생 ID는 한 번, 다른 시도의 동일 문장은 별도 보존. 상세 분석은 요청 시 기존 구절만 추출한다. | 중복, 다른 개념, 최신 이해 상태, 근거 접기용 데이터, 상세 분석 실패·재사용 검사. 개념 동의어까지 통합하지는 않는다. |
| 연습과 복습 | 노트 → 기본·응용 2개 → 객관식·단답형·서술형 → 채점·재시도 → 결과·수동 복습 완료. 별도 과외 세션으로 초안을 전달하고 도움을 받은 시도를 구분한다. | 동치식·부분 정답·판단 보류, 제출 전 해설 비노출, 잠금 중 피드백 제한, 저장·재개 검사. 실제 난이도·단위 판단·서술형 채점은 수동 |
| 모의 환경 | 기기 모의는 네트워크 없이 예시를 사용한다. 서버 모의는 실제 HTTP 계약과 합성 응답을 사용한다. 기기 모의 메시지가 포함된 노트는 로컬 분석·출제를 유지한다. | 두 환경의 서비스 경로를 각각 검사. 서버 모의와 유료 채팅은 같은 서버 환경 플래그를 쓰므로 전환 점검에는 새 세션 사용 |

## 이번 검증과 수정

- 모바일 29개, 백엔드 21개 통과. TypeScript 타입 검사에 미사용 지역 변수와 매개변수 검사도 적용했다. Android Hermes 번들 845개 모듈, 약 2.8 MB 생성. 빌드 산출물은 Git 제외 대상이다.
- 시나리오 A~C를 연결한 모바일 테스트는 임시 SQLite, 대체 파일·보안 저장소, 모의 녹음기를 사용한다. 음성 초안을 고치고 사진과 전송한 후 풀이 시도·분석·해결 표시, DB 재개방, 노트 추출, 두 문제 채점, 별도 과외 문맥, 복습 상태, 재시작 후 PIN 잠금·해제를 검증한다. 실제 화면 탭·권한 팝업은 수동 점검 항목이다.
- 서버 통합 테스트는 인프로세스 FastAPI에서 합성 AAC 전사 → 수정된 질문과 합성 JPEG → 스트림과 후속 풀이 → 분석 → 노트 상세 → 두 문제 생성·서술형 채점을 잇는다. OpenAI 클라이언트 생성이 0회인지 검사한다.
- 시나리오 D는 권한·깨진 파일·중복 요청·과금 동의 누락·타임아웃·429·연결 오류·부분 답변·강제 종료 복구·재시도·읽기 전용 DB·잘못된 생성 및 채점 결과를 모의한다. 스마트폰에서 네트워크나 프로세스를 실제로 끊는 검사는 아래 절차로 진행한다.
- **수정 사항** 연습 화면은 초안 저장 실패를 표시하고 입력값을 유지한다. 문제 이동·재시도·과외 세션 생성의 쓰기 실패는 화면의 오류 경로로 전달한다. 채팅은 요청 시작 상태를 DB에 기록하지 못하면 외부 호출 전에 멈춘다. 연습 API의 손상된 응답은 저장 전에 차단한다. 사진 첨부 요청도 출제 텍스트를 별도로 48,000자까지 제한하고 JPEG 검증은 서버 이벤트 루프 밖에서 수행한다. 오류 재현 스위치는 개발 빌드에만 표시한다.
- 재현 명령은 mobile에서 `npx tsc --noEmit --noUnusedLocals --noUnusedParameters`, `node --test tests/*.test.mjs`, `npx expo export --platform android`, backend에서 `.\.venv\Scripts\python.exe -m unittest discover -s tests -v`이다. 테스트는 합성 자료와 임시 DB만 사용한다.

## 저장과 삭제

| 개체 | 연결 및 복원 규칙 |
|---|---|
| learning_sessions, messages | 세션 ID와 세션 내 메시지 번호로 원문·입력 유형·모드·완료 상태를 식별. 재시도 때 동일 답변 갱신 |
| attachments | 해시로 같은 저장 사진을 공유. 참조가 사라지면 DB 및 앱 전용 파일 정리. 누락 시 기록은 열람 가능 |
| learning_analyses | 세션과 튜터 답변 번호에 외래 키. 학생 근거 ID는 분석 JSON에 있어 같은 세션의 학생 원문·인용 검증 필요 |
| wrong_notes | 원본 세션 UNIQUE, 삭제 연동. 노트만 지우면 원래 대화는 유지 |
| practice_sets, practice_problems | 노트 → 문제 묶음 → 문제. 현재 위치·초안·마지막 제출을 복원. 별도 과외 세션 삭제 시 연결 ID는 NULL |
| practice_attempts | 문제·최종 답·도움 사용 조합에 UNIQUE. 노트나 원본 삭제 시 연결된 묶음·문제·시도 삭제. 별도 과외 대화는 독립적으로 관리 |

v1 → v2 → v3 트랜잭션 마이그레이션, 기존 v2 노트 보존, v3 개발본의 last_attempt 열 재생성·기존 답안 재연결, 반복 재개방, 공유 이미지와 두 삭제 방향을 테스트했다. 임시 DB에서 integrity_check는 ok, foreign_key_check는 0행이었다. 학생 기기의 DB는 열거나 초기화하지 않았다. 일반 채팅의 전송 전 초안은 메모리, 연습 답안 초안은 SQLite에 저장한다.

## 화면 담당자용 연결 지도

경로는 mobile 기준이다. App.tsx의 네 탭과 선택한 세션·노트가 화면을 결정한다. UI는 기존 hook·저장소 함수를 호출한다. 조회 결과의 문구, 표시 순서, 간격과 아이콘을 수정할 수 있다.

| 화면 및 파일 | 주요 입력·콜백과 유지할 연결 |
|---|---|
| App.tsx, src/components/ui.tsx | tab/select, openNote, resume, policy, 키보드·뒤로가기. color, TabBar, Icon, IconButton과 각 화면 StyleSheet가 스타일을 담당 |
| src/features/Home.tsx, src/history/History.tsx | Home의 start(photo,draft), voice, children에 Recent를 표시. History의 chat/open/openNote/close와 개별 삭제 확인 유지 |
| src/features/Chat.tsx, useChat.ts | chat, voiceEntry, history, openNote. send/cancel/retry/reset, 사진 선택·이전 사진 지정·최종 전사문 편집, 중복 터치 방지, 키보드와 자동 스크롤 유지 |
| src/components/PhotoPreview.tsx, TutorAnswer.tsx | photo/onEdit, text/streaming. 편집 사본·확대, WebView의 안전한 렌더러와 네트워크 탐색 제한 유지 |
| src/features/parental/ParentSettings.tsx | policy/failed/reload/submit. PIN 처리는 devicePolicy와 policy에 위임. 정책 로딩·실패 시 새 풀이를 막는 동작 유지 |
| src/notebook/Notebook.tsx | chat/id/open/close/resume/tutor. model은 개념 통합, detail은 요청 동의·캐시, store는 저장을 담당 |
| src/practice/Practice.tsx | chat/note/session/close/tutor. grading의 visibleResult로 현재 잠금 적용. service의 생성·채점과 store의 초안·중복 제출·도움 연결을 유지 |

내부 메시지 번호, 분석 시각, 긴 분석 이력, 목록의 필터·정렬 버튼은 후속 UI 단순화 대상이다. 표시만 접거나 숨긴다. 근거 ID·원문·시각·저장 키를 지우면 분석 검증과 재개가 깨진다. 음성 상태는 features/voice/useVoice, 채팅 수명주기는 features/useChat, 중앙 저장 연결은 history/store에 있다. 공통 도메인 타입은 mockTutor, learning, notebook/model, practice/grading에서 가져온다.

## 서버 계약과 설정

Python 3.12, FastAPI 0.165.0, Pydantic 2.14.4, OpenAI SDK 3.58.0. 모바일은 Expo SDK 58(설치 expo 58.0.26), React Native 0.88.1, React 19.3.0, TypeScript 6. lockfile과 backend/requirements.txt가 재현 기준이다.

| API | 용도와 경계 |
|---|---|
| GET /health, /chat/config, /speech/config | 상태·과금·전사 방식 확인. 모델 호출 없음 |
| POST /chat | 텍스트·JPEG 한 장·이전 대화. JPEG 최대 4 MiB·긴 변 2560, 서버 재인코딩, NDJSON delta/done/error. 요청 예산·동의·타임아웃 적용 |
| POST /analysis | 의미 있는 시도의 완료 쌍 최대 6개. 같은 세션·답변 번호 중복 방지. 분석 실패 시 판단 보류 |
| POST /speech/transcriptions | AAC/M4A 2 MiB, 디코딩 시간 약 30초 제한. 녹음 ID 중복 방지. 음성은 메모리에서 전사하고 텍스트만 반환 |
| POST /notebook/detail | 선택한 대화에서 기존 구절 추출. 메시지 ID·인용 검증 후 기기에 캐시 |
| POST /practice/generate, /practice/grade | 명시적 생성에 두 문제, 선택적 AI 채점. 기존 문제 열기·객관식·확실한 동치 답은 로컬 처리. 서버 모의 자료는 저장소의 mobile/src/practice/examples.json도 필요 |

환경 값은 backend/.env.example 및 mobile/.env.example을 기준으로 설정한다.

- 모바일 EXPO_PUBLIC_API_BASE_URL은 번들에 포함되는 서버 주소다. 개발은 같은 LAN의 PC IPv4와 포트, 배포는 별도 빌드 환경의 HTTPS 주소를 쓴다.
- TUTOR_PROVIDER, STT_PROVIDER는 mock/openai를 선택한다. OPENAI_API_KEY는 서버 전용이다. OPENAI_MODEL, OPENAI_VISION_MODEL, OPENAI_STT_MODEL은 과외·이미지·전사 모델을 선택한다.
- MAX_OUTPUT_TOKENS, REQUESTS_PER_MINUTE, STT_REQUESTS_PER_MINUTE는 답변 길이·요청 예산이다. NOTEBOOK_MODEL, NOTEBOOK_OUTPUT_TOKENS, PRACTICE_MODEL, PRACTICE_OUTPUT_TOKENS는 작업별 모델·출력 상한이다. PRACTICE_INPUT_USD_PER_M, PRACTICE_OUTPUT_USD_PER_M은 추정 비용용 단가다.
- 서버 동의 헤더는 사용자 화면의 과금 확인을 전달한다. 사용자 신원을 인증하지 않는다. 단일 프로세스의 분당 예산과 중복 방지는 여러 서버에 걸친 과금 상한이 아니다.

## 개인정보와 보안 점검

- git rev-list --objects --all로 도달 가능한 과거·현재 blob 182개에 주요 OpenAI/GitHub/클라우드 키 패턴, 개인 키 헤더, 자격 증명 포함 URL과 일부 고엔트로피 대입 패턴을 검사했다. 일치 0건. 모바일 소스의 서버 키 참조도 0건. 패턴 검사는 모든 종류의 비밀번호가 없음을 보증하지 않는다. .env, DB·저널, learning-images 폴더, 녹음, 서명 키는 배제한다. 학생 사진은 임의의 위치에 복사해 커밋하지 않는다.
- 음성은 전사 후 또는 취소 시 앱 소유 캐시를 정리한다. 허용한 진단 원인·상태·토큰·시간을 기록한다. 배포용 프록시와 오류 수집기에서도 요청 본문·인증 헤더·학생 답안을 로깅하지 않도록 구성한다.
- PIN은 SecureStore에 무작위 salt와 scrypt 검증값, 시도 제한을 저장한다. 기기에서 앱 데이터를 변경할 수 있는 사용자에 대한 보호에는 한계가 있다. 로컬 SQLite·문제 JPEG·정답·해설은 별도 콘텐츠 암호화가 없다. 노트의 저장된 기존 풀이 열람과 새 풀이 생성 권한을 구별한다.
- 서버 산술 검산은 120자 이하 숫자·사칙연산 AST의 허용 노드만 Fraction으로 계산한다. 모바일은 100자·제한된 차수·지수·계수 크기를 가진 유리수 다항식 비교를 사용한다. 지원 밖은 채점 보류/선택적 AI 경로로 보낸다. 학생 수식을 실행하지 않는다.
- npm audit 결과 중간 3, 높음·치명 0. 한 권고가 minimatch 10.2.6 → @expo/fingerprint 0.21.10 → expo 58.0.26에 전파된다. 신뢰하지 않는 glob 패턴을 처리할 때 자원이 과다 소비될 수 있다. 이 앱에서 학생 질문·답안을 fingerprint의 패턴으로 전달하는 경로는 발견되지 않았다. 팀원의 빌드·프로젝트 파일 처리 환경이 관련된다. npm의 강제 해결 제안은 Expo 52.0.49로 SDK를 내리므로 적용하지 않았다. 호환되는 수정 버전이 나오면 별도 브랜치에서 번들·기기를 재검증한다. [보안 권고](https://github.com/advisories/GHSA-g3hv-75wg-m249)

## 스마트폰 점검표

이번 안정화 커밋의 Android·iOS 실기기 및 독립 APK 검증은 미실시다. 이전 단계의 Android 과외·키보드·PIN·음성·오답노트 카드에 대한 사용자 확인은 이번 빌드의 실기기 결과와 별개다. 기존 데이터를 유지하고 삭제 검사는 연습용 세션에서만 진행한다.

1. **기기 모의 / 일반 학습** 마이페이지에서 모의를 켠다. 사진 질문 → 촬영·갤러리 각각 시도 → 자르기·회전 → 음성 녹음 → 전사 초안 수정 → 전송 순으로 확인한다. 분수 오답을 두 번 입력한 뒤 기록을 재개방한다. 사진·최종 학생 문장과 통분 카드의 서로 다른 근거 2개가 남아야 한다.
2. **기기 모의 / 복습** 노트를 두 번 저장하고 한 건인지 확인한다. 두 문제 생성, 단답에 6/8·0.75, 선택지 변경, 다음 묶음 서술형 음성 답안, 다시 풀기와 과외 연결을 실행한다. 앱 종료 전 작성한 연습 답안과 제출 결과가 다시 열리고 복습 완료는 학생 선택으로만 바뀌는지 본다.
3. **기기 모의 / PIN** 등록·풀이 생성 후 잠근다. 이전 풀이 열람, 새 과외·오답노트 상세 분석·연습 제출·과외 연결을 순서대로 확인한다. 잠금 중 새 풀이 버튼·연습 전체 해설을 숨기는지, 재실행 후 인증으로 해제되는지 본다.
4. **서버 모의 / 무료** backend에서 TUTOR_PROVIDER와 STT_PROVIDER를 mock으로 설정하고 재시작한다. 기기 내 모의를 끄고 새 세션에서 /health, 실제 녹음 → 서버 모의 전사, 사진·텍스트 스트림, 분석·노트·연습·서술형 채점을 확인한다. 기기 모의 예제는 통분·분배법칙에 각각 두 묶음이 있다.
5. **오류와 회복** 개발용 오류 재현, 녹음 취소·중복 터치·30초 종료, 권한 거부, 스트림 중 Wi-Fi 끄기와 복구 후 재시도, 생성 중 앱 종료·다른 세션 열기를 확인한다. 원래 질문·초안·이전 성공 결과가 남고 세션 간 새 응답이 섞이지 않아야 한다.
6. **Android / iOS 개별** Android는 시스템 갤러리·뒤로가기·여러 줄 입력과 키보드·회전된 사진을 확인한다. iOS는 사진 제한 접근, 마이크 권한 팝업의 inactive 전환, 키보드 안전 영역, 녹음 중 백그라운드 전환, 긴 수식·표의 가로 스크롤을 확인한다.
7. **유료 검증 / 별도 승인 후** 개인 식별 정보 없는 합성 문제로 사진 조건·그래프 판독, 흐린 사진 재질문, 단계적 힌트와 정답 요청, 근거 부족 보류, STT의 ‘삼분의 일’·‘연쇄법칙’, 기본/응용 난이도와 풀이 일치, 서술형 부분 점수와 근거를 사람이 대조한다. 모델 자체 검산만으로 교육적 정확성을 보장할 수 없다.

## APK와 배포 담당자

- mobile/app.json은 세로 화면, 라이트 모드, Android resize, 아이콘, expo-image-picker·expo-audio·expo-secure-store 설정을 가진다. npm lockfile의 expo-sqlite·expo-file-system·expo-crypto·WebView 네이티브 의존성을 포함해 빌드한다. EAS 설정 파일과 확정된 android.package는 없다. 팀 소유 식별자와 빌드 프로필을 먼저 정한다. iOS 배포 시 bundleIdentifier도 정한다.
- 로컬 Expo config introspect에서 SDK 58, 임시 패키지 식별자, INTERNET·RECORD_AUDIO 등 권한을 확인했다. CAMERA는 설치된 image-picker 라이브러리 manifest에 있다. 최종 merged manifest에서 카메라·마이크, OS별 사진 권한과 불필요한 권한을 점검한다. config plugin은 백그라운드 녹음을 비활성화한다.
- 독립 앱은 번들 JS와 자산으로 시작한다. Metro를 종료한 상태에서 첫 화면·기기 모의·기존 DB 복원·SecureStore·녹음·촬영을 확인한다. **LAN의 PC FastAPI 주소는 다른 네트워크에서 사용할 수 없다.** APK에 빌드 시점의 공개 HTTPS API 주소를 설정하고 다른 Wi-Fi·모바일 데이터에서 서버 모의부터 검증한다.
- 공개 백엔드 준비에는 TLS, 사용자 인증·서버 권한 검사, 사용자별/전체 비용 한도, 공유 요청 제한, 키 보관·회전, 업로드 크기·타임아웃, 민감 정보 없는 관측, 미성년 학습 데이터 처리·삭제 안내가 필요하다. APK 서명·EAS 빌드·클라우드 배포·스토어 등록은 이 베이스라인의 검증 범위 밖이다.
- 후속 UI 작업에서는 접근성·좁은 화면·근거 접기·필터 단순화를 우선 기기에서 평가한다. 출시 판단에는 위 실기기 기록과 승인된 실제 모델 표본 평가를 함께 남긴다.
