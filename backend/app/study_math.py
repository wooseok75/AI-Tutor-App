"""제한된 수식만 읽어 다항식과 일차방정식의 동치를 검산한다."""
import ast
import re
import unicodedata
from fractions import Fraction


def polynomial(value):
    source = unicodedata.normalize("NFKC", value.replace("²","^2").replace("³","^3"))
    source = source.replace("−", "-").replace("×", "*").replace("÷", "/")
    source = re.sub(r"\\(?:d?frac)\{(-?\d+)\}\{(\d+)\}", r"(\1/\2)", source)
    source = re.sub(r"\s+|[$]", "", source)
    if len(source) > 100 or not re.fullmatch(r"[A-Za-z0-9.()+*/^-]+", source) or "**" in source or "//" in source:
        raise ValueError()
    source = re.sub(r"(?<=[0-9A-Za-z)])(?=[A-Za-z(])", "*", source).replace("^", "**")
    tree = ast.parse(source, mode="eval")
    if sum(1 for _ in ast.walk(tree)) > 40:
        raise ValueError()

    def add(a, b, sign=1):
        result = a.copy()
        for key, value in b.items():
            result[key] = result.get(key, 0) + sign * value
        return {key: value for key, value in result.items() if value}

    def multiply(a, b):
        result = {}
        for left, v in a.items():
            for right, w in b.items():
                key = tuple(sorted(left + right))
                if len(key) > 3:
                    raise ValueError()
                result[key] = result.get(key, 0) + v * w
        return {key: value for key, value in result.items() if value}

    def evaluate(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            value = Fraction(ast.get_source_segment(source, node))
            return {(): value} if value else {}
        if isinstance(node, ast.Name) and re.fullmatch(r"[A-Za-z]", node.id):
            return {(node.id,): Fraction(1)}
        if isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
            return add({}, evaluate(node.operand), -1 if isinstance(node.op, ast.USub) else 1)
        if isinstance(node, ast.BinOp):
            left, right = evaluate(node.left), evaluate(node.right)
            if isinstance(node.op, (ast.Add, ast.Sub)):
                return add(left, right, -1 if isinstance(node.op, ast.Sub) else 1)
            if isinstance(node.op, ast.Mult):
                return multiply(left, right)
            if isinstance(node.op, ast.Div) and right.keys() == {()}:
                return {key: value / right[()] for key, value in left.items()}
            if isinstance(node.op, ast.Pow) and isinstance(node.right,ast.Constant) and type(node.right.value) is int and 0 <= node.right.value <= 3:
                result = {(): Fraction(1)}
                for _ in range(node.right.value):
                    result = multiply(result,left)
                return result
        raise ValueError()

    return evaluate(tree.body)


def equation_root(left, right):
    a, b = polynomial(left), polynomial(right)
    keys = (a.keys() | b.keys()) - {()}
    if len(keys) != 1 or len(key := next(iter(keys))) != 1 or not (slope := a.get(key, 0)-b.get(key, 0)):
        raise ValueError()
    return key, Fraction(b.get((), 0)-a.get((), 0), slope)


FORMULA = r"[A-Za-z0-9.()+*/^²³−×÷$\s-]{1,100}"


def submitted_check(text):
    """질문 속에 실제로 제출된 식만 검사하고 일반 문장·모호한 등식은 보류한다."""
    suffix = r"\s*(?:야|인가요|맞나요|맞아|예요|입니다)?[.!?？\s]*"
    pair = re.fullmatch(rf"({FORMULA})=({FORMULA})\s*에서\s*({FORMULA})=({FORMULA}){suffix}", text)
    try:
        if pair:
            a,b,c,d = pair.groups()
            return equation_root(a,b) == equation_root(c,d), "등식의 성질", pair.group().strip()
        match = re.fullmatch(rf"({FORMULA})=({FORMULA}){suffix}", text)
        if not match:
            return None
        left,right = match.groups()
        a,b = polynomial(left),polynomial(right)
        if not ((a.keys() | b.keys())-{()}) and re.search(r"[+*/×÷-]", left.strip()[1:]):
            return a == b, "통분" if "/" in left and "+" in left else "사칙연산", match.group().strip()
        if "(" in left and len((a.keys() | b.keys())-{()}) >= 2:
            return a == b, "분배법칙", match.group().strip()
    except (ValueError, SyntaxError, ZeroDivisionError):
        pass
    return None


def checked_hint(result):
    correct, concept, written = result
    verdict = "네, 적어 준 식이 맞아요." if correct else "적어 준 두 식은 같지 않아요."
    direction = {
        "분배법칙": "괄호 앞의 수는 괄호 안의 각 항에 부호까지 곱해야 해요. 두 번째 항에 곱했을 때 부호가 어떻게 되나요?",
        "통분": "분모가 다르면 먼저 같은 크기의 조각으로 바꿔야 해요. 두 분모의 공배수 하나를 찾아볼까요?",
        "등식의 성질": "등식의 양변에 같은 연산을 해야 해가 유지돼요. 상수항을 없애려면 양변에 어떤 연산을 적용하나요?",
        "사칙연산": "연산 순서를 확인해 봐요. 가장 먼저 계산할 부분을 표시해 볼까요?",
    }[concept]
    if concept == "분배법칙":
        signs = re.search(r"-(\d+)\(([A-Za-z])-([A-Za-z])\)",re.sub(r"[\s$]","",written))
        if signs:
            number, _, term = signs.groups()
            direction = f"괄호 안의 $-{term}$에 $-{number}$를 곱하면 부호가 양수가 돼요. "
            direction += ("이제 문제에서 주어진 조건을 이 식에 적용해 볼까요?" if correct else
                          f"${term}$가 붙은 항의 부호를 다시 확인해 볼까요?")
        elif correct:
            direction = "괄호 앞의 수를 각 항에 부호까지 곱하면 같은 식이 나와요. 주어진 조건을 이 식에 어떻게 적용할 수 있을까요?"
    elif correct and concept == "등식의 성질":
        direction = "두 식의 해가 같아요. 다음 단계에서는 미지수 항의 계수를 어떻게 없앨 수 있을까요?"
    elif correct:
        direction = "같은 값을 나타내요. 사용한 계산 방법을 한 줄로 정리해 볼까요?"
    return f"{verdict} {direction}"
