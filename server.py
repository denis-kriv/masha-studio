import ipaddress
import json
import os
import secrets
import shutil
import subprocess
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Literal

from fastapi import FastAPI, HTTPException, Query, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from PIL import ImageFont
from pydantic import Field, ValidationError

import phone
from grade import Grade, lut
from media import FF, convert, ingest, render, run, source, tempo
from model import (
    DATA,
    GOOD_VIBES_ID,
    ROOT,
    Edit,
    Id,
    Item,
    Strict,
    asset,
    conflict,
    create,
    db,
    editable,
    fontpath,
    get,
    save,
    uid,
)

PORT = int(os.environ.get("MASHA_PORT", "8743"))
if not 1024 <= PORT <= 65535 or PORT == 8744:
    raise ValueError("Недопустимый локальный порт")

app = FastAPI(title="Masha Studio", version="1.0", docs_url=None, redoc_url=None)
pool = ThreadPoolExecutor(1)
uploads = ThreadPoolExecutor(2)


@app.middleware("http")
async def local(request: Request, call_next):
    host = request.headers.get("host", "")
    scheme = request.url.scheme
    remote = scheme == "https"
    valid = (
        host == f"{phone.ip}:8744"
        if remote
        else host in (f"127.0.0.1:{PORT}", f"localhost:{PORT}")
    )
    origin = request.headers.get("origin")
    if (
        not valid
        or (origin and origin != f"{scheme}://{host}")
        or request.headers.get("sec-fetch-site") == "cross-site"
        and request.url.path.startswith("/api")
    ):
        return Response(status_code=403)
    if remote:
        if request.url.path.startswith("/api/phone"):
            return Response(status_code=403)
        if not ipaddress.ip_address(request.client.host).is_private:
            return Response(status_code=403)
        if request.url.path == "/pair" and request.method == "POST":
            if not secrets.compare_digest(await request.body(), phone.token.encode()):
                return Response(status_code=403)
            res = Response(status_code=204)
            res.set_cookie(
                "__Host-studio",
                phone.token,
                secure=True,
                httponly=True,
                samesite="strict",
            )
            return res
        if request.url.path.startswith(
            ("/api", "/docs", "/openapi", "/redoc")
        ) and not secrets.compare_digest(
            request.cookies.get("__Host-studio", "").encode(), phone.token.encode()
        ):
            return Response(status_code=401)
    res = await call_next(request)
    res.headers["X-Frame-Options"] = "DENY"
    res.headers["Cross-Origin-Resource-Policy"] = "same-origin"
    res.headers["Referrer-Policy"] = "no-referrer"
    res.headers["X-Content-Type-Options"] = "nosniff"
    if request.url.path in ("/", "/index.html"):
        res.headers["Content-Security-Policy"] = (
            "default-src 'self'; style-src 'self' 'unsafe-inline'; media-src 'self' blob:; img-src 'self' data: blob:; object-src 'none'; base-uri 'none'"
        )
    if request.url.path.startswith("/api/"):
        res.headers["Cache-Control"] = "private, no-store"
    return res


@app.exception_handler(ValidationError)
@app.exception_handler(RequestValidationError)
async def validation(req, e):
    return JSONResponse(
        {
            "detail": "Проверьте параметры: "
            + ", ".join(".".join(map(str, x["loc"])) for x in e.errors()[:4])
        },
        422,
    )


def store(job):
    with db() as c:
        c.execute(
            "INSERT OR REPLACE INTO jobs VALUES(?,?,?)",
            (job["id"], job["project"], json.dumps(job, ensure_ascii=False)),
        )


def enqueue(kind, pid, version, work):
    job = dict(
        id=uid(),
        kind=kind,
        project=pid,
        version=version,
        status="queued",
        progress=0,
        created=time.time(),
    )
    store(job)

    def progress(n):
        job.update(status="running", progress=n)
        store(job)

    def go():
        try:
            progress(1)
            result = work(job["id"], progress)
            job.update(status="done", progress=100, result=result)
        except Exception as e:
            job.update(status="error", error=str(e)[:1500])
        store(job)

    (uploads if kind == "import" else pool).submit(go)
    return job.copy()


@app.get("/api/jobs")
def jobs(project: str = ""):
    with db() as c:
        return [
            json.loads(x[0])
            for x in c.execute(
                "SELECT content FROM jobs WHERE ?='' OR project=? ORDER BY json_extract(content,'$.created') DESC LIMIT 100",
                (project, project),
            )
        ]


