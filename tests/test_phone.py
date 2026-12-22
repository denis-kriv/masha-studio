"""Run via .venv/bin/python -m unittest tests.test_phone."""

import tempfile
import unittest
from unittest.mock import patch

import httpx

import phone
import server
from model import DATA


class Pairing(unittest.TestCase):
    def test_https_local(self):
        with (
            tempfile.TemporaryDirectory() as tmp,
            patch.object(phone, "address", return_value="127.0.0.1"),
            patch.object(phone, "DATA", type(DATA)(tmp)),
        ):
            try:
                pair = phone.start(server.app)
                self.assertIn("image/png", pair["qr"])
                self.assertTrue(pair["fingerprint"])
                with httpx.Client(
                    base_url=pair["url"], verify=False, trust_env=False
                ) as c:
                    self.assertEqual(c.get("/api/projects").status_code, 401)
                    self.assertEqual(c.get("/api/assets/test/cover").status_code, 401)
                    self.assertEqual(c.post("/pair", content=b"wrong").status_code, 403)
                    self.assertEqual(
                        c.post("/pair", content=phone.token).status_code, 204
                    )
                    self.assertEqual(c.get("/api/projects").status_code, 200)
                    self.assertEqual(
                        c.post("/api/phone", headers={"x-studio": "local"}).status_code,
                        403,
                    )
                    self.assertEqual(
                        c.get(
                            "/api/info", headers={"Origin": "https://example.com"}
                        ).status_code,
                        403,
                    )
                    self.assertEqual(
                        c.get("/api/info", headers={"Host": "example.com"}).status_code,
                        403,
                    )
            finally:
                phone.stop()
