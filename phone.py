"""Opt-in local TLS listener. The QR secret never goes into a query or a log."""

import base64
import io
import ipaddress
import secrets
import subprocess
import threading
import time

import qrcode
import uvicorn
from fastapi import HTTPException

from media import run
from model import DATA

lock = threading.Lock()
server = None
ip = None
token = secrets.token_urlsafe(32)


def address():
    for device in ["en0", "en1"]:
        s = subprocess.run(
            ["ipconfig", "getifaddr", device], capture_output=True, text=True
        ).stdout.strip()
        if s and any(
            ipaddress.ip_address(s) in ipaddress.ip_network(cidr)
            for cidr in ("192.168.0.0/16", "10.0.0.0/8", "172.16.0.0/12")
        ):
            return s
    raise HTTPException(422, "Подключите Mac к домашней Wi-Fi сети.")


def certificate(addr):
    cert, key = DATA / "phone.crt", DATA / "phone.key"
    if (
        not cert.exists()
        or not key.exists()
        or not (DATA / "host").exists()
        or (DATA / "host").read_text() != addr
        or subprocess.call(
            ["openssl", "x509", "-in", cert, "-checkend", "3600", "-noout"]
        )
    ):
        run(
            [
                "openssl",
                "req",
                "-x509",
                "-newkey",
                "rsa:2048",
                "-nodes",
                "-days",
                "180",
                "-subj",
                "/CN=" + addr,
                "-addext",
                "subjectAltName=IP:" + addr,
                "-addext",
                "extendedKeyUsage=serverAuth",
                "-keyout",
                key,
                "-out",
                cert,
            ]
        )
        (DATA / "host").write_text(addr)
    return cert, key


def start(app, project=""):
    global ip, server, token
    with lock:
        if not server:
            ip = address()
            cert, key = certificate(ip)
            token = secrets.token_urlsafe(32)
            cfg = uvicorn.Config(
                app,
                host=ip,
                port=8744,
                ssl_certfile=str(cert),
                ssl_keyfile=str(key),
                proxy_headers=False,
                access_log=False,
            )
            server = uvicorn.Server(cfg)
            worker = threading.Thread(target=server.run, daemon=True)
            worker.start()
            for _ in range(100):
                if server.started or not worker.is_alive():
                    break
                time.sleep(0.025)
            if not server.started:
                server.should_exit = True
                server = None
                raise HTTPException(
                    503, "Не удалось открыть подключение. Проверьте сеть и порт 8744."
                )
        else:
            cert = DATA / "phone.crt"
        url = f"https://{ip}:8744/"
        buf = io.BytesIO()
        qrcode.make(
            url + "#pair=" + token + ("&project=" + project if project else ""),
            box_size=7,
        ).save(buf, format="PNG")
        fp = (
            run(["openssl", "x509", "-in", cert, "-noout", "-sha256", "-fingerprint"])
            .decode()
            .split("=")[-1]
            .strip()
        )
        return dict(
            url=url,
            qr="data:image/png;base64," + base64.b64encode(buf.getvalue()).decode(),
            fingerprint=fp,
        )


def stop():
    global ip, server, token
    with lock:
        token = secrets.token_urlsafe(32)
        if server:
            server.should_exit = True
            server = None
        ip = None
    return {"ok": True}
