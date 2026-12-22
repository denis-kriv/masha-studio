"""One-off setup downloads weights. Transcription itself is offline."""

import json
import os
import re
import sys
from pathlib import Path

folder = Path(__file__).parent / ".venv-speech"


def groups(words):
    pending = []

    def emit():
        s = " ".join(w.word.strip() for w in pending).lower().rstrip(",")
        s = re.sub(r"\s+([,.?!])", r"\1", s)
        if s:
            print(
                json.dumps(
                    dict(
                        kind="caption",
                        text=s,
                        start=max(0, pending[0].start),
                        duration=max(0.05, pending[-1].end - pending[0].start),
                        size=min(46, round(1550 / max(1, len(s)))),
                        y=0.72,
                    ),
                    ensure_ascii=False,
                ),
                flush=True,
            )
        pending.clear()

    for w in words:
        if not w.word.strip():
            continue
        if pending and (
            w.start - pending[-1].end > 0.45
            or len(pending) >= 3
            or sum(len(v.word) for v in pending) + len(w.word) > 34
            or pending[-1].word.rstrip().endswith((".", "?", "!"))
        ):
            emit()
        pending.append(w)
    if pending:
        emit()


if __name__ == "__main__":
    install = sys.argv[1] == "--install"
    if not install:
        os.environ["HF_HUB_OFFLINE"] = "1"
    os.environ["HF_HUB_DISABLE_TELEMETRY"] = "1"
    from faster_whisper import WhisperModel

    model = WhisperModel(
        "small",
        device="cpu",
        compute_type="int8",
        download_root=str(folder / "weights"),
        local_files_only=not install,
    )
    if install:
        (folder / "ready").touch()
        print("Модель установлена.")
    else:
        import wave

        import numpy as np

        with wave.open(sys.argv[1], "rb") as wav:
            assert (
                wav.getnchannels() == 1
                and wav.getframerate() == 16000
                and wav.getsampwidth() == 2
            )
            samples = (
                np.frombuffer(wav.readframes(wav.getnframes()), dtype="<i2").astype(
                    np.float32
                )
                / 32768.0
            )
        segments, _ = model.transcribe(
            samples, language="ru", word_timestamps=True, vad_filter=True, beam_size=4
        )
        groups(w for seg in segments for w in seg.words or [] if w.end > w.start)
