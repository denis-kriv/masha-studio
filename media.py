import array
import json
import math
import subprocess
import tempfile
from fractions import Fraction
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps
from pillow_heif import register_heif_opener

from grade import filters
from model import DATA, asset, db, fontpath

register_heif_opener()
FF = [
    "ffmpeg",
    "-v",
    "error",
    "-nostdin",
    "-y",
    "-filter_complex_threads",
    "3",
    "-filter_threads",
    "3",
]
TAGS = [
    "-color_primaries",
    "bt709",
    "-colorspace",
    "bt709",
    "-color_trc",
    "bt709",
    "-pix_fmt",
    "yuv420p",
]


def run(args):
    p = subprocess.run(args, capture_output=True)
    if p.returncode:
        raise ValueError(
            p.stderr.decode(errors="replace")[-1100:] or "Ошибка обработки файла"
        )
    return p.stdout


def probe(file):
    return json.loads(
        run(
            [
                "ffprobe",
                "-v",
                "error",
                "-protocol_whitelist",
                "file",
                "-show_streams",
                "-show_format",
                "-of",
                "json",
                file,
            ]
        )
    )


def convert(a):
    if a["hdr"]:
        return (
            "scale=out_transfer=linear:out_primaries=bt709,format=gbrpf32le,"
            "tonemap=mobius:peak=10:desat=2,scale=out_transfer=bt709:out_color_matrix=bt709:out_range=tv,format=yuv420p,"
        )
    primaries = (
        ":out_primaries=bt709:out_transfer=bt709"
        if a.get("primaries") and a.get("transfer")
        else ""
    )
    return f"scale=out_color_matrix=bt709:out_range=tv{primaries},format=yuv420p,"


def source(a):
    return DATA / a["id"] / ("still.png" if a["type"] == "image" else "original")


