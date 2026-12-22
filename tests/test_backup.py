import sqlite3
import tempfile
import unittest
import zipfile
from pathlib import Path

from scripts.backup import backup


class BackupTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.data = self.root / "Мои проекты"
        self.data.mkdir()
        self.out = self.root / "backups"
        self.db = sqlite3.connect(self.data / "studio.sqlite")
        self.addCleanup(self.db.close)
        self.db.execute("PRAGMA journal_mode=WAL")
        self.db.execute("CREATE TABLE jobs (content TEXT)")
        self.db.execute("CREATE TABLE versions (v INTEGER)")
        self.db.execute("INSERT INTO versions VALUES (17)")
        self.db.commit()

    def test_includes_committed_changes_without_pairing_credentials(self):
        for name in ("phone.key", "phone.crt", "host", ".DS_Store", ".sample"):
            (self.data / name).write_text(name)
        (self.data / "media").mkdir()
        (self.data / "media/original").write_bytes(b"test")
        path = backup(self.data, self.out)
        with zipfile.ZipFile(path) as archive:
            self.assertEqual(
                set(archive.namelist()),
                {"data/studio.sqlite", "data/.sample", "data/media/original"},
            )
            self.assertEqual(archive.read("data/media/original"), b"test")
            archive.extractall(self.root / "copy")
        copy = sqlite3.connect(self.root / "copy/data/studio.sqlite")
        self.addCleanup(copy.close)
        self.assertEqual(copy.execute("SELECT v FROM versions").fetchone()[0], 17)

    def test_rejects_busy_project(self):
        self.db.execute("""INSERT INTO jobs VALUES ('{"status":"running"}')""")
        self.db.commit()
        with self.assertRaisesRegex(ValueError, "Дождитесь"):
            backup(self.data, self.out)
        self.assertFalse(list(self.out.glob("*.zip")))

    def test_no_following_symlinks(self):
        (self.data / "link").symlink_to(self.root)
        with self.assertRaisesRegex(ValueError, "ссылки"):
            backup(self.data, self.out)
        self.assertFalse(list(self.out.glob("*.zip")))