@app.get("/api/jobs/{jid}")
def job(jid: str):
    with db() as c:
        r = c.execute("SELECT content FROM jobs WHERE id=?", (jid,)).fetchone()
    if not r:
        raise HTTPException(404, "Задача не найдена")
    return json.loads(r[0])


@app.get("/api/jobs/{jid}/file")
def download(jid: str, inline: bool = False):
    j = job(jid)
    if j["status"] != "done" or j["kind"] not in ("export", "preview"):
        raise HTTPException(404, "Файл ещё не готов")
    return FileResponse(
        DATA / (jid + ".mp4"),
        media_type="video/mp4",
        filename=None if inline else f"Masha-v{j['version']}.mp4",
    )


@app.get("/api/projects")
def projects():
    with db() as c:
        rows = c.execute(
            "SELECT content,MAX(v) FROM versions GROUP BY id ORDER BY json_extract(content,'$.updated') DESC"
        )
        return [summary(json.loads(r[0])) for r in rows]


def summary(p):
    return dict(
        id=p["id"],
        version=p["version"],
        updated=p["updated"],
        name=p["name"],
        duration=p["duration"],
        author=p["author"],
        cover=next(
            (x["asset"] for x in p["items"] if x["kind"] in ("video", "overlay")), None
        ),
    )


class New(Strict):
    name: str = "Новый проект"
    duplicate: str | None = Field(None, alias="copy")


@app.post("/api/projects")
def new(data: New):
    return create(data.name, get(data.duplicate) if data.duplicate else None)


@app.get("/api/projects/{pid}")
def read(pid: str, version: int | None = None):
    return get(pid, version)


@app.get("/api/projects/{pid}/versions")
def history(pid: str):
    with db() as c:
        return [
            summary(json.loads(x[0]))
            for x in c.execute(
                "SELECT content FROM versions WHERE id=? ORDER BY v DESC", (pid,)
            )
        ]


@app.put("/api/projects/{pid}")
def put(pid: str, data: Edit):
    return save(pid, data)


class Patch(Strict):
    version: int
    author: str = "Агент"
    name: str | None = None
    add: list[Item] = []
    change: dict[Id, dict] = {}
    remove: list[Id] = []
    order: list[Id] | None = None
    assets: list[Id] = []
    restore: int | None = None


@app.patch("/api/projects/{pid}")
def patch(pid: str, data: Patch):
    p = get(pid)
    if p["version"] != data.version:
        conflict()
    if data.restore:
        p = get(pid, data.restore)
    items = {i["id"]: i for i in p["items"]}
    for key in data.remove:
        if not items.pop(key, None):
            raise HTTPException(422, "Нет элемента " + key)
    for key, vals in data.change.items():
        if key not in items or "id" in vals:
            raise HTTPException(422, "Проверьте ID " + key)
        if isinstance(vals.get("grade"), dict):
            previous = items[key].get("grade", {})
            update = vals["grade"]
            for group in ("curves", "hsl"):
                if isinstance(update.get(group), dict):
                    update[group] = {**previous.get(group, {}), **update[group]}
            vals["grade"] = {**previous, **update}
        items[key].update(vals)
    for x in data.add:
        if x.id in items:
            raise HTTPException(422, "Повтор ID " + x.id)
        items[x.id] = x.model_dump()
    if data.order is not None:
        if sorted(data.order) != sorted(items):
            raise HTTPException(
                422, "order должен содержать все ID ровно по одному разу"
            )
        items = {k: items[k] for k in data.order}
    raw = editable(p)
    raw.update(
        version=data.version,
        items=list(items.values()),
        assets=p["assets"] + data.assets,
        author=data.author,
        name=data.name if data.name is not None else p["name"],
    )
    return save(pid, Edit(**raw))


@app.delete("/api/projects/{pid}")
def delete(pid: str, version: int):
    with db() as c:
        c.execute("BEGIN IMMEDIATE")
        if get(pid)["version"] != version:
            conflict()
        c.execute("DELETE FROM versions WHERE id=?", (pid,))
    return {"ok": True}


@app.post("/api/grade")
def grade_table(settings: Grade):
    return Response(
        bytes(round(c * 255) for row in lut(settings) for c in row),
        media_type="application/octet-stream",
    )


