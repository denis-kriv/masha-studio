import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Scissors,
  Copy,
  Trash2,
  Undo2,
  Redo2,
  Magnet,
  ZoomIn,
  ZoomOut,
  Scaling,
  Film,
  Music2,
  Type,
  Captions,
  Layers,
  Plus,
  VolumeX,
  AudioLines,
  RefreshCw,
  Activity,
} from 'lucide-react'
import {
  Item,
  Kind,
  Project,
  Library,
  end,
  trim,
  frame,
  clock,
  round,
  src,
  clamp,
  labels,
  maxLength,
} from './core'
import { accents, closestSnap, markers, SnapMark, localBeats } from './snapping'

function lanes(p: Project) {
  const rows: { kind: Kind; items: Item[] }[] = []
  for (const kind of ['caption', 'text', 'overlay', 'video', 'audio'] as Kind[]) {
    const group: Item[][] = []
    if (['video', 'audio', 'text'].includes(kind)) group.push([])
    for (const i of p.items.filter((i) => i.kind === kind).sort((a, b) => a.start - b.start)) {
      const row = group.find((row) => !row.length || end(row[row.length - 1]) <= i.start + 0.0001)
      if (row) row.push(i)
      else group.push([i])
    }
    for (const items of group) rows.push({ kind, items })
  }
  return rows
}
const icons = { video: Film, text: Type, audio: Music2, caption: Captions, overlay: Layers }
export function Wave({
  data,
  from = 0,
  to = 1,
  width,
}: {
  data: number[]
  from?: number
  to?: number
  width: number
}) {
  const count = clamp(Math.round(width / 3), 2, 2500)
  let d = ''
  for (let j = 0; j < count; j++) {
    const start = Math.floor(data.length * (from + ((to - from) * j) / count)),
      stop = Math.ceil(data.length * (from + ((to - from) * (j + 1)) / count))
    const h = 1 + Math.max(0, ...data.slice(start, stop)) * 18
    d += `M${j * 3 + 1} ${20 - h}v${h * 2}`
  }
  return (
    <svg className="wave" viewBox={`0 0 ${count * 3} 40`} preserveAspectRatio="none">
      <path d={d} stroke="currentColor" strokeWidth="1.8" />
    </svg>
  )
}
const Fragment = memo(function Fragment({ i, lib, z }: { i: Item; lib: Library; z: number }) {
  const a = i.asset ? lib[i.asset] : null
  if (!a)
    return (
      <span className="cliptext">
        <Type size={14} />
        {i.text}
      </span>
    )
  const w = i.duration * z
  const wave = a.audio && !i.mute && (
    <Wave
      data={a.wave}
      width={w}
      from={i.inPoint / a.duration}
      to={(i.inPoint + i.duration * i.speed) / a.duration}
    />
  )
  if (i.kind === 'audio')
    return (
      <>
        <span className="soundname">
          <Music2 size={12} />
          {a.name}
        </span>
        {wave}
      </>
    )
  const n = clamp(Math.ceil(w / 48), 1, 160)
  return (
    <>
      <div className="strip">
        {Array.from({ length: n }, (_, j) => {
          const idx = clamp(
            Math.floor(((i.inPoint + (i.duration * i.speed * (j + 0.5)) / n) / a.duration) * a.thumbs),
            0,
            a.thumbs - 1,
          )
          return (
            <i
              key={j}
              style={{
                backgroundImage: `url(${src(a.id, 'strip')})`,
                backgroundSize: a.thumbs * 100 + '% 100%',
                backgroundPosition: (idx / Math.max(1, a.thumbs - 1)) * 100 + '% 0',
              }}
            />
          )
        })}
      </div>
      {wave}
      <span className="length">
        {i.mute && a.audio && <VolumeX size={11} />}
        {i.speed !== 1 ? i.speed + '×' : +i.duration.toFixed(2) + ' с'}
      </span>
    </>
  )
})

