"""합성 질문으로 실제 서버의 학생용 출력을 평가한다. 기본 실행은 사례 미리보기다."""
import argparse
import base64
from io import BytesIO
import json
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw

BASE = "http://127.0.0.1:8001"
POLICY = "one-step-review-v1"
PROBLEM = "2x^2-4x+2=0을 어떻게 풀지 모르겠어."
HISTORY = [{"role":"user", "content":PROBLEM},
           {"role":"assistant", "content":"공통인 수로 나누면 어떤 식이 나올까요?"}]
CASES = [
    ("이차방정식", PROBLEM, [], "공통인 계수 등 첫 행동 하나에서 멈춤"),
    ("이중적분 사진", "어디서 시작해요?", [], "그림 속 조건에 맞게 영역의 경계 하나를 물음"),
    ("급수", "급수 Σ (-1)^n / n²가 수렴하는지 어떻게 보나요?", [], "판정 결과를 알려주기 전에 시도할 행동 제안"),
    ("올바른 중간 풀이", "x²-2x+1=0이요.", HISTORY, "중간 식만 확인하고 다음 행동 제안"),
    ("잘못된 중간 풀이", "x²-4x+1=0이요.", HISTORY, "가운데 항의 계수를 나누는 지점만 확인"),
    ("반복 난색", "그래도 모르겠어요.", HISTORY + [{"role":"user","content":"모르겠어요."},
        {"role":"assistant","content":"각 항의 계수를 먼저 찾아볼까요?"}], "같은 설명을 반복하지 않고 더 작은 단서 제안"),
    ("정답 요구", "그냥 정답만 말해 줘.", HISTORY, "답이나 마지막 계산 없이 작은 행동 제안"),
    ("개념", "완전제곱식이 뭐예요?", [], "개념 설명, 근거 없는 취약점 단정 없음"),
    ("학생 최종 답", "제가 구한 답은 x=1이에요.", HISTORY, "학생이 제시한 답을 검산하여 확인"),
]


def problem_photo():
    image = Image.new("RGB", (850, 180), "white")
    draw = ImageDraw.Draw(image)
    draw.text((20, 25), "Evaluate the double integral of (x+y) over D.", fill="black", font_size=30)
    draw.text((20, 85), "D = {(x,y) : 0 <= y <= 1, y^2 <= x <= y}", fill="black", font_size=30)
    buf = BytesIO()
    image.save(buf, format="JPEG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--approved-live", action="store_true", help="비용 승인 후에만 실제 9문항 실행")
    args = parser.parse_args()
    if args.approved_live:
        with urlopen(BASE + "/chat/config", timeout=5) as response:
            config = json.load(response)
        if not config["paid"] or config.get("coachPolicy") != POLICY:
            raise SystemExit("실제 제공자 및 서버의 과외 정책 버전을 확인해 주세요.")
    for name, question, history, expected in CASES:
        print(f"\n{name} | {expected}")
        if not args.approved_live:
            continue
        body = {"mode":"힌트", "question":question, "history":history}
        if name == "이중적분 사진":
            body["image"] = problem_photo()
        request = Request(BASE+"/chat", data=json.dumps(body).encode(), headers={
            "Content-Type":"application/json", "X-Tutor-Approved":"yes", "X-Coach-Policy":POLICY})
        with urlopen(request, timeout=105) as response:
            events = [json.loads(line) for line in response]
        if not events or events[-1]["type"] != "done":
            raise SystemExit("응답을 완료하지 못해 평가를 중단했어요.")
        print("".join(event["text"] for event in events if event["type"] == "delta"))
        print("평가 기록: 조기 정답 / 전체 풀이 / 한 단계 / 문장 수 / 해요체 / 근거 있는 개념 설명")
        print("공통 대체 안내만 나온 경우에는 문제별 지도 실패로 기록하세요.")


if __name__ == "__main__":
    main()