def ingest(aid, name, progress=lambda n: None):
    folder = DATA / aid
    file = folder / "original"
    meta = dict(
        id=aid,
        name=name,
        width=0,
        height=0,
        rotation=0,
        fps=0,
        audio=False,
        hdr=False,
        wave=[],
        thumbs=1,
    )
    try:
        im = Image.open(file)
    except OSError:
        im = None
    if im:
        im = ImageOps.exif_transpose(im).convert("RGB")
        im.save(folder / "still.png")
        meta.update(
            type="image",
            duration=3,
            width=im.width,
            height=im.height,
            codec=Path(name).suffix[1:].upper(),
        )
        im.thumbnail((1200, 1200))
        im.save(folder / "proxy.jpg", quality=92)
        im.thumbnail((480, 620))
        im.save(folder / "cover.jpg", quality=90)
        ImageOps.fit(im, (72, 96)).save(folder / "strip.jpg")
    else:
        info = probe(file)
        if not set(info["format"]["format_name"].split(",")) & set(
            "mov mp4 m4a 3gp matroska webm avi mp3 aac wav ogg flac aiff caf mpegts mpeg".split()
        ):
            raise ValueError("Формат файла не поддерживается")
        v = next(
            (
                s
                for s in info["streams"]
                if s["codec_type"] == "video"
                and not s["disposition"].get("attached_pic")
            ),
            None,
        )
        au = next((s for s in info["streams"] if s["codec_type"] == "audio"), None)
        if not (v or au):
            raise ValueError("Нет видео или звука")
        dur = float((v or au).get("duration") or info["format"].get("duration", 0))
        if not dur and au and not v:
            # Browser MediaRecorder can produce WebM without a duration.
            events = run(
                FF
                + [
                    "-i",
                    file,
                    "-map",
                    "0:a:0",
                    "-progress",
                    "pipe:1",
                    "-f",
                    "null",
                    "-",
                ]
            ).decode()
            dur = (
                max(
                    (
                        int(s.split("=")[1])
                        for s in events.splitlines()
                        if s.startswith("out_time_us=") and "N/A" not in s
                    ),
                    default=0,
                )
                / 1e6
            )
        if not 0.01 <= dur <= 7200:
            raise ValueError("Ожидается запись длительностью до двух часов")
        meta.update(
            type="video" if v else "audio",
            audio=bool(au),
            duration=dur,
            codec=(v or au)["codec_name"],
        )
        progress(5)
        if v:
            angle = next(
                (s["rotation"] for s in v.get("side_data_list", []) if "rotation" in s),
                0,
            )
            w, h = v["width"], v["height"]
            if abs(angle) % 180 == 90:
                w, h = h, w
            trc = v.get("color_transfer", "")
            fps = v["avg_frame_rate"] if v["avg_frame_rate"] != "0/0" else "30"
            n = max(1, min(100, math.ceil(dur * 1.5)))
            meta.update(
                width=w,
                height=h,
                rotation=angle,
                fps=float(Fraction(fps)),
                transfer=trc,
                primaries=v.get("color_primaries"),
                space=v.get("color_space"),
                hdr=trc in ("smpte2084", "arib-std-b67"),
                thumbs=n,
            )
            transcode(
                [
                    "-i",
                    file,
                    "-map",
                    "0:v:0",
                    "-vf",
                    convert(meta)
                    + "scale=960:960:force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1,fps="
                    + ("60" if meta["fps"] > 40 else "30"),
                    "-c:v",
                    "libx264",
                    "-preset",
                    "veryfast",
                    "-crf",
                    "20",
                    "-g",
                    "15",
                    *TAGS,
                    "-movflags",
                    "+faststart",
                    folder / "proxy.mp4",
                ],
                dur,
                lambda x: progress(round(5 + x * 0.69)),
            )
            run(
                FF
                + [
                    "-i",
                    folder / "proxy.mp4",
                    "-frames:v",
                    "1",
                    "-vf",
                    "scale=480:620:force_original_aspect_ratio=decrease",
                    "-q:v",
                    "2",
                    folder / "cover.jpg",
                ]
            )
            run(
                FF
                + [
                    "-i",
                    folder / "proxy.mp4",
                    "-vf",
                    f"fps={n / dur}:round=up,scale=72:96:force_original_aspect_ratio=increase,crop=72:96,tile={n}x1",
                    "-frames:v",
                    "1",
                    "-q:v",
                    "3",
                    folder / "strip.jpg",
                ]
            )
        progress(78)
        if au:
            run(
                FF
                + [
                    "-i",
                    file,
                    "-vn",
                    "-ac",
                    "2",
                    "-ar",
                    "48000",
                    "-af",
                    "aresample=async=1:first_pts=0",
                    "-b:a",
                    "192k",
                    folder / "sound.m4a",
                ]
            )
            samples = array.array(
                "h",
                run(
                    FF
                    + [
                        "-i",
                        folder / "sound.m4a",
                        "-ac",
                        "1",
                        "-ar",
                        "4000",
                        "-f",
                        "s16le",
                        "-",
                    ]
                ),
            )
            step = max(60, len(samples) // 9000)
            peaks = [
                max(map(abs, samples[i : i + step]))
                for i in range(0, len(samples), step)
            ]
            high = max(1, max(peaks, default=0))
            meta["wave"] = [round((x / high) ** 0.65, 3) for x in peaks]
    with db() as c:
        c.execute(
            "INSERT INTO assets VALUES(?,?)",
            (aid, json.dumps(meta, ensure_ascii=False)),
        )
    return meta


def transcode(args, dur, progress):
    with tempfile.TemporaryFile() as logs:
        p = subprocess.Popen(
            FF + ["-progress", "pipe:1", *args],
            stdout=subprocess.PIPE,
            stderr=logs,
            text=True,
        )
        for line in p.stdout:
            if line.startswith("out_time_us=") and "N/A" not in line:
                progress(max(1, min(99, round(int(line.split("=")[1]) / dur / 10000))))
        if p.wait():
            logs.seek(0)
            raise ValueError(
                logs.read().decode(errors="replace")[-1300:]
                or "FFmpeg остановлен. Проверьте свободную память."
            )


def tempo(speed):
    if speed == 1:
        return "anull"
    if speed < 0.5:
        return f"atempo=0.5,atempo={speed * 2}"
    if speed > 2:
        return f"atempo=2,atempo={speed / 2}"
    return f"atempo={speed}"


def drawtext(i, width, path):
    ratio = width / 1080
    size = round(i["size"] * ratio)
    font = ImageFont.truetype(str(fontpath(i["font"])), size)
    lines = i["text"].split("\n")
    step = size * i["line"]
    gap = i["spacing"] * ratio
    widths = [
        font.getlength(t)
        if not gap
        else sum(font.getlength(l) for l in t) + gap * (len(t) - 1)
        for t in lines
    ]
    w = max(2, math.ceil(max(widths) + size * 1.4))
    h = math.ceil(step * len(lines) + size * 1.4)
    if w * h > 32_000_000 or w > 30000:
        raise ValueError("Слишком большой текст. Разбейте его на строки.")
    pic = Image.new("RGBA", (w, h))
    draw = ImageDraw.Draw(pic)
    asc, desc = font.getmetrics()
    for j, t in enumerate(lines):
        x = {
            "left": 0.7 * size,
            "center": (w - widths[j]) / 2,
            "right": w - 0.7 * size - widths[j],
        }[i["align"]]
        y = h / 2 + (j - (len(lines) - 1) / 2) * step + (asc - desc) / 2
        for word in list(t) if gap else [t]:
            draw.text((x, y), word, font=font, fill=i["color"], anchor="ls")
            x += font.getlength(word) + gap
    pic.save(path)
    return w, h


def render(p, out, width, fps, bitrate, progress, audio_only=False):
    """Build one graph. Seek independently in each original. Use cumulative frame boundaries."""
    duration = p["duration"]
    height = width * 16 // 9
    frames = max(1, round(duration * fps))
    args, graph, voices = [], [], []
    count = 0

    def add(src, params=()):
        nonlocal count
        index = count
        count += 1
        args.extend(["-threads", "2", *params, "-i", src])
        return index

    if not audio_only:
        graph.append(
            f"color=black:s={width}x{height}:r={fps}:d={duration + 0.1},format=yuv420p,setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=limited[base0]"
        )
    layer = 0
    with tempfile.TemporaryDirectory(dir=DATA) as tmp:
        order = ["video", "overlay", "audio", "text", "caption"]
        for ix, i in enumerate(
            sorted(p["items"], key=lambda i: order.index(i["kind"]))
        ):
            kind = i["kind"]
            a = asset(i["asset"]) if i["asset"] else None
            start, d, s = i["start"], i["duration"], i["speed"]
            first, last = round(start * fps), round((start + d) * fps)
            visual = kind != "audio" and not audio_only and first < last
            audible = a and a["audio"] and not i["mute"] and i["gain"] > 0
            if not visual and not audible:
                continue
            if a:
                params = (
                    []
                    if a["type"] == "image"
                    else ["-ss", str(i["inPoint"]), "-t", str(d * s + 0.1)]
                )
                idx = add(source(a), params)
            if audible:
                fin = min(d, i["fadeIn"])
                fout = min(d, i["fadeOut"])
                graph.append(
                    f"[{idx}:a:0]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,"
                    f"{tempo(s)},atrim=duration={d},asetpts=PTS-STARTPTS,volume={i['gain']},"
                    + (f"afade=t=in:d={fin}," if fin else "")
                    + (f"afade=t=out:st={d - fout}:d={fout}," if fout else "")
                    + f"adelay={round(start * 48000)}S:all=1[a{ix}]"
                )
                voices.append(f"[a{ix}]")
            if not visual:
                continue
            if a:
                k = max(width / a["width"], height / a["height"]) * i["scale"]
                w, h = [max(2, round(a[t] * k / 2) * 2) for t in ("width", "height")]
                prefix = convert(a) + f"scale={w}:{h},setsar=1,"
                if a["type"] != "image":
                    prefix += f"setpts=(PTS-STARTPTS)/{s},fps={fps}:round=up,tpad=stop_mode=clone:stop_duration=1,trim=end_frame={last - first},"
            else:
                file = Path(tmp) / f"{ix}.png"
                w, h = drawtext(i, width, file)
                idx = add(file)
                prefix = "format=rgba,"
            x, y = round(i["x"] * width - w / 2), round(i["y"] * height - h / 2)
            if a:
                fx, dx, dy = filters(i, Path(tmp) / f"{ix}.cube", w, h)
                prefix += fx
                x += dx
                y += dy
            graph.append(
                f"[{idx}:v:0]{prefix}settb=AVTB,setpts=PTS-STARTPTS+{first / fps}/TB[v{ix}]"
            )
            graph.append(
                f"[base{layer}][v{ix}]overlay=x={x}:y={y}:enable='between(n,{first},{last - 1})':eof_action=repeat[base{layer + 1}]"
            )
            layer += 1
        graph.append(f"anullsrc=r=48000:cl=stereo:d={duration}[silence]")
        graph.append(
            "[silence]"
            + "".join(voices)
            + f"amix=inputs={len(voices) + 1}:duration=first:normalize=0:dropout_transition=0[mix]"
        )
        script = Path(tmp) / "filters"
        script.write_text(";\n".join(graph))
        args += ["-/filter_complex", script, "-map", "[mix]"]
        if audio_only:
            args += ["-ac", "1", "-ar", "16000"]
        else:
            args += [
                "-map",
                f"[base{layer}]",
                "-frames:v",
                str(frames),
                "-c:v",
                "libx264",
                "-threads:v",
                "5",
                "-preset",
                "veryfast",
                "-b:v",
                f"{bitrate}M",
                "-maxrate",
                f"{bitrate * 1.5}M",
                "-bufsize",
                f"{bitrate * 2}M",
                *TAGS,
                "-c:a",
                "aac",
                "-b:a",
                "256k",
                "-movflags",
                "+faststart",
            ]
        transcode(args + ["-t", str(duration), out], duration, progress)