@app.post("/api/assets")
def upload(file: UploadFile, project: str = ""):
    aid = uid()
    folder = DATA / aid
    folder.mkdir()
    with (folder / "original").open("wb") as target:
        shutil.copyfileobj(file.file, target, 1024 * 1024)
    name = Path(file.filename or "Файл").name

    def work(j, progress):
        try:
            ingest(aid, name, progress)
            return aid
        except Exception:
            shutil.rmtree(folder, ignore_errors=True)
            raise

    return enqueue("import", project, 0, work)


@app.get("/api/assets/{aid}")
def media(aid: str):
    return asset(aid)


@app.get("/api/assets/{aid}/{part}")
def piece(
    aid: str,
    part: str,
    at: float = Query(0, ge=0, le=7200),
    duration: float = Query(5, gt=0, le=120),
    speed: float = Query(1, ge=0.25, le=4),
):
    a = asset(aid)
    path = DATA / aid
    if part == "frame" and a["type"] != "audio":
        buf = run(
            FF
            + [
                "-ss",
                str(at),
                "-i",
                source(a),
                "-vf",
                convert(a) + "scale=720:1280:force_original_aspect_ratio=decrease",
                "-frames:v",
                "1",
                "-c:v",
                "mjpeg",
                "-f",
                "image2pipe",
                "-",
            ]
        )
        if not buf:
            raise HTTPException(422, "Нет кадра в этой точке")
        return Response(buf, media_type="image/jpeg")
    if part == "sample" and a["audio"]:
        return Response(
            run(
                FF
                + [
                    "-ss",
                    str(at),
                    "-i",
                    source(a),
                    "-t",
                    str(duration),
                    "-vn",
                    "-ac",
                    "1",
                    "-ar",
                    "16000",
                    "-f",
                    "wav",
                    "-",
                ]
            ),
            media_type="audio/wav",
        )
    if part == "sound" and a["audio"] and speed != 1:
        return Response(
            run(
                FF
                + [
                    "-i",
                    path / "sound.m4a",
                    "-af",
                    tempo(speed),
                    "-b:a",
                    "192k",
                    "-f",
                    "mp3",
                    "-",
                ]
            ),
            media_type="audio/mpeg",
        )
    files = {
        "proxy": "proxy.jpg" if a["type"] == "image" else "proxy.mp4",
        "cover": "cover.jpg",
        "strip": "strip.jpg",
        "sound": "sound.m4a",
    }
    if part not in files or not (path / files[part]).exists():
        raise HTTPException(404, "Нет таких данных")
    return FileResponse(path / files[part])


@app.get("/api/fonts")
def fonts():
    with db() as c:
        return {
            **dict(c.execute("SELECT id,name FROM fonts").fetchall()),
            GOOD_VIBES_ID: "Good Vibes Pro",
        }


@app.get("/api/fonts/{key}")
def font(key: str):
    return FileResponse(fontpath(key), media_type="font/ttf")


@app.post("/api/fonts")
def newfont(file: UploadFile):
    key = uid()
    path = DATA / (key + ".font")
    try:
        if Path(file.filename).suffix.lower() not in (".otf", ".ttf"):
            raise ValueError()
        path.write_bytes(file.file.read(30 * 1024 * 1024))
        face = ImageFont.truetype(str(path), 50)
        name = " ".join(face.getname())
    except Exception:
        path.unlink(missing_ok=True)
        raise HTTPException(422, "Нужен корректный файл TTF или OTF")
    with db() as c:
        c.execute("INSERT INTO fonts VALUES(?,?)", (key, name))
    return dict(id=key, name=name)


class Output(Strict):
    version: int
    item: Id | None = None
    width: Literal[1080, 2160] = 1080
    fps: Literal[30, 60] = 30
    bitrate: int = Field(24, ge=4, le=180)


