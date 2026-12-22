export type Kind = 'video' | 'audio' | 'overlay' | 'text' | 'caption'
export const adjustments = {
  brightness: 'Яркость',
  exposure: 'Экспозиция',
  contrast: 'Контраст',
  saturation: 'Насыщенность',
  vibrance: 'Сочность',
  highlights: 'Света',
  shadows: 'Тени',
  whites: 'Белые',
  blacks: 'Чёрные',
  temperature: 'Температура',
  tint: 'Оттенок',
  fade: 'Выцветание',
  sharpness: 'Резкость',
  clarity: 'Чёткость',
  dim: 'Затемнение',
  vignette: 'Виньетка',
  grain: 'Зернистость',
}
export type Control = keyof typeof adjustments
export const unsigned = ['fade', 'dim', 'sharpness', 'clarity', 'vignette', 'grain']
export type Grade = Partial<Record<Control, number>> & {
  curves?: Record<string, number[]>
  hsl?: Record<string, number[]>
}
export type Style = {
  font: string
  size: number
  line: number
  spacing: number
  color: string
  align: 'left' | 'center' | 'right'
}
export type Item = Style & {
  id: string
  kind: Kind
  asset: string | null
  duration: number
  inPoint: number
  start: number
  speed: number
  gain: number
  mute: boolean
  fadeIn: number
  fadeOut: number
  x: number
  y: number
  scale: number
  grade?: Grade
  opacity?: number
  crop?: number[]
  beats?: number[]
  text: string
}
export type Summary = {
  id: string
  version: number
  name: string
  updated: number
  duration: number
  cover?: string
  author: string
}
export type Project = Summary & { assets: string[]; items: Item[]; styles: Record<string, Style> }
export type Asset = {
  id: string
  name: string
  type: 'video' | 'image' | 'audio'
  audio: boolean
  duration: number
  width: number
  height: number
  fps: number
  hdr: boolean
  wave: number[]
  thumbs: number
}
export type Library = Record<string, Asset>
export type Job = {
  id: string
  project: string
  kind: string
  status: string
  progress: number
  version: number
  created: number
  error?: string
  result?: any
}
export type Info = { phone: boolean; speech: boolean; voice?: boolean; demo: string | null }
export const labels = {
  video: 'Видео',
  overlay: 'Вставка',
  audio: 'Аудио',
  text: 'Текст',
  caption: 'Субтитры',
}
export const active = (j: Job) => ['queued', 'running'].includes(j.status)
export const jobName = (j: Job) =>
  ({
    import: 'Импорт',
    preview: 'Превью',
    export: 'Экспорт',
    transcribe: 'Распознавание',
    separate: 'Разделение голоса',
  })[j.kind] || 'Задача'
export const uid = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
export const end = (i: Item) => i.start + i.duration
export const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(n, b))
export const round = (n: number) => Math.round(n * 1e6) / 1e6
export const frame = (n: number) => round(Math.round(n * 60) / 60)
export const pad = (n: number) => String(n).padStart(2, '0')
export const clock = (n: number, precise = true) => {
  const cs = Math.round(Math.max(n, 0) * 100)
  return (
    pad(Math.floor(cs / 6000)) + ':' + pad(Math.floor(cs / 100) % 60) + (precise ? '.' + pad(cs % 100) : '')
  )
}
export const date = (n: number) =>
  new Date(n * 1000).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
export const src = (id: string, part = 'cover') => `/api/assets/${id}/${part}`
export const first = (p: Project) => p.items.find((i) => i.kind === 'video') || p.items[0]
export const styleOf = ({ font, size, color, line, spacing, align }: Style) => ({
  font,
  size,
  color,
  line,
  spacing,
  align,
})
export const maxLength = (a: Asset | undefined, i: Item) =>
  !a || a.type === 'image' ? 7200 : round((a.duration - i.inPoint) / i.speed)
export const item = (kind: Kind, props: Partial<Item> = {}): Item => ({
  id: uid(),
  kind,
  asset: null,
  duration: 2,
  inPoint: 0,
  start: 0,
  speed: 1,
  gain: 1,
  mute: kind === 'overlay',
  fadeIn: 0,
  fadeOut: 0,
  x: 0.5,
  y: kind === 'caption' ? 0.72 : 0.5,
  scale: 1,
  text: '',
  font: kind === 'text' ? '700' : '400',
  size: kind === 'text' ? 68 : 46,
  color: '#ffffff',
  line: 1.04,
  spacing: 0,
  align: 'center',
  ...props,
})
export function arrange(p: Project): Project {
  let t = 0
  const items = p.items.map((i) => {
    if (i.kind !== 'video') return i
    const start = t
    t = round(t + i.duration)
    return start === i.start ? i : { ...i, start }
  })
  return { ...p, items, duration: round(Math.max(0, ...items.map(end))) }
}
export function fields({ name, assets, items, styles, version }: Project) {
  return { name, assets, items, styles, version, author: 'Вручную' }
}
export async function api<T = any>(url: string, method = 'GET', data?: unknown): Promise<T> {
  const form = data instanceof FormData
  const r = await fetch('/api' + url, {
    method,
    headers: data && !form ? { 'Content-Type': 'application/json' } : {},
    body: form ? data : JSON.stringify(data),
  })
  if (r.status === 401) throw Error('Для подключения откройте ссылку из QR-кода на Mac.')
  const body = await r.json().catch(() => ({}))
  if (!r.ok) throw Object.assign(Error(body.detail || 'Не удалось выполнить операцию'), { status: r.status })
  return body
}
export const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
export async function upload(file: File, pid: string) {
  const f = new FormData()
  f.append('file', file)
  let j = await api<Job>('/assets?project=' + pid, 'POST', f)
  while (active(j)) {
    await delay(400)
    j = await api<Job>('/jobs/' + j.id)
  }
  if (j.error) throw Error('Ошибка импорта ' + file.name + ' · ' + j.error)
  return api<Asset>('/assets/' + j.result)
}
export function fromSrt(raw: string) {
  const result: Item[] = []
  const sec = (s: string) =>
    s
      .replace(',', '.')
      .split(':')
      .reduce((n, c) => n * 60 + Number(c), 0)
  for (const block of raw
    .trim()
    .replaceAll('\r', '')
    .split(/\n\s*\n/)) {
    const lines = block.split('\n'),
      idx = lines.findIndex((l) => l.includes('-->'))
    if (idx < 0) continue
    const [a, b] = lines[idx].split('-->').map((s) => sec(s.trim().split(/\s/)[0]))
    const text = lines
      .slice(idx + 1)
      .join(' ')
      .replace(/<[^>]+>/g, '')
      .trim()
    if (b > a && a >= 0 && text) result.push(item('caption', { start: a, duration: round(b - a), text }))
  }
  if (!result.length) throw Error('В файле нет читаемых субтитров SRT')
  return result
}
export function trim(i: Item, a: Asset | undefined, edge: 'left' | 'right', time: number): Item {
  const media = a && a.type !== 'image'
  const min = Math.min(i.duration, 1 / 60)
  if (edge === 'right') return { ...i, duration: round(clamp(time - i.start, min, maxLength(a, i))) }
  const delta = clamp(
    time - i.start,
    Math.max(i.kind === 'video' ? -7200 : -i.start, media ? -i.inPoint / i.speed : -7200),
    i.duration - min,
  )
  return {
    ...i,
    inPoint: media ? round(Math.max(0, i.inPoint + delta * i.speed)) : 0,
    start: round(Math.max(0, i.start + delta)),
    duration: round(i.duration - delta),
  }
}