type Props = {
  p: Project
  lib: Library
  time: number
  playing: boolean
  seek: (n: number) => void
  select: (i: Item | undefined, jump?: boolean) => void
  selected?: Item
  change: (p: Project, key?: string) => void
  undo: (r?: boolean) => void
  canUndo: boolean
  canRedo: boolean
  action: (key: string) => void
  add: (k: Kind) => void
  mobile: boolean
}
type Gesture = {
  x: number
  y: number
  scroll: number
  top: number
  mode: string
  i?: Item
  p: Project
  timestamp: number
  key: string
}
export function Timeline({
  p,
  lib,
  time,
  playing,
  seek,
  select,
  selected,
  change,
  undo,
  canUndo,
  canRedo,
  action,
  add,
  mobile,
}: Props) {
  const [z, zoom] = useState(mobile ? 62 : 86),
    [snap, toggle] = useState(true),
    [width, size] = useState(1000)
  const box = useRef<HTMLDivElement>(null),
    pointers = useRef(new Map<number, number>()),
    drag = useRef<Gesture | null>(null)
  const pinch = useRef({ d: 0, z: 0 }),
    rows = lanes(p),
    margin = mobile ? width / 2 : 16
  const [ghost, float] = useState<{ id: string; dx: number } | null>(null)
  const [guide, align] = useState<SnapMark | null>(null)
  const [rhythm, setRhythm] = useState(false)
  const peaksAt = useMemo(() => {
    const map = new Map<string, number[]>()
    for (const i of p.items) {
      if (i.kind !== 'audio' || !i.asset) continue
      if (i.beats?.length) map.set(i.id, localBeats(i))
      else if (rhythm) map.set(i.id, accents(i, lib[i.asset]))
    }
    return map
  }, [rhythm, p.items, lib])
  const radius = mobile ? 14 : 10
  function scrub(t: number, indicate = true) {
    const hit = snap && closestSnap(t, [0], markers(p.items, null, undefined, peaksAt), z, mobile ? 7 : 5)
    align(indicate && hit ? hit.mark : null)
    seek(hit ? hit.value : frame(t))
  }
  const fit = () => clamp((width - (mobile ? 40 : 76)) / Math.max(p.duration, 1), 5, 240)
  const initial = useRef(true)
  useLayoutEffect(() => {
    const el = box.current!
    const o = new ResizeObserver(() => size(el.clientWidth))
    o.observe(el)
    size(el.clientWidth)
    return () => o.disconnect()
  }, [])
  useEffect(() => {
    if (!mobile && initial.current && width === box.current?.clientWidth && p.duration) {
      zoom(fit())
      initial.current = false
    }
  }, [width, p.duration, mobile])
  const last = useRef({ t: 0, z })
  useLayoutEffect(() => {
    const el = box.current!
    if (mobile) el.scrollLeft = time * z
    else if (time !== last.current.t || last.current.z !== z) {
      const x = margin + time * z - el.scrollLeft
      if (x < margin || x > width - 20 || last.current.z !== z)
        el.scrollLeft = Math.max(0, time * z - width * 0.4)
    }
    last.current = { t: time, z }
  }, [time, z, mobile, width])

  function down(e: React.PointerEvent) {
    if (e.button !== 0) return
    const el = box.current!
    const target = e.target as HTMLElement
    const i = p.items.find((i) => i.id === target.closest<HTMLElement>('[data-item]')?.dataset.item)
    if (target.closest('button')) return
    el.setPointerCapture(e.pointerId)
    const pts = pointers.current
    pts.set(e.pointerId, e.clientX)
    if (pts.size >= 2) {
      const [x, y] = Array.from(pts.values())
      pinch.current = { d: Math.max(1, Math.abs(x - y)), z }
      drag.current = null
      float(null)
      align(null)
      return
    }
    let mode = target.dataset.edge || (i ? 'pending' : mobile ? 'pan' : 'seek')
    if (i && i.id !== selected?.id) mode = 'pending'
    if (playing) seek(time)
    if (mode === 'seek' && !target.closest('.ruler,.needle')) select(undefined, false)
    if (mode === 'seek') scrub((e.clientX - el.getBoundingClientRect().left + el.scrollLeft - margin) / z)
    drag.current = {
      x: e.clientX,
      y: e.clientY,
      scroll: el.scrollLeft,
      top: el.scrollTop,
      mode,
      i,
      p,
      timestamp: performance.now(),
      key: 'gesture' + performance.now(),
    }
  }
  function move(e: React.PointerEvent) {
    const pts = pointers.current
    if (!pts.has(e.pointerId)) return
    pts.set(e.pointerId, e.clientX)
    if (pts.size >= 2) {
      const [x, y] = Array.from(pts.values())
      zoom(clamp((pinch.current.z * Math.abs(x - y)) / pinch.current.d, 5, 600))
      return
    }
    const g = drag.current,
      el = box.current!
    if (!g) return
    const dx = e.clientX - g.x,
      dy = e.clientY - g.y,
      i = g.i
    if (g.mode === 'pending' && Math.abs(dx) + Math.abs(dy) > 4) {
      g.mode = mobile && performance.now() - g.timestamp < 230 ? 'pan' : 'move'
      if (g.mode === 'move') select(i, false)
    }
    if (g.mode === 'pan') {
      scrub((g.scroll - dx) / z)
      el.scrollTop = g.top - dy
    }
    if (g.mode === 'seek') scrub((e.clientX - el.getBoundingClientRect().left + el.scrollLeft - margin) / z)
    if (!i || ['pending', 'pan'].includes(g.mode)) return
    if (g.mode === 'move' && i.kind === 'video') {
      float({ id: i.id, dx })
      return
    }
    const a = i.asset ? lib[i.asset] : undefined
    const moving = g.mode === 'move'
    const left = g.mode === 'left'
    // The main track has no gaps. Its left handle changes the outgoing cut.
    const ripple = left && i.kind === 'video'
    const raw = ripple ? end(i) - dx / z : (moving || left ? i.start : end(i)) + dx / z
    const minLength = Math.min(i.duration, 1 / 60)
    const hasSource = a && a.type !== 'image'
    const min = moving
      ? 0
      : left && !ripple
        ? Math.max(0, hasSource ? i.start - i.inPoint / i.speed : 0)
        : i.start + minLength
    const max = moving
      ? Infinity
      : ripple
        ? end(i) + (hasSource ? i.inPoint / i.speed : 7200 - i.duration)
        : left
          ? end(i) - minLength
          : i.start + maxLength(a, i)
    // A long clip's off-screen edge must not pull the visible edge away from a nearby cut.
    const marks = snap
      ? markers(g.p.items, time, i, peaksAt).filter((mark) => {
          const x = margin + mark.time * z - el.scrollLeft
          return x >= 0 && x <= el.clientWidth
        })
      : []
    let hit = closestSnap(raw, moving ? [0, i.duration] : [0], marks, z, radius, min, max)
    if (!hit && moving && peaksAt.has(i.id) && i.kind === 'audio') {
      hit = closestSnap(
        raw,
        peaksAt.get(i.id) || [],
        marks.filter((m) => m.kind === 'cut' || m.kind === 'cursor'),
        z,
        6,
        min,
        max,
      )
    }
    const value = hit?.value ?? (i.kind === 'audio' ? Math.round(raw * 1000) / 1000 : frame(raw))
    const next = moving
      ? { ...i, start: Math.max(0, value) }
      : trim(i, a, left ? 'left' : 'right', ripple ? i.start + end(i) - value : value)
    align(hit?.mark ?? null)
    change({ ...g.p, items: g.p.items.map((it) => (it.id === i.id ? next : it)) }, g.key)
  }
  function up(e: React.PointerEvent) {
    pointers.current.delete(e.pointerId)
    const g = drag.current
    if (g && e.type !== 'pointercancel') {
      const i = g.i
      if (i && g.mode === 'pending') select(i, true)
      if (i && i.kind === 'video' && g.mode === 'move') {
        const center = i.start + i.duration / 2 + (e.clientX - g.x) / z
        const sorted = g.p.items
          .filter((j) => j.kind === 'video')
          .sort(
            (a, b) =>
              (a.id === i.id ? center : a.start + a.duration / 2) -
              (b.id === i.id ? center : b.start + b.duration / 2),
          )
        let idx = 0
        change({ ...p, items: g.p.items.map((j) => (j.kind === 'video' ? sorted[idx++] : j)) })
        seek(sorted.slice(0, sorted.indexOf(i)).reduce((t, j) => t + j.duration, 0))
      }
      if (
        (g.mode === 'pan' || g.mode === 'seek') &&
        Math.abs(e.clientX - g.x) < 4 &&
        Math.abs(e.clientY - g.y) < 4
      ) {
        if (!(e.target as HTMLElement).closest('.ruler') && g.mode === 'pan') select(undefined, false)
        if (mobile)
          scrub((e.clientX - box.current!.getBoundingClientRect().left + g.scroll - margin) / z, false)
      }
    }
    drag.current = null
    float(null)
    align(null)
  }
  const step = [0.25, 0.5, 1, 2, 5, 10, 20, 30, 60, 120].find((n) => n * z > 71) || 180
  const area = Math.max(width, p.duration * z + margin + (mobile ? margin : 64))
  const ticks = Math.min(1000, Math.ceil((area - margin) / (step * z)))
  const split = selected && time > selected.start + 0.01 && time < end(selected) - 0.01
  return (
    <section className="timeline">
      <div className="tools row">
        <div className="row desktop">
          <button title="Отменить" disabled={!canUndo} onClick={() => undo()}>
            <Undo2 />
          </button>
          <button title="Повторить" disabled={!canRedo} onClick={() => undo(true)}>
            <Redo2 />
          </button>
          <i className="divider" />
          <button disabled={!split} title="Разделить" onClick={() => action('split')}>
            <Scissors />
            Разделить
          </button>
          <button disabled={!selected} title="Дублировать" onClick={() => action('copy')}>
            <Copy />
          </button>
          {selected?.asset && (
            <button title="Заменить фрагмент" onClick={() => action('replace')}>
              <RefreshCw />
              Заменить
            </button>
          )}
          <button disabled={!selected} title="Удалить" onClick={() => action('delete')}>
            <Trash2 />
          </button>
          {selected?.kind === 'audio' && (
            <button
              className="markBeat"
              title="Отметить бит при воспроизведении"
              onClick={() => action('mark')}
            >
              <Plus />
              Бит
            </button>
          )}
          {selected?.asset && lib[selected.asset]?.audio && selected.kind !== 'audio' && (
            <button title="Извлечь звук" onClick={() => action('extract')}>
              <AudioLines />
              Извлечь звук
            </button>
          )}
        </div>
        <div className="row mobile">
          <button title="Назад на кадр" onClick={() => seek(frame(time - 1 / 60))}>
            −1 кадр
          </button>
          <button title="Вперёд на кадр" onClick={() => seek(frame(time + 1 / 60))}>
            +1 кадр
          </button>
        </div>
        <div className="row right">
          {p.items.some((i) => i.kind === 'audio') && (
            <button
              title="Акценты музыки"
              aria-label="Акценты музыки"
              aria-pressed={rhythm}
              className={rhythm ? 'on' : ''}
              onClick={() => setRhythm(!rhythm)}
            >
              <Activity />
              <span className="desktop">Акценты</span>
            </button>
          )}
          <button
            className={snap ? 'on' : ''}
            title="Привязка"
            aria-pressed={snap}
            onClick={() => toggle(!snap)}
          >
            <Magnet />
          </button>
          <i className="divider" />
          <button title="Уменьшить" onClick={() => zoom(Math.max(5, z / 1.35))}>
            <ZoomOut />
          </button>
          <input
            className="desktop"
            type="range"
            min={5}
            max={320}
            value={z}
            aria-label="Масштаб шкалы"
            onChange={(e) => zoom(+e.target.value)}
          />
          <button title="Увеличить" onClick={() => zoom(Math.min(600, z * 1.35))}>
            <ZoomIn />
          </button>
          <button title="Весь проект" onClick={() => zoom(fit())}>
            <Scaling />
          </button>
        </div>
      </div>
      <div className="tracks">
        <div className="labels">
          {rows.map(({ kind }, idx) => {
            const Icon = icons[kind]
            return (
              <button
                key={idx}
                className={'lane ' + kind}
                title={'Добавить · ' + labels[kind]}
                onClick={() => add(kind)}
              >
                <Icon />
              </button>
            )
          })}
        </div>
        <div
          ref={box}
          className="trackscroll"
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onLostPointerCapture={(e) => {
            if (pointers.current.has(e.pointerId)) {
              pointers.current.delete(e.pointerId)
              drag.current = null
              align(null)
              float(null)
            }
          }}
          onScroll={(e) => {
            ;(e.currentTarget.previousElementSibling as HTMLElement).scrollTop = e.currentTarget.scrollTop
          }}
          onWheel={(e) => {
            if (e.ctrlKey || e.metaKey) zoom(clamp(z * Math.exp(-e.deltaY * 0.012), 5, 600))
          }}
        >
          <div className="trackinner" style={{ width: area, paddingLeft: margin }}>
            <div className="ruler">
              {Array.from({ length: ticks }, (_, j) => (
                <div key={j} style={{ left: j * step * z, width: step * z }}>
                  <span>{step < 1 ? +round(j * step) + 'с' : clock(j * step, false)}</span>
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
              ))}
            </div>
            {rows.map(({ kind, items }, idx) => (
              <div key={idx} className={'lane ' + kind}>
                {!items.length && (
                  <button className="empty" onClick={() => add(kind)}>
                    <Plus size={14} />
                    {labels[kind]}
                  </button>
                )}
                {items.map((i) => (
                  <div
                    key={i.id}
                    data-item={i.id}
                    title={i.text || lib[i.asset!]?.name}
                    className={
                      'fragment ' +
                      (selected?.id === i.id ? 'chosen ' : '') +
                      (ghost?.id === i.id ? 'moving' : '')
                    }
                    style={{
                      left: i.start * z + (ghost?.id === i.id ? ghost.dx : 0),
                      width: Math.max(i.duration * z - 2, 4),
                    }}
                  >
                    <div className="inside">
                      <Fragment {...{ i, lib, z }} />
                      {peaksAt.get(i.id)?.map((t) => (
                        <i className="accent-tick" key={t} style={{ left: t * z }} />
                      ))}
                    </div>
                    {selected?.id === i.id && (
                      <>
                        <i data-edge="left" />
                        <i data-edge="right" />
                      </>
                    )}
                  </div>
                ))}
                {kind === 'video' && items.length > 0 && (
                  <button
                    className="after"
                    style={{ left: end(items[items.length - 1]) * z + 9 }}
                    title="Добавить медиа"
                    onClick={() => add('video')}
                  >
                    <Plus />
                  </button>
                )}
              </div>
            ))}
            {!mobile && <div className="needle" style={{ left: margin + time * z }} />}
            {guide && (
              <div className="snap-line" data-kind={guide.kind} style={{ left: margin + guide.time * z }}>
                <span
                  style={{
                    transform:
                      guide.time * z + margin - (box.current?.scrollLeft || 0) > width - 90
                        ? 'translateX(-104%)'
                        : 'translateX(4px)',
                  }}
                >
                  {clock(guide.time)}
                </span>
              </div>
            )}
          </div>
        </div>
        {mobile && <div className="needle" />}
      </div>
    </section>
  )
}
