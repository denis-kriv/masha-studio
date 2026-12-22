import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ImagePlus,
  Maximize2,
  Minimize2,
  Scan,
  Pause,
  Play,
  StepBack,
  StepForward,
  Undo2,
  Redo2,
} from 'lucide-react'
import { Project, Item, Asset, Library, clamp, frame, clock, end, src } from './core'
import { ColorPreview } from './ColorPreview'

function mediaSession(active: boolean) {
  // iOS uses the silent-switch-sensitive ambient category for Web Audio by default.
  const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession
  try {
    if (session && (active || session.type === 'playback')) session.type = active ? 'playback' : 'auto'
  } catch {
    // AudioSession is optional. Continue with the browser's default routing.
  }
}

export function usePlayer(p: Project, lib: Library, notify: (s: string) => void) {
  const [time, set] = useState(0),
    [playing, play] = useState(false),
    [loading, load] = useState(false)
  const ctx = useRef<AudioContext | null>(null),
    raf = useRef(0),
    token = useRef(0),
    nodes = useRef<AudioBufferSourceNode[]>([])
  const buffers = useRef(new Map<string, Promise<AudioBuffer>>())
  function audioContext() {
    return (ctx.current ??= new AudioContext())
  }
  const sounds = p.items.filter((i) => i.asset && lib[i.asset]?.audio && !i.mute && i.gain)
  const ready = p.items.every((i) => !i.asset || !!lib[i.asset])
  function decode(i: Item) {
    const key = src(i.asset!, 'sound?speed=' + i.speed)
    if (!buffers.current.has(key)) {
      const pending = fetch(key)
        .then((r) => {
          if (!r.ok) throw Error('Нет аудио')
          return r.arrayBuffer()
        })
        .then((b) => audioContext().decodeAudioData(b))
        .catch((e) => {
          buffers.current.delete(key)
          throw e
        })
      buffers.current.set(key, pending)
    }
    return buffers.current.get(key)!
  }
  function pause() {
    token.current++
    cancelAnimationFrame(raf.current)
    play(false)
    load(false)
    nodes.current.forEach((n) => n.stop())
    nodes.current = []
    if (ctx.current) mediaSession(false)
  }
  function seek(t: number) {
    pause()
    set(clamp(t, 0, p.duration))
  }
  async function toggle() {
    if (playing || loading) return pause()
    if (!p.duration) return
    if (!ready) return notify('Материалы ещё загружаются')
    const mark = ++token.current
    const from = time >= p.duration - 0.001 ? 0 : time
    set(from)
    load(true)
    try {
      if (sounds.length) mediaSession(true)
      const ac = audioContext()
      await ac.resume()
      const list = await Promise.all(
        sounds.filter((i) => end(i) > from).map(async (i) => ({ i, buffer: await decode(i) })),
      )
      if (mark !== token.current) return
      const origin = ac.currentTime + 0.02
      for (const { i, buffer } of list) {
        const node = ac.createBufferSource(),
          gain = ac.createGain()
        node.buffer = buffer
        node.connect(gain)
        gain.connect(ac.destination)
        const offset = Math.max(0, from - i.start),
          when = origin + Math.max(0, i.start - from),
          d = i.duration
        const a = Math.min(d, i.fadeIn),
          b = Math.min(d, i.fadeOut)
        const volume = (t: number) => i.gain * clamp(a ? t / a : 1, 0, 1) * clamp(b ? (d - t) / b : 1, 0, 1)
        gain.gain.setValueAtTime(volume(offset), when)
        for (const t of [a, d - b, d].sort((a, b) => a - b))
          if (t > offset) gain.gain.linearRampToValueAtTime(volume(t), when + t - offset)
        node.start(when, i.inPoint / i.speed + offset, d - offset)
        nodes.current.push(node)
      }
      play(true)
      load(false)
      function tick() {
        if (mark !== token.current) return
        const t = from + Math.max(0, ac.currentTime - origin)
        set(Math.min(p.duration, t))
        if (t >= p.duration) pause()
        else raf.current = requestAnimationFrame(tick)
      }
      tick()
    } catch {
      pause()
      notify('Не удалось воспроизвести звук. Проверьте соединение и повторите.')
    }
  }
  useEffect(() => {
    if (time > p.duration) seek(p.duration)
  }, [p.duration])
  useEffect(() => {
    const stop = () => {
      if (document.hidden) pause()
    }
    document.addEventListener('visibilitychange', stop)
    return () => {
      pause()
      ctx.current?.close()
      document.removeEventListener('visibilitychange', stop)
    }
  }, [])
  return { time, playing, loading, ready, toggle, seek, pause }
}

