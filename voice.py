"""Separate the original selected interval locally, with context around chunk boundaries."""

import sys
import wave
from pathlib import Path

import numpy as np
import sherpa_onnx as sherpa


def separate(folder):
    models = Path(sys.prefix) / "sherpa-onnx-spleeter-2stems-fp16"
    spleeter = sherpa.OfflineSourceSeparationSpleeterModelConfig(
        vocals=str(models / "vocals.fp16.onnx"),
        accompaniment=str(models / "accompaniment.fp16.onnx"),
    )
    config = sherpa.OfflineSourceSeparationConfig(
        model=sherpa.OfflineSourceSeparationModelConfig(
            spleeter=spleeter, num_threads=3
        )
    )
    net = sherpa.OfflineSourceSeparation(config)
    rate = 44100
    with (
        wave.open(str(folder / "mix.wav"), "rb") as src,
        wave.open(str(folder / "voice.wav"), "wb") as vocal,
        wave.open(str(folder / "backing.wav"), "wb") as backing,
    ):
        for out in (vocal, backing):
            out.setparams(src.getparams())
        duration = src.getnframes()
        step = 18 * rate
        for start in range(0, duration, step):
            count = min(duration - start, step)
            left = min(start, rate)
            src.setpos(start - left)
            raw = src.readframes(count + left + rate)
            samples = (
                np.frombuffer(raw, dtype="<i2").reshape(-1, 2).T.astype("float32")
                / 32768
            )
            samples = np.pad(samples, ((0, 0), (rate - left, 2 * rate)))
            result = net.process(rate, np.ascontiguousarray(samples))
            for stem, out in zip(result.stems, (vocal, backing), strict=True):
                audio = np.asarray(stem.data)[:, rate : rate + count]
                if audio.shape != (2, count) or result.sample_rate != rate:
                    raise RuntimeError("Неверная длительность звука")
                out.writeframes(
                    np.clip(audio.T * 32768, -32768, 32767).astype("<i2").tobytes()
                )
            print(round(80 * (start + count) / duration), flush=True)


if __name__ == "__main__":
    separate(Path(sys.argv[1]))
