import { chromium } from 'playwright'
import { execFileSync } from 'node:child_process'
import { writeFileSync, mkdirSync } from 'node:fs'
import assert from 'node:assert/strict'
const base = 'http://127.0.0.1:8743',
  dir = '.test-media/'
mkdirSync(dir, { recursive: true })
const api = async (path, method = 'GET', data) => {
  const r = await fetch(base + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!r.ok) throw Error(r.status + ' ' + (await r.text()))
  return r.json()
}
const demo = await api('/projects/' + (await api('/info')).demo + '?version=1')
const source = (i) => 'data/' + demo.items[i].asset + '/original'
const ff = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args])
for (let i = 0; i < 2; i++)
  ff(
    '-i',
    source(i),
    '-f',
    'lavfi',
    '-i',
    'sine=frequency=' + (420 + i * 200),
    '-t',
    '2',
    '-map',
    '0:v',
    '-map',
    '1:a',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-c:a',
    'aac',
    dir + i + '.mov',
  )
ff('-i', source(6), '-t', '3', '-c:a', 'aac', dir + 'music.m4a')
writeFileSync(
  dir + 'c.srt',
  '1\n00:00:00,200 --> 00:00:01,100\nздравствуй, мир!\n\n2\n00:00:01,300 --> 00:00:02,100\nещё один\n',
)
const b = await chromium.launch({ channel: 'chrome' })
const p = await b.newPage({ viewport: { width: 1366, height: 850 } })
const errors = []
p.on('pageerror', (e) => errors.push(e.message))
p.on('console', (m) => {
  if (m.type() === 'error') console.log(m.text().slice(0, 200))
})
p.setDefaultTimeout(7500)
const click = (s) => p.getByRole('button', { name: s, exact: true }).first().click()
const title = (s) => p.getByTitle(s, { exact: true }).first().click()
const wait = async (f, n = 100) => {
  while (n--) {
    const result = await f()
    if (result) return result
    await new Promise((r) => setTimeout(r, 220))
  }
  throw Error('timeout ' + f)
}
const send = async (label, files) => {
  const chooser = p.waitForEvent('filechooser')
  await click(label)
  await (await chooser).setFiles(files)
}
let id
try {
  await p.goto(base + '/#projects')
  await click('Создать проект')
  const name = 'Проверка ' + Date.now()
  await p.getByLabel('Название').fill(name)
  await click('Создать')
  await p.locator('.viewer').waitFor()
  id = p.url().split('/').pop()
  const path = '/projects/' + id
  const get = () => api(path)
  await send('Импортировать', [dir + '0.mov', dir + '1.mov'])
  await wait(async () => (await get()).items.length === 2)
  console.log('import', id)
  const bounds = await p.locator('.lane.video .fragment').first().boundingBox()
  await p.mouse.click(bounds.x + bounds.width / 2, (await p.locator('.ruler').boundingBox()).y + 15)
  await p.locator('.lane.video .fragment').first().click()
  await title('Разделить')
  await wait(async () => (await get()).items.length === 3)
  await click('Скорость')
  await click('0.8×')
  await wait(async () => (await get()).items.some((i) => i.speed === 0.8))
  console.log('split + speed')
  await p.locator('nav').getByText('Звук').click()
  await send('Импортировать', dir + 'music.m4a')
  await wait(async () => (await get()).items.some((i) => i.kind === 'audio'))
  await p.locator('nav').getByText('Текст').click()
  await click('Добавить текст')
  await p.locator('textarea').fill('живая керамика')
  await wait(async () => (await get()).items.some((i) => i.text === 'живая керамика'))
  await click('Субтитры')
  await send('Импорт SRT', dir + 'c.srt')
  await wait(async () => (await get()).items.length === 7)
  const saved = await get()
  await p.reload()
  await p.locator('.lane.video .fragment').first().waitFor()
  assert.equal(await p.locator('.fragment').count(), 7)
  console.log('audio + text + srt + reload')
  const changed = await api(path, 'PATCH', {
    version: saved.version,
    change: { [saved.items[0].id]: { scale: 1.12 } },
  })
  assert.deepEqual(changed.items.slice(1), saved.items.slice(1))
  await assert.rejects(api(path, 'PATCH', { version: saved.version, name: 'stale' }), /409/)
  await wait(
    async () => (await p.getByRole('textbox', { name: 'Масштаб', exact: true }).inputValue()) === '112',
  )
  console.log('live patch, stale write rejected')
  await click('Экспорт')
  await click('Начать экспорт')
  const done = await wait(async () => {
    let j = (await api('/jobs?project=' + id)).find((j) => j.kind === 'export')
    return j && ['done', 'error'].includes(j.status) && j
  }, 300)
  if (done.error) throw Error(done.error)
  await p.getByText('Скачать').waitFor()
  const data = await fetch(base + done.result)
  writeFileSync(dir + 'result.mp4', Buffer.from(await data.arrayBuffer()))
  const probe = JSON.parse(
    execFileSync('ffprobe', ['-v', 'error', '-show_streams', '-of', 'json', dir + 'result.mp4']),
  )
  const v = probe.streams.find((s) => s.codec_name === 'h264'),
    a = probe.streams.find((s) => s.codec_name === 'aac')
  console.log(v.width, v.height, v.avg_frame_rate, v.duration, a.duration, changed.duration)
  assert.equal(v.width, 1080)
  assert.equal(v.height, 1920)
  assert(Math.abs(+v.duration - changed.duration) < 0.04)
  assert(Math.abs(+a.duration - changed.duration) < 0.05)
  ff('-i', dir + 'result.mp4', '-vf', 'fps=1.3,scale=216:384,tile=5x1', '-frames:v', '1', 'data/verified.png')
  assert.deepEqual(errors, [])
  console.log('PASS')
} finally {
  await p.screenshot({ path: 'data/endtest.png' })
  await b.close()
  if (id && id !== demo.id) {
    const c = await api('/projects/' + id)
    if (c.name.startsWith('Проверка ')) await api('/projects/' + id + '?version=' + c.version, 'DELETE')
  }
}