function Media({
  a,
  i,
  t,
  playing,
  visible,
}: {
  a: Asset
  i: Item
  t: number
  playing: boolean
  visible: boolean
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const image = useRef<HTMLImageElement>(null)
  const graded = i.grade && Object.keys(i.grade).length > 0
  const target = clamp(i.inPoint + (t - i.start) * i.speed, 0, Math.max(0, a.duration - 0.01))
  const scale = Math.max(1080 / a.width, 1920 / a.height) * i.scale
  const css = {
    pointerEvents: visible ? ('auto' as const) : ('none' as const),
    width: (a.width * scale) / 10.8 + '%',
    height: (a.height * scale) / 19.2 + '%',
    clipPath: i.crop ? 'inset(' + i.crop.map((n) => n + '%').join(' ') + ')' : undefined,
    opacity: visible ? (i.opacity ?? 100) / 100 : 0,
  }
  const original = graded ? { ...css, opacity: 0 } : css
  function sync() {
    const v = ref.current
    if (!v || !v.readyState) return
    if (!visible) {
      if (!v.paused) v.pause()
      if (t < i.start && Math.abs(v.currentTime - i.inPoint) > 0.01) v.currentTime = i.inPoint
      return
    }
    if (v.playbackRate !== i.speed) v.playbackRate = i.speed
    const run = playing && visible
    if (Math.abs(v.currentTime - target) > (run ? 0.095 : 0.006)) v.currentTime = target
    if (run && v.paused) v.play().catch(() => {})
    if (!run && !v.paused) v.pause()
  }
  useLayoutEffect(sync, [target, visible, playing, i.speed])
  return (
    <>
      {a.type === 'image' ? (
        <img ref={image} src={src(a.id, 'proxy')} style={original} draggable={false} />
      ) : (
        <video
          muted
          playsInline
          preload="auto"
          style={original}
          ref={ref}
          onLoadedMetadata={sync}
          onCanPlay={sync}
          poster={src(a.id)}
          src={src(a.id, 'proxy')}
        />
      )}
      {graded && (
        <ColorPreview
          media={a.type === 'image' ? image : ref}
          grade={i.grade!}
          visible={visible}
          playing={playing}
          css={css}
        />
      )}
    </>
  )
}
type Props = {
  p: Project
  lib: Library
  player: ReturnType<typeof usePlayer>
  selected?: Item
  pick: (i: Item) => void
  editText: (i: Item) => void
  edit: (i: Item, key?: string) => void
  add: () => void
  undo: (r?: boolean) => void
  canUndo: boolean
  canRedo: boolean
}
export function Preview({
  p,
  lib,
  player,
  selected,
  pick,
  editText,
  edit,
  add,
  undo,
  canUndo,
  canRedo,
}: Props) {
  const { time, playing, loading, toggle, seek, pause } = player
  const t = Math.max(0, Math.min(time, p.duration - 0.0001))
  const [safe, safety] = useState(false),
    [full, expand] = useState(false),
    [guide, line] = useState('')
  const canvas = useRef<HTMLDivElement>(null)
  type Point = { x: number; y: number }
  const points = useRef(new Map<number, Point>())
  const lastTap = useRef<{ id: string; at: number; point: Point; pointer: string } | null>(null)
  useEffect(() => {
    function resetOutside(e: PointerEvent) {
      if (!canvas.current?.contains(e.target as Node)) lastTap.current = null
    }
    document.addEventListener('pointerdown', resetOutside, true)
    return () => document.removeEventListener('pointerdown', resetOutside, true)
  }, [])
  const drag = useRef<{
    i: Item
    textDown?: number
    origin: Point
    distance: number
    key: string
    moved: boolean
    candidate?: Item
  } | null>(null)
  const [sizeHint, setSizeHint] = useState<string | null>(null)
  function geometry() {
    const [a, b] = Array.from(points.current.values())
    return b
      ? {
          origin: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
          distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        }
      : { origin: a, distance: 0 }
  }
  function begin(e: React.PointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || points.current.size >= 2 || (e.target as HTMLElement).closest('button')) return
    const hit = (e.target as HTMLElement).closest<HTMLElement>('[data-layer]')?.dataset.layer
    const layer = p.items.find((i) => i.id === hit)
    if (!layer || layer.asset || points.current.size) lastTap.current = null
    if (full && (!layer || layer.asset) && !points.current.size) return
    const currentText =
      selected && !selected.asset && selected.start <= t && t < end(selected) ? selected : undefined
    const old = drag.current
    const target = old
      ? !old.i.asset
        ? old.i
        : old.candidate || (layer && !layer.asset ? layer : old.i)
      : layer || currentText
    if (!target) return
    // The second tap must not deliver a synthetic mouse press to the sheet we open.
    if (lastTap.current && lastTap.current.id === hit && e.timeStamp - lastTap.current.at <= 400)
      e.preventDefault()
    pause()
    e.currentTarget.setPointerCapture(e.pointerId)
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    drag.current = {
      i: target,
      textDown: layer && !layer.asset && !old ? e.timeStamp : undefined,
      ...geometry(),
      key: old?.key ?? 'gesture-canvas-' + performance.now(),
      moved: !!old,
      candidate: currentText,
    }
    if (old || !target.asset) pick(target)
    if (old) setSizeHint(target.asset ? Math.round(target.scale * 100) + '%' : target.size + ' пкс')
  }
  function release(e: React.PointerEvent) {
    if (!points.current.delete(e.pointerId)) return
    const g = drag.current
    line('')
    setSizeHint(null)
    if (g && points.current.size && e.type === 'pointerup') {
      const current = p.items.find((i) => i.id === g.i.id) || g.i
      drag.current = { ...g, i: current, ...geometry(), moved: true }
      return
    }
    const previous = lastTap.current
    lastTap.current = null
    points.current.clear()
    drag.current = null
    if (!g || g.moved || e.type !== 'pointerup') return
    if (g.textDown !== undefined && e.timeStamp - g.textDown <= 350) {
      if (
        previous?.id === g.i.id &&
        previous.pointer === e.pointerType &&
        e.timeStamp - previous.at <= 400 &&
        Math.hypot(previous.point.x - g.origin.x, previous.point.y - g.origin.y) <= 24
      ) {
        expand(false)
        editText(g.i)
        return
      }
      lastTap.current = { id: g.i.id, at: e.timeStamp, point: g.origin, pointer: e.pointerType }
    }
    pick(g.i)
  }
  function move(e: React.PointerEvent) {
    if (!points.current.has(e.pointerId) || !drag.current || !canvas.current) return
    points.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
    const gesture = drag.current
    const { i } = gesture
    const { origin, distance } = geometry()
    const r = canvas.current.getBoundingClientRect()
    const dx = origin.x - gesture.origin.x,
      dy = origin.y - gesture.origin.y
    if (!distance && !gesture.moved && Math.hypot(dx, dy) < (e.pointerType === 'touch' ? 7 : 4)) return
    if (full) {
      gesture.moved = true
      return
    }
    if (!gesture.moved) pick(i)
    gesture.moved = true
    const size =
      distance && !i.asset ? clamp(Math.round((i.size * distance) / gesture.distance), 8, 300) : i.size
    const scale = distance && i.asset ? clamp((i.scale * distance) / gesture.distance, 0.05, 6) : i.scale
    if (distance) setSizeHint(i.asset ? Math.round(scale * 100) + '%' : size + ' пкс')
    let u = clamp(i.x + dx / r.width, -1, 2),
      v = clamp(i.y + dy / r.height, -1, 2),
      g = ''
    if (Math.abs(u - 0.5) * r.width < 6) {
      u = 0.5
      g += 'x'
    }
    if (Math.abs(v - 0.5) * r.height < 6) {
      v = 0.5
      g += 'y'
    }
    line(g)
    edit({ ...i, x: u, y: v, size, scale }, gesture.key)
  }
  const video = p.items.filter((i) => i.kind === 'video')
  const current = video.findIndex((i) => i.start <= t && t < end(i))
  const layers = [
    ...video.filter((_, j) => Math.abs(j - current) <= 1),
    ...(['overlay', 'text', 'caption'] as const).flatMap((k) =>
      p.items.filter((i) => i.kind === k && i.start <= t + (k === 'overlay' ? 0.45 : 0) && end(i) > t),
    ),
  ]
  return (
    <main className={full ? 'viewer expanded' : 'viewer'}>
      <div className="screen">
        <div
          ref={canvas}
          className="canvas"
          onPointerDown={begin}
          onPointerMove={move}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
        >
          {layers.map((i) => {
            const visible = i.start <= t && end(i) > t
            const a = i.asset && lib[i.asset]
            const isText = !i.asset
            return (
              <div
                key={i.id}
                title={isText ? 'Дважды нажмите, чтобы изменить текст' : undefined}
                data-layer={visible ? i.id : undefined}
                className={
                  'layer ' +
                  (isText ? 'words ' : '') +
                  (!playing && selected?.id === i.id && i.kind !== 'video' ? 'outlined' : '')
                }
                style={{
                  left: i.x * 100 + '%',
                  top: i.y * 100 + '%',
                  pointerEvents: visible && isText ? 'auto' : 'none',
                  ...(isText
                    ? {
                        fontFamily: 'f' + i.font,
                        fontSize: i.size / 10.8 + 'cqw',
                        letterSpacing: i.spacing / 10.8 + 'cqw',
                        color: i.color,
                        lineHeight: i.line,
                        textAlign: i.align,
                      }
                    : {}),
                }}
              >
                {a ? <Media key={a.id} {...{ a, i, t, playing, visible }} /> : i.text}
              </div>
            )
          })}
          {!p.items.length && (
            <button className="blank" onClick={add}>
              <ImagePlus size={32} />
              Добавить медиа
            </button>
          )}
          {safe && <div className="safe" />}
          {guide.includes('x') && <i className="gx" />}
          {guide.includes('y') && <i className="gy" />}
          {sizeHint !== null && <span className="size-hint">{sizeHint}</span>}
        </div>
      </div>
      <div className="transport">
        <div className="time">
          <b>{clock(time)}</b> <span>/</span> {clock(p.duration)}
        </div>
        <div className="row controls">
          <button className="desktop" title="На кадр назад" onClick={() => seek(frame(time - 1 / 60))}>
            <StepBack size={17} fill="currentColor" />
          </button>
          <button
            className="play"
            title={playing ? 'Пауза' : 'Воспроизвести'}
            onClick={toggle}
            disabled={!p.duration || !player.ready}
          >
            {loading || !player.ready ? (
              <i className="spinner" />
            ) : playing ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
          </button>
          <button className="desktop" title="На кадр вперёд" onClick={() => seek(frame(time + 1 / 60))}>
            <StepForward size={17} fill="currentColor" />
          </button>
        </div>
        <div className="row right">
          <button className="mobile" title="Отменить" disabled={!canUndo} onClick={() => undo()}>
            <Undo2 />
          </button>
          <button className="mobile" title="Повторить" disabled={!canRedo} onClick={() => undo(true)}>
            <Redo2 />
          </button>
          <button title="Безопасные зоны Reels" className={safe ? 'on' : ''} onClick={() => safety(!safe)}>
            <Scan />
          </button>
          <button
            className={full ? '' : 'desktop'}
            title={full ? 'Свернуть' : 'Во весь экран'}
            onClick={() => expand(!full)}
          >
            {full ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </div>
    </main>
  )
}
