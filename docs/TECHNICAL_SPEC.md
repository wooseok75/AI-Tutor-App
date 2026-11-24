# 기술 명세

## 구성

Expo Go 앱은 TypeScript UI, 기기 사진 선택·편집, HTTP 스트림을 담당한다. FastAPI는 요청 검증, 이미지 정리, 모의 응답 또는 OpenAI SDK 호출을 담당한다. Responses API의 스트림을 앱으로 전달한다.

## 폴더

- mobile/src/components: 재사용 UI, Markdown·MathML 표시
- mobile/src/features: 홈, 채팅, 사진과 앱 상태
- mobile/src/services: 서버 스트림 클라이언트
- backend/app/main.py: FastAPI 앱과 상태 확인
- backend/app/tutor.py: 요청 검증, 제한, OpenAI 및 모의 스트림
- backend/app/photos.py: 이미지 크기와 JPEG 검증, 회전 보정, 메타데이터 제거
- backend/tests 및 mobile/tests: 회귀·단위 테스트

## API 계약

- GET /health: 서버 상태
- GET /chat/config: 실제 제공자 사용 여부
- POST /chat: 질문 JSON을 받고 줄 단위 JSON 스트림 반환
- 스트림 이벤트는 delta, done, error 유형
- 입력은 질문, 풀이·힌트 모드, 최근 대화, 선택 이미지
- 유료 모드에서 클라이언트의 명시적 동의 헤더가 필요

## 이미지 처리

앱은 사진 한 장을 JPEG로 변환하고 긴 변을 2560px 이하로 제한한다. JPEG 품질 90%를 우선 사용하고 크기 초과 시 78%로 다시 압축한다. 서버 업로드 상한은 4 MiB이며 요청 본문, base64, 이미지 디코딩, 해상도를 검사하고 메타데이터 없는 새 이미지로 인코딩한다. 서버 디스크에는 저장하지 않는다. 후속 질문에는 최근 사진 한 장을 다시 포함할 수 있다.

## 모델과 사용량

TUTOR_PROVIDER=mock은 키 없이 동작한다. openai는 OPENAI_API_KEY와 OPENAI_MODEL을 사용한다. 사진 포함 요청은 OPENAI_VISION_MODEL을 사용하며 예시 기본값은 gpt-5.4-mini다. Responses API는 스트리밍과 store=False를 사용한다. 출력 토큰과 프로세스별 분당 요청 수를 제한하고 공급자가 보고한 사용량을 기록한다.

## 보안과 배포 경계

.env는 Git에서 제외한다. EXPO_PUBLIC_ 변수는 앱 번들에 포함되므로 서버 주소 외 비밀을 두지 않는다. 사용자 콘텐츠와 API 키는 로그에 쓰지 않는다. 개발 서버에는 인증이 없고 요청 제한은 단일 프로세스 메모리 기준이다. 공개 배포 전 사용자 인증, 공유 제한기, 전송 보호와 개인정보 운영 절차가 필요하다. 자동 테스트는 SDK 요청을 메모리 전송기로 대체한다.
