import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Grade } from './core'

const cache = new Map<string, Uint8Array>()
const unit = 17
const stride = unit * unit * 3
const idx = Array.from({ length: 256 }, (_, c) => Math.min(15, Math.floor((c * 16) / 255)))
const fraction = idx.map((low, c) => (c * 16) / 255 - low)

function applyLut(data: Uint8ClampedArray, lut: Uint8Array) {
  for (let k = 0; k < data.length; k += 4) {
    const r = data[k],
      g = data[k + 1],
      b = data[k + 2]
    let base = (idx[r] + unit * idx[g]) * 3 + stride * idx[b]
    const x = fraction[r],
      y = fraction[g],
      z = fraction[b]
    const a = (1 - x) * (1 - y),
      b1 = x * (1 - y),
      c = (1 - x) * y,
      d = x * y
    for (let j = 0; j < 3; j++, base++) {
      const high = base + stride
      data[k + j] =
        (lut[base] * a + lut[base + 3] * b1 + lut[base + 51] * c + lut[base + 54] * d) * (1 - z) +
        (lut[high] * a + lut[high + 3] * b1 + lut[high + 51] * c + lut[high + 54] * d) * z
    }
  }
}

function details(data: Uint8ClampedArray, w: number, h: number, g: Grade) {
  const edge = (g.sharpness || 0) * 0.009,
    broad = (g.clarity || 0) * 0.007,
    grain = (g.grain || 0) * 0.23
  const strength = (g.vignette || 0) * 0.009
  if (!edge && !broad && !grain && !strength) return
  const luma = edge || broad ? new Float32Array(w * h) : null
  if (luma)
    for (let j = 0, k = 0; j < luma.length; j++, k += 4)
      luma[j] = 0.213 * data[k] + 0.715 * data[k + 1] + 0.072 * data[k + 2]
  const radius = Math.max(2, Math.round(Math.max(w, h) / 240))
  for (let y = 0, k = 0; y < h; y++) {
    const dy = (y - h / 2) / Math.max(w, h)
    for (let x = 0; x < w; x++, k += 4) {
      const j = y * w + x
      let add = grain ? grain * (Math.random() - 0.5) : 0
      if (luma && x > 0 && y > 0 && x < w - 1 && y < h - 1) {
        add += edge * (luma[j] - 0.25 * (luma[j - 1] + luma[j + 1] + luma[j - w] + luma[j + w]))
        if (broad && x >= radius && y >= radius && x < w - radius && y < h - radius)
          add +=
            broad *
            (luma[j] -
              0.25 * (luma[j - radius] + luma[j + radius] + luma[j - w * radius] + luma[j + w * radius]))
      }
      const dx = (x - w / 2) / Math.max(w, h)
      const weight = strength ? Math.cos(strength * 2 * Math.sqrt(dx * dx + dy * dy)) ** 4 : 1
      for (let c = k; c < k + 3; c++) data[c] = (data[c] + add) * weight
    }
  }
}

// On a phone, process a smaller proxy during playback. Repaint on seek completion
// as well as props changes, including when the playhead is paused on a still.
export function ColorPreview({
  media,
  grade,
  playing,
  css,
  visible,
}: {
  media: React.RefObject<HTMLVideoElement | HTMLImageElement | null>
  grade: Grade
  playing: boolean
  visible: boolean
  css: React.CSSProperties
}) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const { grain, sharpness, clarity, vignette, ...colors } = grade
  const key = JSON.stringify(colors)
  const [lut, setLut] = useState<Uint8Array | undefined>(cache.get(key))
  const [failed, fail] = useState(false)
  // Keep one request in flight per layer. During a drag, render intermediate
  // responses and skip queued slider values superseded by a newer one.
  const wanted = useRef<string | null>(null)
  const running = useRef(false)
  useEffect(() => {
    wanted.current = key
    fail(false)
    if (key === '{}' || cache.has(key)) setLut(cache.get(key))
    async function drain() {
      if (running.current) return
      running.current = true
      try {
        while (wanted.current && wanted.current !== '{}' && !cache.has(wanted.current)) {
          const requested: string = wanted.current
          try {
            const r = await fetch('/api/grade', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: requested,
            })
            if (!r.ok) throw Error()
            const table = new Uint8Array(await r.arrayBuffer())
            if (table.length && table.length !== unit ** 3 * 3) throw Error()
            if (cache.size >= 36) cache.delete(cache.keys().next().value!)
            cache.set(requested, table)
            if (wanted.current && wanted.current !== '{}') setLut(cache.get(wanted.current) ?? table)
          } catch {
            if (wanted.current === requested) {
              fail(true)
              break
            }
          }
        }
      } finally {
        running.current = false
      }
    }
    void drain()
    return () => {
      wanted.current = null
    }
  }, [key])
  useLayoutEffect(() => {
    const source = media.current,
      target = canvas.current
    if (!visible || !source || !target) return
    const ctx = target.getContext('2d', { willReadFrequently: true })
    if (!ctx) {
      fail(true)
      return
    }
    let id = 0,
      previous = -1
    const draw = () => {
      const video = source instanceof HTMLVideoElement
      const w = video ? source.videoWidth : source.naturalWidth,
        h = video ? source.videoHeight : source.naturalHeight
      if (!w || !h || (video && source.readyState < 2)) return
      const ratio = Math.min(1, (playing ? 480 : 960) / Math.max(w, h))
      const width = Math.max(1, Math.round(w * ratio)),
        height = Math.max(1, Math.round(h * ratio))
      if (target.width !== width || target.height !== height) {
        target.width = width
        target.height = height
      }
      ctx.drawImage(source, 0, 0, width, height)
      const frame = ctx.getImageData(0, 0, width, height)
      if (lut?.length) applyLut(frame.data, lut)
      details(frame.data, width, height, grade)
      ctx.putImageData(frame, 0, 0)
      if (video) previous = source.currentTime
    }
    const tick = () => {
      if (source instanceof HTMLVideoElement && Math.abs(source.currentTime - previous) > 0.026) draw()
      id = requestAnimationFrame(tick)
    }
    const events = ['loadeddata', 'seeked', 'load', 'canplay']
    events.forEach((e) => source.addEventListener(e, draw))
    draw()
    if (playing && source instanceof HTMLVideoElement) id = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(id)
      events.forEach((e) => source.removeEventListener(e, draw))
    }
  }, [media, lut, grade, playing, visible])
  return (
    <>
      <canvas className="graded" ref={canvas} style={css} />
      {failed && visible && <span className="gradeError">Цвет недоступен. Обновите страницу</span>}
    </>
  )
}
