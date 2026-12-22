"""Create a separate editable 11.7 s cut from six explicitly ordered files and a music file."""

import argparse
import json
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path

BASE = "http://127.0.0.1:8743/api"
TITLE = "вот что я слепила\nза 5 занятий по гончарке"


def api(path, body=None, method="GET"):
    req = urllib.request.Request(
        BASE + path,
        method=method,
        headers={"Content-Type": "application/json"},
        data=None if body is None else json.dumps(body).encode(),
    )
    try:
        with urllib.request.urlopen(req) as response:
            return json.load(response)
    except urllib.error.HTTPError as error:
        raise SystemExit(error.read().decode()) from error


def load(file):
    print("Импортирую", file.name, flush=True)
    job = json.loads(
        subprocess.check_output(
            [
                "curl",
                "-fsS",
                "-F",
                'file=@"' + str(file.resolve()).replace('"', '\\"') + '"',
                BASE + "/assets",
            ]
        )
    )
    while job["status"] in ("queued", "running"):
        time.sleep(0.5)
        job = api("/jobs/" + job["id"])
    if job["status"] != "done":
        raise SystemExit(job["error"])
    return api("/assets/" + job["result"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "files",
        type=Path,
        nargs=7,
        help="Кружки, чайник, ваза, маслёнка, таксы, гусик, музыка",
    )
    args = parser.parse_args()
    for f in args.files:
        if not f.is_file():
            raise SystemExit("Нет файла " + str(f))
    assets = [load(f) for f in args.files]
    music = assets.pop()
    if (
        not music["audio"]
        or music["duration"] < 11.7
        or any(a["type"] != "video" for a in assets)
    ):
        raise SystemExit(
            "Проверьте порядок. Нужны шесть видео и минимум 11,7 секунды музыки."
        )
    total = sum(a["duration"] for a in assets)
    if total < 11.7:
        raise SystemExit(
            "Суммарная длина клипов меньше 11,7 с. Выберите более длинные фрагменты."
        )
    items = [
        dict(
            kind="video",
            asset=a["id"],
            duration=11.7 * a["duration"] / total,
            mute=True,
        )
        for a in assets
    ]
    items += [
        dict(kind="audio", asset=music["id"], duration=11.7),
        dict(
            kind="text",
            text=TITLE,
            duration=2,
            font="700",
            size=66,
            line=1.02,
            spacing=-1.5,
            y=0.254,
        ),
    ]
    p = api("/projects", {"name": "Керамика"}, "POST")
    api(
        "/projects/" + p["id"],
        dict(version=1, author="Импорт керамики", add=items),
        "PATCH",
    )
    print("Готово · http://127.0.0.1:8743/#p/" + p["id"])


if __name__ == "__main__":
    main()