@app.post("/api/projects/{pid}/jobs/{kind}")
def start(
    pid: str, kind: Literal["export", "preview", "transcribe", "separate"], opts: Output
):
    p = get(pid)
    if p["version"] != opts.version:
        conflict()
    if not p["duration"]:
        raise HTTPException(422, "Добавьте фрагменты на шкалу")
    if kind == "transcribe" and not whisper_available():
        raise HTTPException(422, "Модуль Whisper ещё не установлен")
    if kind == "separate":
        if not voice_available():
            raise HTTPException(
                422,
                "Выполните make voice в папке проекта на Mac и обновите страницу",
            )
        clip = next((i for i in p["items"] if i["id"] == opts.item), None)
        if not clip or not clip["asset"] or not asset(clip["asset"])["audio"]:
            raise HTTPException(422, "Выберите фрагмент со звуком")

    def work(jid, progress):
        if kind == "separate":
            return separate_voice(clip, progress)
        if kind == "transcribe":
            with tempfile.TemporaryDirectory(dir=DATA) as tmp:
                file = Path(tmp) / "speech.wav"
                render(p, file, 540, 30, 4, lambda n: progress(n // 5), True)
                script = ROOT / "speech.py"
                proc = subprocess.Popen(
                    [ROOT / ".venv-speech/bin/python", script, file],
                    stdout=subprocess.PIPE,
                    text=True,
                )
                items = []
                for line in proc.stdout:
                    item = json.loads(line)
                    progress(min(99, 20 + round(79 * item["start"] / p["duration"])))
                    items.append(Item(**item).model_dump())
                if proc.wait():
                    raise ValueError(
                        "Ошибка Whisper. Проверьте установку модуля и модели."
                    )
                return items
        file = DATA / (jid + ".mp4")
        preview = kind == "preview"
        render(
            p,
            file,
            540 if preview else opts.width,
            30 if preview else opts.fps,
            4 if preview else opts.bitrate,
            progress,
        )
        return "/api/jobs/" + jid + "/file"

    return enqueue(kind, pid, p["version"], work)


def voice_available():
    folder = ROOT / ".venv-voice"
    return (folder / "bin/python").exists() and (folder / "ready").exists()


def separate_voice(clip, progress):
    a = asset(clip["asset"])
    duration = clip["duration"] * clip["speed"]
    with tempfile.TemporaryDirectory(dir=DATA) as tmp:
        folder = Path(tmp)
        run(
            FF
            + [
                "-ss",
                str(clip["inPoint"]),
                "-i",
                source(a),
                "-map",
                "0:a:0",
                "-af",
                "aresample=44100:async=1:first_pts=0,apad",
                "-t",
                str(duration),
                "-ac",
                "2",
                "-ar",
                "44100",
                "-c:a",
                "pcm_s16le",
                folder / "mix.wav",
            ]
        )
        proc = subprocess.Popen(
            [ROOT / ".venv-voice/bin/python", ROOT / "voice.py", folder],
            stdout=subprocess.PIPE,
            text=True,
        )
        for line in proc.stdout:
            if line.strip().isdigit():
                progress(int(line))
        if proc.wait():
            raise ValueError(
                "Ошибка разделения. Проверьте установку модуля голоса на Mac."
            )
        result = {
            "item": clip["id"],
            "asset": a["id"],
            "inPoint": clip["inPoint"],
            "length": duration,
        }
        for j, (key, label) in enumerate([("voice", "Голос"), ("backing", "Фон")]):
            aid = uid()
            dest = DATA / aid
            dest.mkdir()
            try:
                (folder / (key + ".wav")).rename(dest / "original")
                ingest(
                    aid,
                    f"{label} · {Path(a['name']).stem}.wav",
                    lambda n, offset=80 + 10 * j: progress(min(99, offset + n // 10)),
                )
            except Exception:
                shutil.rmtree(dest, ignore_errors=True)
                raise
            result[key] = aid
        return result


def whisper_available():
    return (ROOT / ".venv-speech/bin/python").exists() and (
        ROOT / ".venv-speech/ready"
    ).exists()


@app.get("/api/info")
def info():
    with db() as c:
        busy = c.execute(
            "SELECT 1 FROM jobs WHERE json_extract(content,'$.status') IN ('queued','running') LIMIT 1"
        ).fetchone()
    return {
        "busy": bool(busy),
        "phone": bool(phone.server),
        "speech": whisper_available(),
        "voice": voice_available(),
        "demo": (DATA / ".sample").read_text() if (DATA / ".sample").exists() else None,
    }


@app.post("/api/phone")
def connect(request: Request, project: str = ""):
    if request.url.scheme != "http" or request.headers.get("x-studio") != "local":
        raise HTTPException(403, "Только с Mac")
    if project:
        get(project)
    return phone.start(app, project)


@app.delete("/api/phone")
def disconnect(request: Request):
    if request.url.scheme != "http" or request.headers.get("x-studio") != "local":
        raise HTTPException(403, "Только с Mac")
    return phone.stop()


app.mount("/", StaticFiles(directory=ROOT / "dist", html=True, check_dir=False))
if __name__ == "__main__":
    import uvicorn

    for j in jobs():
        if j["status"] in ("queued", "running"):
            j.update(status="error", error="Сервер был остановлен. Повторите операцию.")
            store(j)
    uvicorn.run(app, host="127.0.0.1", port=PORT, proxy_headers=False, access_log=False)
