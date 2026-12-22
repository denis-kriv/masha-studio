"""Produce independent test sources from the original contact sheet and a short synthesized score."""

import array
import math
import wave

from media import FF, ingest, run
from model import DATA, ROOT, Edit, Item, save, uid


def score(file):
    rate = 44100
    audio = [0.0] * (12 * rate)
    for j, midi in enumerate(
        [
            50,
            57,
            64,
            69,
            66,
            64,
            57,
            61,
            47,
            54,
            61,
            66,
            69,
            66,
            61,
            57,
            43,
            50,
            59,
            62,
            69,
            66,
            62,
            59,
            45,
            52,
            61,
            64,
            71,
            69,
            64,
            61,
        ]
    ):
        f = 440 * 2 ** ((midi - 69) / 12)
        for k in range(min(rate * 2, len(audio) - int(j * 0.365 * rate))):
            t = k / rate
            phase = 2 * math.pi * f * t
            audio[int(j * 0.365 * rate) + k] += (
                (1 - math.exp(-t * 100))
                * math.exp(-t * 3)
                * (
                    math.sin(phase)
                    + 0.26 * math.sin(phase * 2.002)
                    + 0.085 * math.sin(phase * 3.01)
                )
            )
    with wave.open(str(file), "w") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", ""))
        wav.writeframes(array.array("h", [int(x * 9600) for x in audio]).tobytes())


def demo():
    p = Edit(version=0, name="Керамика", author="Тестовый монтаж")
    for j, (name, d) in enumerate(
        zip(
            ["Кружки", "Чайничек", "Ваза", "Маслёнка", "Кружки с таксами", "Тарелочка"],
            [2, 1.8, 1.9, 2.1, 2, 1.9],
        )
    ):
        aid = uid()
        folder = DATA / aid
        folder.mkdir()
        vf = (
            f"crop=448:560:{j % 3 * 458 + 5}:{j // 3 * 572 + 6},crop=314:560,scale=2160:3840,"
            f"zoompan=z='1+on*0.0009':x='iw/2-iw/zoom/2':y='ih/2-ih/zoom/2':d=90:s=720x1280:fps=30,format=yuv420p"
        )
        run(
            FF
            + [
                "-i",
                ROOT / "sample/sheet.png",
                "-vf",
                vf,
                "-c:v",
                "libx264",
                "-preset",
                "veryfast",
                "-crf",
                "17",
                "-f",
                "mp4",
                folder / "original",
            ]
        )
        ingest(aid, name + ".mp4")
        p.items.append(Item(kind="video", asset=aid, duration=d))
    aid = uid()
    folder = DATA / aid
    folder.mkdir()
    score(folder / "original")
    ingest(aid, "Тёплый свет · демо.wav")
    p.items.extend(
        [
            Item(kind="audio", asset=aid, duration=11.7, fadeOut=0.8),
            Item(
                kind="text",
                duration=2,
                y=0.254,
                size=66,
                font="700",
                line=1.02,
                spacing=-1.5,
                text="вот что я слепила\nза 5 занятий по гончарке",
            ),
        ]
    )
    result = save(uid(), p, True)
    (DATA / ".sample").write_text(result["id"])
    return result


if __name__ == "__main__" and not (DATA / ".sample").exists():
    print("Готовлю тестовый проект…")
    demo()
