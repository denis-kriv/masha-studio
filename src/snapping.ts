import { Asset, Item, end, round } from './core'

export type SnapMark = { time: number; kind: 'cut' | 'edge' | 'cursor' | 'peak' }
const peaks = new WeakMap<Asset, number[]>()

// Estimate attacks from the waveform. These are sound accents, not a fixed tempo grid.
export function accents(item: Item, asset?: Asset): number[] {
  if (item.kind !== 'audio' || !asset?.wave.length || item.mute || !item.gain) return []
  let times = peaks.get(asset)
  if (!times) {
    const data = asset.wave,
      dt = asset.duration / data.length
    const before = Math.max(2, Math.round(0.105 / dt))
    const candidates: { t: number; rise: number }[] = []
    for (let j = before; j < data.length - 1; j++) {
      const mean = data.slice(j - before, j).reduce((s, x) => s + x, 0) / before
      const rise = data[j] - mean
      if (rise > 0.115 && data[j] > 0.24 && data[j] >= data[j - 1] && data[j] >= data[j + 1])
        candidates.push({ t: j * dt, rise })
    }
    const accepted: number[] = []
    for (const { t } of candidates.sort((a, b) => b.rise - a.rise)) {
      if (accepted.every((prev) => Math.abs(t - prev) >= 0.26)) accepted.push(t)
    }
    times = accepted.sort((a, b) => a - b)
    peaks.set(asset, times)
  }
  return times
    .map((t) => round((t - item.inPoint) / item.speed))
    .filter((t) => t > 0.04 && t < item.duration - 0.04)
}

export function markers(
  items: Item[],
  cursor: number | null,
  skip: Item | undefined,
  peaksAt: Map<string, number[]>,
) {
  const marks: SnapMark[] = [{ time: 0, kind: 'cut' }]
  for (const i of items) {
    if (i.id === skip?.id) continue
    // Subsequent main clips move with a ripple trim, so they cannot be static targets.
    if (skip?.kind === 'video' && i.kind === 'video' && i.start > skip.start) continue
    const kind = i.kind === 'video' ? 'cut' : 'edge'
    marks.push({ time: i.start, kind }, { time: end(i), kind })
    for (const offset of peaksAt.get(i.id) || []) marks.push({ time: i.start + offset, kind: 'peak' })
  }
  if (cursor !== null) marks.push({ time: cursor, kind: 'cursor' })
  return marks
}

// Compare both edges of a moved fragment, and optionally its internal music accents.
export function closestSnap(
  start: number,
  offsets: number[],
  marks: SnapMark[],
  zoom: number,
  radius: number,
  min = 0,
  max = Infinity,
) {
  let best: { value: number; mark: SnapMark; score: number } | null = null
  for (const mark of marks) {
    for (const offset of offsets) {
      const value = round(mark.time - offset)
      if (value < min || value > max) continue
      const distance = Math.abs(start - value) * zoom
      const limit = mark.kind === 'peak' ? Math.min(7, radius) : radius
      if (distance > limit || Math.abs(start - value) > 0.24) continue
      // Slight preference for the cut if it is almost underneath another marker.
      const score = distance + (mark.kind === 'cut' ? 0 : 2)
      if (!best || score < best.score) best = { value, mark, score }
    }
  }
  return best
}

// Infer a pulse from locally detected onsets. Keep source times so splitting,
// trimming and retiming do not detach the marks from the music.
export function detectBeats(i: Item, a: Asset) {
  const full = accents({ ...i, inPoint: 0, duration: a.duration, speed: 1, mute: false, gain: 1 }, a).filter(
    (t) => t >= i.inPoint && t < i.inPoint + i.duration * i.speed,
  )
  if (full.length < 4) return full
  const to = Math.min(i.inPoint + i.duration * i.speed, i.inPoint + 45)
  const points = full.filter((t) => t < to)
  if (points.length < 4) return full
  let period = 0,
    phase = 0,
    best = 0
  for (let bpm = 70; bpm <= 190; bpm += 0.25) {
    const dt = 60 / bpm
    let x = 0,
      y = 0
    for (const t of points) {
      const angle = (2 * Math.PI * t) / dt
      x += Math.cos(angle)
      y += Math.sin(angle)
    }
    const score = Math.hypot(x, y) / points.length
    if (score > best) {
      best = score
      period = dt
      phase = (Math.atan2(y, x) * dt) / (2 * Math.PI)
    }
  }
  if (best < 0.52) return full
  const beats: number[] = []
  let index = 0
  for (
    let t = phase + Math.ceil((i.inPoint - phase) / period) * period;
    t < i.inPoint + i.duration * i.speed;
    t += period
  ) {
    while (index + 1 < full.length && Math.abs(full[index + 1] - t) < Math.abs(full[index] - t)) index++
    if (t - i.inPoint < 0.025) continue
    beats.push(round(Math.abs(full[index] - t) < 0.052 ? full[index] : t))
  }
  return beats.slice(0, 20000)
}
export function localBeats(i: Item) {
  return (i.beats || []).map((t) => round((t - i.inPoint) / i.speed)).filter((t) => t >= 0 && t < i.duration)
}
