"""Shared, validated timeline. All durations are in seconds of output."""

import json
import os
import sqlite3
import time
import uuid
from contextlib import closing, contextmanager
from pathlib import Path
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field

ROOT = Path(__file__).resolve().parent
DATA = Path(os.environ.get("MASHA_DATA", ROOT / "data")).resolve()
DATA.mkdir(exist_ok=True, mode=0o700)


def uid():
    return uuid.uuid4().hex


@contextmanager
def db():
    with closing(sqlite3.connect(DATA / "studio.sqlite", timeout=15)) as c, c:
        c.row_factory = sqlite3.Row
        yield c


with db() as c:
    c.executescript("""
    PRAGMA journal_mode=WAL;
    CREATE TABLE IF NOT EXISTS versions(id TEXT, v INTEGER, content TEXT, PRIMARY KEY(id,v));
    CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, content TEXT);
    CREATE TABLE IF NOT EXISTS fonts(id TEXT PRIMARY KEY, name TEXT);
    CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, project TEXT, content TEXT);
    """)


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


Id = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{1,80}$")]
Seconds = Annotated[float, Field(ge=0, le=86400)]


class Style(Strict):
    font: Id = "400"
    size: float = Field(46, ge=8, le=300)
    color: str = Field("#ffffff", pattern=r"^#[0-9a-fA-F]{6}$")
    line: float = Field(1.04, ge=0.65, le=3)
    spacing: float = Field(0, ge=-10, le=50)
    align: Literal["left", "center", "right"] = "center"


Adjustment = Annotated[float, Field(ge=-100, le=100)]
Percent = Annotated[float, Field(ge=0, le=100)]
Inset = Annotated[float, Field(ge=0, le=45)]
Band = Literal["red", "orange", "yellow", "green", "cyan", "blue", "purple", "pink"]


class Grade(Strict):
    brightness: Adjustment = 0
    exposure: Adjustment = 0
    contrast: Adjustment = 0
    saturation: Adjustment = 0
    vibrance: Adjustment = 0
    highlights: Adjustment = 0
    shadows: Adjustment = 0
    whites: Adjustment = 0
    blacks: Adjustment = 0
    temperature: Adjustment = 0
    tint: Adjustment = 0
    fade: Percent = 0
    dim: Percent = 0
    sharpness: Percent = 0
    clarity: Percent = 0
    vignette: Percent = 0
    grain: Percent = 0
    hsl: dict[Band, tuple[Adjustment, Adjustment, Adjustment]] = {}
    curves: dict[
        Literal["rgb", "r", "g", "b"],
        tuple[Percent, Percent, Percent, Percent, Percent],
    ] = {}


class Item(Style):
    id: Id = Field(default_factory=uid)
    kind: Literal["video", "overlay", "audio", "text", "caption"]
    asset: Id | None = None
    start: Seconds = 0
    duration: float = Field(gt=0, le=7200)
    inPoint: Seconds = 0
    speed: float = Field(1, ge=0.25, le=4)
    gain: float = Field(1, ge=0, le=3)
    mute: bool = False
    fadeIn: Seconds = 0
    fadeOut: Seconds = 0
    x: float = Field(0.5, ge=-1, le=2)
    y: float = Field(0.5, ge=-1, le=2)
    scale: float = Field(1, ge=0.05, le=6)
    grade: Grade = Grade()
    opacity: Percent = 100
    crop: tuple[Inset, Inset, Inset, Inset] = (0, 0, 0, 0)
    beats: list[Seconds] = Field(default=[], max_length=20000)
    text: str = Field("", max_length=2000)


class Edit(Strict):
    version: int
    name: str = Field(min_length=1, max_length=150)
    items: list[Item] = []
    assets: list[Id] = []
    styles: dict[str, Style] = {}
    author: str = Field("Агент", max_length=80)


def asset(aid):
    with db() as c:
        r = c.execute("SELECT content FROM assets WHERE id=?", (aid,)).fetchone()
    if not r:
        raise HTTPException(404, "Исходник не найден")
    return json.loads(r[0])


# Keep the ID of the first local installation so existing timelines stay portable.
GOOD_VIBES_ID = "102590a5196b4ef991659b88c40d1f76"


def fontpath(key):
    if key == GOOD_VIBES_ID:
        return ROOT / "public" / "fonts" / "GoodVibesCyr.ttf"
    if key in ("400", "700"):
        return ROOT / "public" / "fonts" / (key + ".ttf")
    with db() as c:
        if c.execute("SELECT 1 FROM fonts WHERE id=?", (key,)).fetchone():
            return DATA / (key + ".font")
    raise HTTPException(422, "Указанный шрифт не установлен")


def get(pid, v=None):
    with db() as c:
        r = c.execute(
            "SELECT content FROM versions WHERE id=? AND (? IS NULL OR v=?) ORDER BY v DESC LIMIT 1",
            (pid, v, v),
        ).fetchone()
    if not r:
        raise HTTPException(404, "Проект или версия не найдены")
    return json.loads(r[0])


def conflict():
    raise HTTPException(
        409,
        "Проект изменён на другом устройстве или агентом. Ваш вариант можно сохранить отдельно.",
    )


def save(pid, edit: Edit, create=False):
    if not edit.name.strip():
        raise HTTPException(422, "Укажите название")
    ids, pos = set(), 0
    assets = {
        a: asset(a)
        for a in dict.fromkeys(edit.assets + [i.asset for i in edit.items if i.asset])
    }
    for i in edit.items:
        if i.id in ids:
            raise HTTPException(422, "Повтор идентификатора на шкале")
        ids.add(i.id)
        if i.kind == "video":
            i.start = round(pos, 6)
            pos += i.duration
        if i.kind in ("caption", "text"):
            fontpath(i.font)
            if i.asset:
                raise HTTPException(422, "У текста не должно быть исходника")
        else:
            a = assets.get(i.asset)
            if (
                not a
                or (i.kind == "audio" and not a["audio"])
                or (i.kind != "audio" and a["type"] == "audio")
            ):
                raise HTTPException(422, "Неподходящий исходник")
            if (
                a["type"] != "image"
                and i.inPoint + i.duration * i.speed > a["duration"] + 0.002
            ):
                raise HTTPException(
                    422, "Фрагмент выходит за границы файла " + a["name"]
                )
    p = edit.model_dump()
    # Keep untouched elements identical to early project revisions.
    for raw, item in zip(p["items"], edit.items):
        raw["grade"] = item.grade.model_dump(exclude_defaults=True)
        for key, default in (
            ("grade", {}),
            ("crop", (0, 0, 0, 0)),
            ("opacity", 100),
            ("beats", []),
        ):
            if raw[key] == default:
                del raw[key]
    p.update(
        id=pid,
        version=edit.version + 1,
        assets=list(assets),
        updated=time.time(),
        duration=round(max((i.start + i.duration for i in edit.items), default=0), 6),
    )
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        v = c.execute("SELECT MAX(v) FROM versions WHERE id=?", (pid,)).fetchone()[0]
        if (v is None and not create) or (v or 0) != edit.version:
            conflict()
        c.execute(
            "INSERT INTO versions VALUES(?,?,?)",
            (pid, p["version"], json.dumps(p, ensure_ascii=False)),
        )
    return p


def editable(p):
    return {k: p[k] for k in Edit.model_fields}


def create(name, base=None):
    raw = editable(base) if base else {}
    raw.update(version=0, name=name, author="Создание")
    return save(uid(), Edit(**raw), True)
