"""학생에게 이미 공개된 좌표와 도형만 연습 문제에 그린다."""
import math
import re
import unicodedata
from fractions import Fraction
from typing import Literal

from pydantic import BaseModel, ConfigDict, StrictInt


class Point(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str
    x: StrictInt
    y: StrictInt


class Edge(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: str
    end: str
    kind: Literal["segment", "line"]


class Circle(BaseModel):
    model_config = ConfigDict(extra="forbid")
    center: str
    radius: StrictInt


class Mark(BaseModel):
    model_config = ConfigDict(extra="forbid")
    points: list[str]
    value: StrictInt


class Figure(BaseModel):
    model_config = ConfigDict(extra="forbid")
    axes: bool
    points: list[Point]
    edges: list[Edge]
    circles: list[Circle]
    marks: list[Mark]
    task: Literal["none", "slope", "y_intercept", "triangle_area"]
    task_points: list[str]


def plain(text):
    text = unicodedata.normalize("NFKC", text).replace("−", "-")
    return re.sub(r"\s+|\\(?:left|right|,|;|!)|[$\x60{}*]", "", text)


FIGURE_REFERENCE = re.compile(
    r"(?:아래|위|다음|오른쪽|왼쪽|옆|주어진|첨부된?)(?:의)?(?:그림|도형|그래프|좌표평면)|"
    r"(?:그림|도형|그래프)(?:과|와|에서|을참고|를참고|에표시)|그림[①②③④⑤0-9]",
)
COORDINATE = re.compile(r"([A-Z])\((-?\d{1,2}),(-?\d{1,2})\)")
POLYGON = re.compile(r"(삼각형|사각형|직사각형|정사각형)([A-Z]{3,4})(?![A-Z])")


def references_figure(text):
    return bool(FIGURE_REFERENCE.search(plain(text)))


class FigureError(ValueError):
    pass


def validate_figure(figure, body):
    """본문에서 공개한 항목만 허용하고 지원하는 답은 유리수로 검산한다."""
    text = plain(body)
    if (not 1 <= len(figure.points) <= 8 or len(figure.edges) > 12
            or len(figure.circles) > 2 or len(figure.marks) > 4
            or ("좌표평면" in text and not figure.axes)):
        raise FigureError()
    coords = {p.name: (p.x, p.y) for p in figure.points}
    supplied = {}
    for name, x, y in COORDINATE.findall(text):
        pos = (int(x), int(y))
        if name in supplied and supplied[name] != pos:
            raise FigureError()
        supplied[name] = pos
    if (len(coords) != len(figure.points) or len(set(coords.values())) != len(coords)
            or coords != supplied or any(abs(v) > 50 for point in coords.values() for v in point)):
        raise FigureError()

    sides = set()
    for shape, names in POLYGON.findall(text):
        if len(names) != (3 if shape == "삼각형" else 4) or len(set(names)) != len(names) or not set(names) <= coords.keys():
            raise FigureError()
        corners = [coords[name] for name in names]
        vectors = [(b[0]-a[0], b[1]-a[1]) for a, b in zip(corners, corners[1:]+corners[:1])]
        next_vectors = vectors[1:]+vectors[:1]
        turns = [a[0]*b[1]-a[1]*b[0] for a,b in zip(vectors, next_vectors)]
        if not (all(turn > 0 for turn in turns) or all(turn < 0 for turn in turns)):
            raise FigureError()
        if shape in ("직사각형", "정사각형") and any(
                a[0]*b[0]+a[1]*b[1] for a,b in zip(vectors, next_vectors)):
            raise FigureError()
        if shape == "정사각형" and len({a*a+b*b for a,b in vectors}) != 1:
            raise FigureError()
        sides.update(frozenset(pair) for pair in zip(names, names[1:]+names[:1]))
    seen = set()
    for edge in figure.edges:
        names = edge.start+edge.end
        pair = frozenset((edge.start, edge.end))
        key = (edge.kind, pair)
        if len(pair) != 2 or not pair <= coords.keys() or key in seen:
            raise FigureError()
        seen.add(key)
        term = "직선" if edge.kind == "line" else "선분"
        named = any(re.search(term + order + r"(?![A-Z])", text) for order in (names, names[::-1]))
        if not named and not (edge.kind == "segment" and pair in sides):
            raise FigureError()
    if any(("segment", side) not in seen for side in sides):
        raise FigureError()
    for term, names in re.findall(r"(직선|선분)([A-Z]{2})(?![A-Z])", text):
        if set(names) <= coords.keys() and ("line" if term == "직선" else "segment", frozenset(names)) not in seen:
            raise FigureError()

    centers = set()
    for circle in figure.circles:
        if (circle.center not in coords or circle.center in centers or not 1 <= circle.radius <= 30
                or not re.search(rf"중심{circle.center}의반지름은{circle.radius}(?![\d.])", text)):
            raise FigureError()
        centers.add(circle.center)

    marked = set()
    for mark in figure.marks:
        names = "".join(mark.points)
        if (len(mark.points) not in (2, 3) or len(set(mark.points)) != len(mark.points)
                or not set(mark.points) <= coords.keys() or min(names,names[::-1]) in marked):
            raise FigureError()
        marked.add(min(names,names[::-1]))
        if len(mark.points) == 2:
            if ("segment", frozenset(mark.points)) not in seen or mark.value < 1:
                raise FigureError()
            a, b = [coords[name] for name in mark.points]
            described = any(re.search(rf"선분{n}={mark.value}(?![\d.])", text) for n in (names, names[::-1]))
            correct = (a[0]-b[0])**2+(a[1]-b[1])**2 == mark.value**2
        else:
            a, b, c = [coords[name] for name in mark.points]
            if any(("segment", frozenset(pair)) not in seen for pair in zip(mark.points, mark.points[1:])):
                raise FigureError()
            ba = (a[0]-b[0], a[1]-b[1])
            bc = (c[0]-b[0], c[1]-b[1])
            cosine = (ba[0]*bc[0]+ba[1]*bc[1])/(math.hypot(*ba)*math.hypot(*bc))
            described = any(f"∠{n}={mark.value}°" in text for n in (names, names[::-1]))
            correct = 0 < mark.value < 180 and math.isclose(cosine, math.cos(math.radians(mark.value)), abs_tol=1e-9)
        if not described or not correct:
            raise FigureError()

    task = figure.task
    names = "".join(figure.task_points)
    if task == "none":
        if names or re.search(r"직선[A-Z]{2}의(?:기울기|y절편)|삼각형[A-Z]{3}의넓이", text):
            raise FigureError()
        return None
    if (len(figure.task_points) != (3 if task == "triangle_area" else 2)
            or len(set(figure.task_points)) != len(figure.task_points) or not set(figure.task_points) <= coords.keys()):
        raise FigureError()
    a, b, *rest = [coords[name] for name in names]
    dx, dy = b[0]-a[0], b[1]-a[1]
    if task == "triangle_area":
        if f"삼각형{names}의넓이" not in text:
            raise FigureError()
        c, = rest
        area = abs(dx*(c[1]-a[1])-dy*(c[0]-a[0]))
        if area == 0:
            raise FigureError()
        return Fraction(area, 2)
    target = "기울기" if task == "slope" else "y절편"
    if not dx or ("line", frozenset(names)) not in seen or not any(f"직선{n}의{target}" in text for n in (names, names[::-1])):
        raise FigureError()
    return Fraction(dy, dx) if task == "slope" else Fraction(a[1]*dx-a[0]*dy, dx)
