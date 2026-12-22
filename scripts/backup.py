"""Write a portable snapshot without updating the source DB or copying Wi-Fi credentials."""

import os
import sqlite3
import sys
import tempfile
import zipfile
from contextlib import closing
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SKIP = {
    "studio.sqlite",
    "studio.sqlite-wal",
    "studio.sqlite-shm",
    "studio.sqlite-journal",
    "phone.key",
    "phone.crt",
    "host",
}


def members(data):
    for path in sorted(data.rglob("*")):
        relative = path.relative_to(data)
        if relative.as_posix() in SKIP or path.name == ".DS_Store":
            continue
        if path.is_symlink():
            raise ValueError(f"Вместо ссылки нужен локальный файл · {relative}")
        if path.is_file():
            info = path.stat()
            yield relative, (info.st_size, info.st_mtime_ns)


def verify_db(db):
    if db.execute("PRAGMA quick_check").fetchone()[0] != "ok":
        raise ValueError("Ошибка проверки базы данных")
    if db.execute(
        """SELECT 1 FROM jobs WHERE json_extract(content,'$.status')
           IN ('running','queued') LIMIT 1"""
    ).fetchone():
        raise ValueError("Дождитесь окончания обработки файлов и повторите сохранение")


def backup(data, folder):
    database = data / "studio.sqlite"
    if not database.is_file() or database.is_symlink():
        raise ValueError("В папке данных не найдена локальная база studio.sqlite")
    if folder.is_relative_to(data):
        raise ValueError("Папка архивов должна находиться снаружи папки данных")
    folder.mkdir(mode=0o700, exist_ok=True)
    name = datetime.now().strftime("Masha-Data-%Y-%m-%d-%H%M%S.zip")
    result = folder / name
    with (
        tempfile.TemporaryDirectory(dir=folder) as temp,
        closing(sqlite3.connect(database.as_uri() + "?mode=ro", uri=True)) as src,
    ):
        def revision():
            return src.execute("PRAGMA data_version").fetchone()[0]

        before = revision()
        snapshot = Path(temp) / "studio.sqlite"
        with closing(sqlite3.connect(snapshot)) as dst:
            # SQLite includes committed WAL pages in the snapshot.
            src.backup(dst)
            verify_db(dst)
        files = dict(members(data))
        archive = Path(temp) / "snapshot.zip"
        with zipfile.ZipFile(archive, "x", allowZip64=True) as out:
            out.write(snapshot, "data/studio.sqlite")
            for relative in files:
                out.write(data / relative, "data/" + relative.as_posix())
        if before != revision() or files != dict(members(data)):
            raise ValueError("Данные изменились во время копирования. Повторите сохранение")
        with zipfile.ZipFile(archive) as check:
            if check.testzip() is not None:
                raise ValueError("Проверка архива не пройдена")
        # A second simultaneous invocation must never replace a previous backup.
        os.link(archive, result)
    return result


if __name__ == "__main__":
    os.umask(0o077)
    try:
        data = Path(os.environ.get("MASHA_DATA", ROOT / "data")).resolve()
        result = backup(data, Path(os.environ.get("MASHA_BACKUPS", ROOT / "backups")).resolve())
        print(f"Архив готов · {result}")
        print("Внутри личные материалы. Передайте архив отдельно от кода.")
    except (OSError, sqlite3.Error, ValueError, zipfile.BadZipFile) as exc:
        sys.exit(f"Архив не создан · {exc}")
