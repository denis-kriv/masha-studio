import { chromium, webkit, devices } from 'playwright'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
mkdirSync('.test-media', { recursive: true })
const base = 'http://127.0.0.1:8743'
async function api(path, method = 'GET', data) {
  const r = await fetch(base + '/api' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  })
  if (!r.ok) throw Error(r.status + ' ' + (await r.text()))
  return r.json()
}
const { demo } = await api('/info')
const source = await api('/projects/' + demo + '?version=1')
const { items } = source
assert(items.length === 8 && items[7].kind === 'text')
const snapshot = async (p, name) => p.screenshot({ path: '.test-media/' + name + '.png' })
const browser = await webkit.launch()
const p = await browser.newPage({ ...devices['iPhone 15 Pro Max'], deviceScaleFactor: 1 })
const errors = []
p.setDefaultTimeout(4500)
p.on('pageerror', (e) => errors.push(e.message))
const proj = await api('/projects', 'POST', { name: 'Проверка жестов ' + Date.now() })
const path = '/projects/' + proj.id
const link = base + '/#p/' + proj.id
const next = async () => {
  await p.waitForTimeout(770)
  return (await api(path)).items
}
const tap = async (name) => p.getByRole('button', { name, exact: true }).first().tap()
const drag = async (x, y, dx, hold = 290) => {
  await p.mouse.move(x, y)
  await p.mouse.down()
  await p.waitForTimeout(hold)
  await p.mouse.move(x + dx, y, { steps: 10 })
}
try {
  await api(path, 'PATCH', { version: 1, add: items })
  let allow
  const gate = new Promise((r) => (allow = r))
  await p.route('**/api/assets/' + items[6].asset, async (r) => {
    await gate
    await r.continue()
  })
  await p.addInitScript(() => {
    window.nodesStarted = []
    const start = AudioBufferSourceNode.prototype.start
    AudioBufferSourceNode.prototype.start = function (...args) {
      window.nodesStarted.push(this.buffer.duration)
      return start.apply(this, args)
    }
  })
  await p.goto(link)
  await p.locator('.play').waitFor()
  assert(await p.locator('.play').isDisabled())
  allow()
  await p.locator('.play').tap()
  await p.waitForTimeout(650)
  assert((await p.evaluate(() => window.nodesStarted)).length === 1)
  await p.locator('.play').tap()
  console.log('delayed audio OK')
  await p.reload()
  await p.locator('.canvas video').first().waitFor()
  await snapshot(p, 'controls')
  await tap('Заменить')
  await p.locator('.replacement .asset').nth(1).tap()
  await p.getByLabel('Начало нового фрагмента').fill('0.5')
  await snapshot(p, 'replace')
  await tap('Заменить фрагмент')
  let result = await next()
  assert.equal(result[0].asset, items[1].asset)
  assert.equal(result[0].id, items[0].id)
  assert.equal(result[0].inPoint, 0.5)
  assert.equal(result[0].duration, items[0].duration)
  assert.deepEqual(result.slice(1), items.slice(1))
  await tap('Отменить')
  assert.deepEqual(await next(), items)
  console.log('replace and undo OK')
  const shortFile = '.test-media/short-replacement.mp4'
  execFileSync('ffmpeg', [
    '-v',
    'error',
    '-y',
    '-f',
    'lavfi',
    '-i',
    'testsrc2=s=180x320:r=30:d=0.8',
    '-c:v',
    'libx264',
    shortFile,
  ])
  await tap('Заменить')
  const chooser = p.waitForEvent('filechooser')
  await tap('Выбрать с устройства')
  await (await chooser).setFiles(shortFile)
  await p.getByText('Сохранить длину', { exact: false }).tap()
  result = await next()
  assert.equal(result[0].duration, items[0].duration)
  assert.equal(result[0].speed, 0.4)
  assert.notEqual(result[0].asset, items[0].asset)
  assert.deepEqual(result.slice(1), items.slice(1))
  await tap('Отменить')
  assert.deepEqual(await next(), items)
  console.log('short replacement from device and speed fit OK')
  const title = p.locator('.lane.text .fragment').first()
  const audio = p.locator('.lane.audio .fragment').first()
  let t = await title.boundingBox(),
    a = await audio.boundingBox()
  await drag(a.x + 20, a.y + 18, 115)
  assert.equal(await p.locator('.snap-line').getAttribute('data-kind'), 'cut')
  await snapshot(p, 'snap')
  await p.mouse.up()
  result = await next()
  assert.equal(result[6].start, 2)
  await tap('Отменить')
  await next()
  await tap('Акценты музыки')
  assert((await p.locator('.accent-tick').count()) > 0)
  await tap('Акценты музыки')
  await drag(t.x + 40, t.y + 15, 114)
  await p.mouse.up()
  assert.equal((await next())[7].start, 2)
  await tap('Отменить')
  await next()
  await tap('Привязка')
  await drag(t.x + 40, t.y + 15, 114)
  assert.equal(await p.locator('.snap-line').count(), 0)
  await p.mouse.up()
  assert(Math.abs((await next())[7].start - 114 / 62) < 0.02)
  await tap('Отменить')
  await next()
  await tap('Привязка')
  console.log('music + text snapping, free drag and accents OK')
  await title.tap()
  const ruler = await p.locator('.ruler').boundingBox()
  // At this zoom, 2 s is at x = 339. Pull a text trim out and back to the cut.
  const edge = await title.locator('[data-edge="right"]').boundingBox()
  await drag(edge.x + 3, edge.y + 10, -31, 0)
  await p.mouse.move(edge.x - 5, edge.y + 10, { steps: 5 })
  assert.equal(await p.locator('.snap-line').getAttribute('data-kind'), 'cut')
  await p.mouse.up()
  assert.equal((await next())[7].duration, 2)
  await p.touchscreen.tap(333, ruler.y + 10)
  assert((await p.locator('.time').innerText()).includes('00:02.00'))
  await title.tap()
  await tap('Свойства')
  await p.getByLabel('Шрифт', { exact: true }).selectOption({ label: 'Good Vibes Pro' })
  await p.evaluate(() => document.fonts.ready)
  await p.getByTitle('Готово').tap()
  result = await next()
  assert.equal(result[7].font, '102590a5196b4ef991659b88c40d1f76')
  await p.reload()
  await p.locator('.words').waitFor()
  await p.waitForFunction(() =>
    Array.from(document.fonts).some((f) => f.family.includes('102590') && f.status === 'loaded'),
  )
  await snapshot(p, 'goodvibes')
  console.log('font loaded after reload')
  const state = await api(path)
  let job = await api(path + '/jobs/preview', 'POST', { version: state.version })
  for (let j = 0; j < 100 && ['queued', 'running'].includes(job.status); j++) {
    await p.waitForTimeout(200)
    job = await api('/jobs/' + job.id)
  }
  assert.equal(job.status, 'done', job.error)
  console.log('font preview', job.id)
  const c = await chromium.launch({ channel: 'chrome' })
  try {
    const page = await c.newPage({
      viewport: { width: 390, height: 844 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
    })
    page.on('pageerror', (e) => errors.push(e.message))
    await page.goto(link)
    const text = page.locator('.words')
    await text.tap()
    const b = await text.boundingBox()
    const cx = b.x + b.width / 2,
      cy = b.y + b.height / 2
    const touch = await page.context().newCDPSession(page)
    const send = (type, d) =>
      touch.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: d
          ? [
              { x: cx - d, y: cy - 15, id: 10 },
              { x: cx + d, y: cy + 15, id: 11 },
            ]
          : [],
      })
    await send('touchStart', 22)
    for (let d = 24; d <= 46; d += 2) await send('touchMove', d)
    await snapshot(page, 'size')
    await send('touchEnd', 0)
    await page.waitForTimeout(850)
    const changed = (await api(path)).items
    console.log('pinch size', changed[7].size, 'initial', items[7].size)
    assert(changed[7].size > 90)
    assert.deepEqual(changed.slice(0, 7), state.items.slice(0, 7))
    await page.getByTitle('Отменить').first().tap()
    await page.waitForTimeout(820)
    assert.deepEqual((await api(path)).items, state.items)
  } finally {
    await c.close()
  }
  assert.deepEqual(errors, [])
  console.log('PASS')
} finally {
  await snapshot(p, 'gestures-end')
  await browser.close()
  const last = await api(path)
  if (last.name === proj.name) await api(path + '?version=' + last.version, 'DELETE')
}
